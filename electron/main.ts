// The Electron main process: the app's one privileged host — window, tray, and the
// in-process collector. The sandboxed renderer reaches it only through the preload
// bridge (no localhost port). The app is a background recorder that keeps running in
// the tray after its window closes, quitting only via the tray's Quit.

import {
  app,
  BrowserWindow,
  dialog,
  Tray,
  Menu,
  nativeImage,
  ipcMain,
  Notification,
  screen,
  shell,
  type MenuItem,
} from "electron";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { registerAppProtocolScheme, handleAppProtocol, APP_ENTRY_URL } from "./appProtocol";
import {
  startCollector,
  handleApiRequest,
  onAlertTransitions,
  onThroughput,
  setLiveThroughputEnabled,
  type ThroughputSample,
} from "./collector";
import { startCloud, handleCloudRequest, signIn } from "./cloud";
import { hostIdentity, rememberSelfDevice } from "./selfDevice";
import { normalizeIpAddress, type RouterAddress } from "../core/ipAddress";
import { ROUTER_LAN_ADDRESS } from "../core/dishClient";
import { PROJECT_LINKS, feedbackUrl, isProjectLinkKey } from "../core/projectLinks";
import { preferences, setPreference, onPreferencesChanged, type WindowBounds } from "./preferences";
import {
  describeTransition,
  NotificationThrottle,
  notificationsRequested,
  notificationsProblem,
  notificationsOnConfirmation,
  type NotificationState,
} from "../core/alertNotification";
import { t } from "./i18n";
import {
  NOTIFICATION_STATE_CHANNEL,
  MENUBAR_THROUGHPUT_CHANNEL,
  HIDE_TRAY_ICON_CHANNEL,
  TRAY_ICON_STYLE_CHANNEL,
  THROUGHPUT_WIDGET_CHANNEL,
  UPDATE_STATE_CHANNEL,
} from "./ipc";
import { formatMenuBarRate, formatSpacedRate } from "./menuBarThroughput";
import { loginItemEnabled, openedAtLogin, setLoginItem } from "./loginItem";
import {
  showThroughputWidget,
  paintThroughputWidget,
  hideThroughputWidget,
} from "./throughputWidget";
import { compactMbps, renderReadout } from "./trayReadout";
import { setUpdateChecks, skipUpdate, startUpdateChecks, updateState } from "./updateCheck";
import type { UpdateState } from "../core/updateCheck";

const here = dirname(fileURLToPath(import.meta.url));
const rendererRoot = join(here, "../dist");
const iconPath = join(here, "../build/icon.png");
const trayIconPath = join(here, "../build/trayTemplate.png");
const trayOutlinePath = join(here, "../build/trayTemplateOutline.png");

// Drives the menu-bar title and per-app data directory; must be set before anything
// reads it.
app.setName("Skywatch");

// Must run before the app is ready, so it's at module load rather than in whenReady.
registerAppProtocolScheme();

// This process keeps a recorder and a cloud session reaching the network with no
// window open, so a route that goes away under a request in flight — sleep, a
// VPN, switching the router into bypass — arrives here as a modal "A JavaScript
// error occurred" box the user can neither act on nor prevent. Only that class
// is absorbed; anything else is re-thrown and stays as fatal as it was, because
// a guard that hid real faults would trade a visible crash for a silent one.
const NETWORK_FAILURES = new Set([
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETDOWN",
  "ENETUNREACH",
  "ENOTFOUND",
  "EPIPE",
  "ETIMEDOUT",
]);

function networkFailure(value: unknown): boolean {
  const code = (value as NodeJS.ErrnoException | null)?.code;
  return typeof code === "string" && NETWORK_FAILURES.has(code);
}

/** The last thing written, so a machine that stays offline repeating the same
 *  failure every tick does not grow the file without bound. */
let lastFailureLogged = "";

function logFailure(kind: string, value: unknown): void {
  // The code lives on the object rather than in the message, and without it a
  // network fault reads as an ordinary error.
  const detail =
    value instanceof Error
      ? `${(value as NodeJS.ErrnoException).code ?? ""} ${value.stack ?? value.message}`.trim()
      : String(value);
  console.error(`[main] ${kind}: ${detail}`);
  if (detail === lastFailureLogged) return;
  lastFailureLogged = detail;
  try {
    const directory = app.getPath("logs");
    mkdirSync(directory, { recursive: true });
    appendFileSync(
      join(directory, "main.log"),
      `[${new Date().toISOString()}] ${kind}: ${detail}\n`,
    );
  } catch {
    // Nowhere to write it is not itself worth bringing the app down for.
  }
}

// Installing a handler replaces Electron's, which is what puts the box on
// screen, so anything not absorbed has to raise it again: a real fault must stay
// exactly as loud and as fatal as it is without this. Re-throwing from here does
// not recurse — Node exits with the stack printed.
function fatal(kind: string, value: unknown): never {
  const detail = value instanceof Error ? (value.stack ?? value.message) : String(value);
  try {
    dialog.showErrorBox("A JavaScript error occurred in the main process", detail);
  } catch {
    // Before the app is ready there is no window server to ask; the throw stands.
  }
  throw value instanceof Error ? value : new Error(`${kind}: ${detail}`);
}

process.on("unhandledRejection", (reason) => {
  logFailure("unhandled rejection", reason);
  if (!networkFailure(reason)) fatal("unhandled rejection", reason);
});
process.on("uncaughtException", (error) => {
  logFailure("uncaught exception", error);
  if (!networkFailure(error)) fatal("uncaught exception", error);
});

// Set by vite-plugin-electron while serving; absent in a packaged build.
const devServerUrl = process.env.VITE_DEV_SERVER_URL;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

const NOTIFY_ITEM_ID = "notify-alerts";
const NOTIFY_REASON_ITEM_ID = "notify-alerts-reason";
const THROUGHPUT_ITEM_ID = "menubar-throughput";
const HIDE_ICON_ITEM_ID = "hide-tray-icon";
const WIDGET_ITEM_ID = "throughput-widget";

// Tray items updated in place after build (rebuilding would drop an open popup).
let notifyItem: MenuItem | null = null;
let notifyReasonItem: MenuItem | null = null;
let throughputItem: MenuItem | null = null;
let hideIconItem: MenuItem | null = null;
let widgetItem: MenuItem | null = null;
// What the Windows/Linux tray icon currently shows: the rates it was drawn for,
// or null for the app icon. Repainted only when the drawn figures change.
let trayReadoutKey: string | null = null;
let trayToolTip: string | null = null;
// Linux redraws an open tray menu whenever the icon or tooltip changes, so the
// once-a-second readout made it flicker. While the menu is open the readout holds
// still. A safety timer lets it go again in case the close event never arrives.
let trayMenuOpen = false;
let trayMenuOpenTimer: ReturnType<typeof setTimeout> | null = null;
const TRAY_MENU_HOLD_MAX_MS = 60_000;
// Rebuilt when the update state changes, so the update item can come and go.
let trayMenu: Menu | null = null;

// The live throughput readout, on every platform: the macOS menu-bar title, or on
// Windows and Linux the rates drawn into the tray icon itself (trayReadout.ts).
// Windows can also show the floating widget (throughputWidget.ts) as its own
// opt-in. Registered in dev too, but the window-closed feed is dark there since
// its recorder runs only in the packaged app.
const THROUGHPUT_TICK_MS = 1_000;
// Older than this, the feed is dead and the readout falls back to 0. Kept above
// RENDERER_REPORT_STALE_MS so a window-close handoff doesn't flash zero.
const THROUGHPUT_STALE_MS = 6_000;
// A digit's width, and unlike a normal space macOS won't trim it from a title edge.
const FIGURE_SPACE = " ";
// The readout is right-aligned in this fixed width, so the icon holds and the numbers
// swing in the gap before them. Fits "↓300.0Mb/s ↑300.0Mb/s" plus a gap from the icon.
const THROUGHPUT_TITLE_WIDTH = 18;
// A window quiet longer than this counts as not reporting, so the recorder takes over.
// Not just "window exists": a minimized one has its timers throttled.
const RENDERER_REPORT_STALE_MS = 4_000;

let latestThroughput: ThroughputSample | null = null;
// When the renderer last reported, so the watchdog can tell a reporting window from a
// quiet one (minimized, occluded, or closed) and hand the poll to the recorder.
let lastRendererReportMs = 0;
let throughputStaleTimer: ReturnType<typeof setInterval> | null = null;

// Why the last notification failed, or null while they're arriving. Learned by
// posting: macOS drops a request from an unregistered app silently, so only an attempt
// tells a working channel from a mute one.
let notificationFailureReason: string | null = null;

// A saved position from a display that's no longer connected (unplugged monitor)
// would open the window off-screen; only reuse it when its center still lands on
// some currently attached display.
function boundsOnConnectedDisplay(bounds: WindowBounds): boolean {
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  return screen.getAllDisplays().some(({ bounds: display }) => {
    return (
      center.x >= display.x &&
      center.x < display.x + display.width &&
      center.y >= display.y &&
      center.y < display.y + display.height
    );
  });
}

// Debounced so a drag or resize-in-progress doesn't write the settings file on every
// intermediate frame; only the position it settles on is worth persisting.
let saveBoundsTimer: ReturnType<typeof setTimeout> | null = null;

// getBounds() on a maximized or fullscreen window returns the full-screen rect, not
// the size the user actually chose — persisting that would make the next launch open
// at that screen-filling size, un-maximized, and stay stuck there since every save
// after would just re-persist it.
function saveBounds(): void {
  if (mainWindow === null || mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
  setPreference("windowBounds", mainWindow.getBounds());
}

function scheduleBoundsSave(): void {
  if (saveBoundsTimer !== null) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    saveBoundsTimer = null;
    saveBounds();
  }, 500);
}

function createWindow(): void {
  const savedBounds = preferences().windowBounds;
  const restoredBounds = savedBounds !== null && boundsOnConnectedDisplay(savedBounds);

  mainWindow = new BrowserWindow({
    width: restoredBounds ? savedBounds.width : 1500,
    height: restoredBounds ? savedBounds.height : 980,
    ...(restoredBounds ? { x: savedBounds.x, y: savedBounds.y } : {}),
    minWidth: 800,
    minHeight: 700,
    title: t("desktop.windowTitle"),
    titleBarStyle: "hiddenInset",
    // Linux takes the taskbar icon from the window when no desktop entry claims
    // it (an AppImage run straight from a folder); macOS and Windows use the bundle.
    ...(process.platform === "linux" ? { icon: iconPath } : {}),
    // The lights sit inside the sidebar's reserved top band (index.css).
    trafficLightPosition: { x: 10, y: 16 },
    show: false,
    // Matches index.css's dark --page. Electron's own default is white, which the
    // native close animation exposes as a flash — it composites over this color,
    // not the last-painted frame. The app defaults to dark theme (App.tsx), so
    // this is right for the common case; a user on light theme would see the
    // flash inverted, unaddressed here.
    backgroundColor: "#0b0e13",
    webPreferences: {
      preload: join(here, "preload.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: "no-user-gesture-required",
    },
  });

  // Keep the fixed window title; without this the page's <title> replaces it.
  mainWindow.on("page-title-updated", (event) => event.preventDefault());
  // Push notification state as the page loads, so the control's first paint is right.
  mainWindow.webContents.on("did-finish-load", () => {
    publishNotificationState();
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("move", scheduleBoundsSave);
  mainWindow.on("resize", scheduleBoundsSave);
  // Bounds are captured here, not in "closed": by then the window is destroyed and
  // getBounds() is no longer available. Catches whatever the debounce above hasn't
  // flushed yet.
  mainWindow.on("close", () => {
    if (saveBoundsTimer !== null) clearTimeout(saveBoundsTimer);
    saveBounds();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
    lastRendererReportMs = 0;
  });

  void mainWindow.loadURL(devServerUrl ?? APP_ENTRY_URL);
}

/** Bring the window forward, building it if the last one was closed. */
function showWindow(): void {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  } else {
    createWindow();
  }
}

// A minimized window still "has focus" but shows no banner, so it counts as away.
function windowIsForeground(): boolean {
  return mainWindow !== null && mainWindow.isFocused() && !mainWindow.isMinimized();
}

/** The macOS menu-bar image for the current preference. */
function macTrayImage() {
  const style = preferences().trayIconStyle;
  if (style === "original") {
    const image = nativeImage.createFromPath(iconPath);
    return image.isEmpty() ? image : image.resize({ width: 18, height: 18 });
  }
  const image = nativeImage.createFromPath(style === "outline" ? trayOutlinePath : trayIconPath);
  image.setTemplateImage(true);
  return image;
}

/** The Windows/Linux tray image when no readout replaces it: the app icon. */
function appTrayImage() {
  const image = nativeImage.createFromPath(iconPath);
  return image.isEmpty() ? image : image.resize({ width: 18, height: 18 });
}

/** The ↓/↑ rates drawn as the tray icon: a 16px image with a 2x representation for
 *  high-DPI panels. Linux once got the bare 32px drawing, which GNOME drew larger
 *  than the 18px app icon, stretching the hover highlight into an oval. */
function readoutTrayImage(downBps: number, upBps: number) {
  const large = renderReadout(downBps, upBps, 2);
  const small = renderReadout(downBps, upBps, 1);
  const image = nativeImage.createFromBitmap(small.buffer, {
    width: small.width,
    height: small.height,
    scaleFactor: 1,
  });
  image.addRepresentation({
    scaleFactor: 2,
    buffer: nativeImage
      .createFromBitmap(large.buffer, { width: large.width, height: large.height })
      .toPNG(),
  });
  return image;
}

/** Windows/Linux: show the readout as the tray icon, or put the app icon back
 *  (rates null). setImage only runs when the drawn figures change. */
function paintTrayReadout(rates: { downBps: number; upBps: number } | null): void {
  if (tray === null) return;
  const key = rates ? `${compactMbps(rates.downBps)}/${compactMbps(rates.upBps)}` : null;
  if (key === trayReadoutKey || trayMenuOpen) return;
  trayReadoutKey = key;
  tray.setImage(rates ? readoutTrayImage(rates.downBps, rates.upBps) : appTrayImage());
}

/** Whether anything is showing the live rates, so the feed has to keep running. */
function throughputReadoutWanted(): boolean {
  const prefs = preferences();
  return prefs.menuBarThroughput || (process.platform === "win32" && prefs.throughputWidget);
}

function createTray(): void {
  tray = new Tray(process.platform === "darwin" ? macTrayImage() : appTrayImage());
  setTrayToolTip("Skywatch");
  setTrayMenu(buildTrayMenu());
  // Left click opens the app; right click shows the menu (setContextMenu would make a
  // left click open the menu too on macOS). Linux is set in setTrayMenu instead.
  tray.on("click", showWindow);
  tray.on("right-click", () => {
    if (trayMenu !== null) tray?.popUpContextMenu(trayMenu);
  });
}

/** Swap in a freshly built tray menu. Linux trays (AppIndicator / StatusNotifier, as
 *  on Ubuntu) never emit click or right-click, so the menu has to be attached with
 *  setContextMenu there, or right-clicking the icon shows nothing. */
function setTrayMenu(menu: Menu): void {
  trayMenu = menu;
  menu.on("menu-will-show", () => {
    trayMenuOpen = true;
    if (trayMenuOpenTimer !== null) clearTimeout(trayMenuOpenTimer);
    trayMenuOpenTimer = setTimeout(releaseTrayMenuHold, TRAY_MENU_HOLD_MAX_MS);
  });
  menu.on("menu-will-close", releaseTrayMenuHold);
  syncLinuxTrayMenu();
}

/** The menu closed (or the hold ran out): let the readout move again. */
function releaseTrayMenuHold(): void {
  trayMenuOpen = false;
  if (trayMenuOpenTimer !== null) clearTimeout(trayMenuOpenTimer);
  trayMenuOpenTimer = null;
}

/** The tray tooltip, set only when its text changes or the menu is closed. */
function setTrayToolTip(text: string): void {
  if (tray === null || text === trayToolTip || trayMenuOpen) return;
  trayToolTip = text;
  tray.setToolTip(text);
}

/** Linux only picks up a changed item (a tick, a label) when the menu is attached
 *  again, so call this after changing one. No-op elsewhere. */
function syncLinuxTrayMenu(): void {
  if (process.platform === "linux" && tray !== null && trayMenu !== null) {
    tray.setContextMenu(trayMenu);
  }
}

/** A project link's address. Feedback carries this build's version and OS so the
 *  form arrives pre-filled; main builds it, so the window never supplies a URL. */
function projectLinkUrl(key: keyof typeof PROJECT_LINKS): string {
  return key === "feedback" ? feedbackUrl(app.getVersion(), process.platform) : PROJECT_LINKS[key];
}

/** Tell the window, refresh the tray's update item, and post the one-off
 *  notification for a release not announced before. */
function handleUpdateState(state: UpdateState): void {
  mainWindow?.webContents.send(UPDATE_STATE_CHANNEL, state);
  if (tray !== null) setTrayMenu(buildTrayMenu());
  if (!state.available || state.skipped || state.latest === null) return;
  if (preferences().notifiedUpdateVersion === state.latest) return;
  if (!notificationsRequested(notificationState())) return;
  setPreference("notifiedUpdateVersion", state.latest);
  void postNotification(
    t("desktop.updateNotificationTitle", { version: state.latest }),
    t("desktop.updateNotificationBody"),
  ).catch(() => {});
}

function buildTrayMenu(): Menu {
  const menu = Menu.buildFromTemplate([
    { label: t("desktop.openApp"), click: showWindow },
    // Only while a release newer than this one exists and hasn't been skipped.
    ...(updateState().available && !updateState().skipped
      ? [
          {
            label: t("desktop.updateAvailable", { version: updateState().latest }),
            click: () => void shell.openExternal(PROJECT_LINKS.download),
          },
        ]
      : []),
    { type: "separator" },
    {
      // Alerting runs when no window is open, so it must be switchable from the tray.
      id: NOTIFY_ITEM_ID,
      label: t("desktop.notifyMe"),
      type: "checkbox",
      // Opening value only; the checkbox owns its `checked` after this, and later
      // values are written by publishNotificationState.
      checked: notificationsRequested(notificationState()),
      click: (item) => {
        setPreference("notifications", item.checked);
        // Enabling posts one immediately: on macOS the first notification raises the
        // permission prompt and proves the channel works.
        if (item.checked) {
          const confirmation = notificationsOnConfirmation(t);
          void postNotification(confirmation.title, confirmation.body).catch(() => {});
        }
      },
    },
    {
      // Why the tick above refused to stay on. Hidden while notifications work.
      id: NOTIFY_REASON_ITEM_ID,
      label: "",
      enabled: false,
      visible: false,
    },
    // The label names the surface the readout lands on per platform.
    {
      id: THROUGHPUT_ITEM_ID,
      label:
        process.platform === "darwin"
          ? t("desktop.showThroughputMenuBar")
          : process.platform === "win32"
            ? t("desktop.showThroughputTaskbar")
            : t("desktop.showThroughputTray"),
      type: "checkbox" as const,
      checked: preferences().menuBarThroughput,
      click: (item: MenuItem) => setPreference("menuBarThroughput", item.checked),
    },
    ...(process.platform === "win32"
      ? [
          {
            id: WIDGET_ITEM_ID,
            label: t("desktop.floatingWidget"),
            type: "checkbox" as const,
            checked: preferences().throughputWidget,
            click: (item: MenuItem) => setPreference("throughputWidget", item.checked),
          },
        ]
      : []),
    ...(process.platform === "darwin"
      ? [
          {
            id: HIDE_ICON_ITEM_ID,
            label: t("desktop.hideMenuBarIcon"),
            type: "checkbox" as const,
            checked: preferences().hideTrayIcon,
            visible: preferences().menuBarThroughput,
            click: (item: MenuItem) => setPreference("hideTrayIcon", item.checked),
          },
        ]
      : []),
    {
      // openAsHidden + the wasOpenedAtLogin check below start collection with no window.
      label: t("desktop.startAtLogin"),
      type: "checkbox",
      checked: loginItemEnabled(),
      // A refused write leaves the box showing what is actually set.
      click: (item) => {
        if (!setLoginItem(item.checked)) item.checked = !item.checked;
      },
    },
    { type: "separator" },
    {
      label: t("desktop.sendFeedback"),
      click: () => void shell.openExternal(projectLinkUrl("feedback")),
    },
    { label: t("desktop.quit"), role: "quit" },
  ]);
  notifyItem = menu.getMenuItemById(NOTIFY_ITEM_ID);
  notifyReasonItem = menu.getMenuItemById(NOTIFY_REASON_ITEM_ID);
  throughputItem = menu.getMenuItemById(THROUGHPUT_ITEM_ID);
  hideIconItem = menu.getMenuItemById(HIDE_ICON_ITEM_ID);
  widgetItem = menu.getMenuItemById(WIDGET_ITEM_ID);
  applyMenuBarThroughput();
  updateThroughputWatchdog();
  return menu;
}

/** "↓39Kb/s ↑159Kb/s". Padded to a fixed width so the icon holds while the
 *  numbers swing in the leading gap — but that gap is dead space once the icon
 *  is hidden, so `padded` drops it for that case. */
function throughputTitle(downBps: number, upBps: number, padded = true): string {
  const readout = `↓${formatMenuBarRate(downBps)} ↑${formatMenuBarRate(upBps)}`;
  return padded ? readout.padStart(THROUGHPUT_TITLE_WIDTH, FIGURE_SPACE) : readout;
}

/** Blank the tray icon when the readout stands in for it, else show the template
 *  glyph. macOS only; the guard against a hidden icon with no title lives in the
 *  `menuBarThroughput` half of the condition. */
function applyTrayIcon(): void {
  if (tray === null || process.platform !== "darwin") return;
  const hidden = preferences().menuBarThroughput && preferences().hideTrayIcon;
  tray.setImage(hidden ? nativeImage.createEmpty() : macTrayImage());
}

/** Paint every readout from the latest throughput, or clear the ones that are off.
 *  A stale sample (dish unreachable) reads as 0, not a frozen value. macOS writes
 *  the tray title; Windows and Linux draw the rates into the tray icon; Windows
 *  can also drive the floating widget. The tooltip carries the full units. */
function applyMenuBarThroughput(): void {
  if (tray === null) return;
  const prefs = preferences();
  const trayOn = prefs.menuBarThroughput;
  const widgetOn = process.platform === "win32" && prefs.throughputWidget;
  // Written only on change: this runs every second, and touching a menu item is
  // not free on every platform.
  if (throughputItem !== null && throughputItem.checked !== trayOn) throughputItem.checked = trayOn;
  if (widgetItem !== null && widgetItem.checked !== prefs.throughputWidget) {
    widgetItem.checked = prefs.throughputWidget;
  }
  if (hideIconItem !== null && hideIconItem.visible !== trayOn) hideIconItem.visible = trayOn;
  applyTrayIcon();

  const sample = latestThroughput;
  const fresh = sample !== null && Date.now() - sample.atMs < THROUGHPUT_STALE_MS;
  const downBps = fresh ? sample.downBps : 0;
  const upBps = fresh ? sample.upBps : 0;

  if (process.platform === "darwin") {
    if (trayOn) {
      tray.setTitle(throughputTitle(downBps, upBps, !prefs.hideTrayIcon), {
        fontType: "monospaced",
      });
    } else {
      tray.setTitle("");
    }
  } else {
    paintTrayReadout(trayOn ? { downBps, upBps } : null);
  }

  // GNOME's tray shows no tooltips, and a per-second tooltip change is one more
  // redraw of the icon (and any open menu), so Linux keeps it fixed.
  setTrayToolTip(
    (trayOn || widgetOn) && process.platform !== "linux"
      ? `Skywatch\n↓ ${formatSpacedRate(downBps)}   ↑ ${formatSpacedRate(upBps)}`
      : "Skywatch",
  );

  if (widgetOn) {
    showThroughputWidget();
    paintThroughputWidget(formatSpacedRate(downBps), formatSpacedRate(upBps));
  } else if (process.platform === "win32") {
    hideThroughputWidget();
  }
}

/** Each beat: let the recorder poll the dish only when no window is reporting (start/
 *  stop, never fetch-then-discard, so the dish is never polled twice a second), then
 *  repaint — which ages a silent feed out to zero. */
function throughputTick(): void {
  const windowReporting = Date.now() - lastRendererReportMs < RENDERER_REPORT_STALE_MS;
  setLiveThroughputEnabled(!windowReporting);
  applyMenuBarThroughput();
}

/** Run the watchdog only while the readout is on; switching it off stops the poll too. */
function updateThroughputWatchdog(): void {
  const shouldRun = throughputReadoutWanted();
  if (shouldRun && throughputStaleTimer === null) {
    throughputStaleTimer = setInterval(throughputTick, THROUGHPUT_TICK_MS);
  } else if (!shouldRun && throughputStaleTimer !== null) {
    clearInterval(throughputStaleTimer);
    throughputStaleTimer = null;
    setLiveThroughputEnabled(false);
  }
}

/** Paint the recorder's reading while it's the one polling — i.e. no window is
 *  reporting its own fresher feed. The staleness guard drops a straggler that lands as
 *  a window comes back. A no-op until the collector runs (packaged app). */
function startMenuBarThroughput(): void {
  onThroughput((sample) => {
    if (Date.now() - lastRendererReportMs < RENDERER_REPORT_STALE_MS) return;
    latestThroughput = sample;
    applyMenuBarThroughput();
  });
}

/** On the first packaged run, start with the machine — a recorder that only runs while
 *  the app is open would miss the outages that matter. A dev run must not leave a login
 *  item pointing at node_modules/electron, so there it only clears one. */
function configureLoginItem(): void {
  if (!app.isPackaged) {
    // macOS refuses login-item changes for a non-bundled app; only clear if present.
    if (loginItemEnabled()) setLoginItem(false);
    return;
  }
  const marker = join(app.getPath("userData"), ".setup-done");
  if (existsSync(marker)) return;
  // Not marked done when it did not take, so the default is tried again next launch.
  if (!setLoginItem(true)) return;
  try {
    writeFileSync(marker, new Date().toISOString());
  } catch {
    // Non-fatal: we just re-offer the default next launch.
  }
}

/** The account session: sign-in window, and the renderer's /cloud/* calls carried over
 *  IPC. A dev-server window can't fetch app:// routes directly; routing both through
 *  one handler gives the desktop app one session however it launched. */
function registerCloudHandlers(): void {
  ipcMain.handle("starlink-signin", (event) =>
    signIn(BrowserWindow.fromWebContents(event.sender) ?? undefined),
  );
  ipcMain.handle(
    "cloud-request",
    async (
      _event,
      { path, method = "GET", body }: { path: string; method?: string; body?: unknown },
    ) => {
      // This bridge is for the cloud routes alone; it must not reach anything else.
      if (!path.startsWith("/cloud/")) return { status: 404, body: { error: "not_found" } };
      // Routed on pathname alone; the origin only makes the URL absolute. Nothing dials it.
      const request = new Request(new URL(path, "http://desktop.invalid").toString(), {
        method,
        ...(body === undefined
          ? {}
          : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      const response = await handleCloudRequest(request);
      return { status: response.status, body: await response.json() };
    },
  );
}

/** Why the OS won't post, phrased for the person who clicked enable. An unsigned dev
 *  run is refused whatever the System Settings switch says, since macOS won't post for
 *  a binary it can't verify. */
function undeliverableReason(): string {
  return app.isPackaged
    ? t("desktop.notificationsUndeliverable")
    : t("desktop.notificationsDevRun");
}

/** The one notification answer every surface renders: stored request + channel as last
 *  observed. */
function notificationState(): NotificationState {
  const wanted = preferences().notifications;
  return notificationFailureReason === null
    ? { wanted, deliverable: true }
    : { wanted, deliverable: false, reason: notificationFailureReason };
}

/** Single writer of the notification state to every surface (tray items + the window's
 *  control), so none of them can disagree. */
function publishNotificationState(): void {
  const state = notificationState();
  if (notifyItem !== null) notifyItem.checked = notificationsRequested(state);
  if (notifyReasonItem !== null) {
    const problem = notificationsProblem(state);
    notifyReasonItem.visible = problem !== null;
    notifyReasonItem.label = problem ?? "";
  }
  syncLinuxTrayMenu();
  mainWindow?.webContents.send(NOTIFICATION_STATE_CHANNEL, state);
}

/** Record what an attempt proved about the channel, and show it if that changed. */
function recordDelivery(delivered: boolean): void {
  const reason = delivered ? null : undeliverableReason();
  if (reason === notificationFailureReason) return;
  notificationFailureReason = reason;
  publishNotificationState();
}

/** Post one notification and report whether the OS took it. No custom sound: macOS
 *  ignores app-bundled sounds and plays its default, governed by the per-app settings.
 *  The per-severity chime is the renderer's job, window-in-front only. */
function postNotification(
  title: string,
  body: string,
): Promise<{ delivered: boolean; reason?: string }> {
  if (!Notification.isSupported()) {
    recordDelivery(false);
    return Promise.resolve({ delivered: false, reason: undeliverableReason() });
  }
  const notification = new Notification({ title, body });
  notification.on("click", showWindow);
  // Report whether it actually reached the user, so the channel state is refreshed by
  // ordinary alerts and not only by a toggle.
  return new Promise((resolve) => {
    let settled = false;
    const settle = (delivered: boolean) => {
      if (settled) return;
      settled = true;
      recordDelivery(delivered);
      resolve(
        delivered ? { delivered: true } : { delivered: false, reason: undeliverableReason() },
      );
    };
    notification.on("show", () => settle(true));
    notification.on("failed", () => settle(false));
    notification.show();
    // Not every platform emits `show`; assume success over a missing event.
    setTimeout(() => settle(true), 1_500);
  });
}

/** Announce what the recorder finds, with or without a window — the whole reason the
 *  app runs a recorder. With the window in front the renderer sounds its own chime and
 *  this posts nothing; backgrounded or closed, this posts the OS notification. */
function startAlertNotifications(): void {
  const throttle = new NotificationThrottle();
  onAlertTransitions((transitions) => {
    // Only an explicit yes; an unseeded preference is unknown, not consent.
    if (preferences().notifications !== true) return;
    for (const transition of transitions) {
      const notification = describeTransition(transition, t);
      if (!notification) continue;
      // Stamped from the reading, so a flapping link is rate-limited by device time.
      if (!throttle.allow(notification.key, transition.atMs)) continue;
      // In front of the user → the window sounds its own chime; skip the OS banner.
      if (windowIsForeground()) continue;
      void postNotification(notification.title, notification.body).catch(() => {});
    }
  });
}

/** Facts about this host that only main can answer. */
function registerHostHandlers(): void {
  // get_clients answers everyone identically, so "this device" can only be settled
  // from the host's own interfaces, plus the roster entry a window on the router's
  // network has since matched to them.
  ipcMain.handle("get-self-identity", () => hostIdentity());
  // Written whenever the window resolves this machine on a roster read over the LAN.
  ipcMain.handle("remember-self-device", (_event, clientId: unknown) => {
    if (typeof clientId === "number") rememberSelfDevice(clientId);
  });
  ipcMain.handle("get-recorder-in-process", () => !devServerUrl);
  // Opens the repo, donation or download page. Takes a key, never a URL, so the
  // renderer can only ever reach the fixed links in core/projectLinks.ts.
  ipcMain.on("open-project-link", (_event, key: unknown) => {
    if (isProjectLinkKey(key)) void shell.openExternal(projectLinkUrl(key));
  });
  // The update check: its state, the Settings switch, and "Skip this version".
  ipcMain.handle("get-update-state", () => updateState());
  ipcMain.handle("set-update-checks", (_event, on: unknown) => {
    setUpdateChecks(on === true);
    return updateState();
  });
  ipcMain.handle("skip-update", (_event, version: unknown) => {
    if (typeof version === "string") skipUpdate(version);
    return updateState();
  });
  ipcMain.handle("get-router-address", () => routerAddress());
  // An address that does not parse is rejected here rather than stored and
  // silently ignored later, so the window can tell the user it was refused.
  ipcMain.handle("set-router-address", (_event, address: string | null): RouterAddress | null => {
    const normalized = address === null ? null : normalizeIpAddress(address);
    if (address !== null && normalized === null) return null;
    setPreference("routerAddress", normalized);
    return routerAddress();
  });
}

/** The window shows the default as a placeholder, so it is told it rather than
 *  keeping its own copy that could drift from what this process actually dials. */
function routerAddress(): RouterAddress {
  return { router: preferences().routerAddress, routerDefault: ROUTER_LAN_ADDRESS };
}

function registerNotificationHandler(): void {
  ipcMain.handle("notify", (_event, { title, body }: { title: string; body: string }) =>
    postNotification(title, body),
  );
  // State lives here because the recorder in this process acts on it with no window.
  ipcMain.handle("get-notification-state", () => notificationState());
  ipcMain.handle("set-notifications-wanted", (_event, wanted: boolean) => {
    setPreference("notifications", wanted === true);
    return notificationState();
  });
  onPreferencesChanged(publishNotificationState);
}

/** The window's control over the throughput readout, on every platform, plus the
 *  Windows-only floating widget (absent elsewhere, so its settings row is too). */
function registerMenuBarThroughputHandler(): void {
  ipcMain.handle("get-menubar-throughput", () => preferences().menuBarThroughput);
  ipcMain.handle("set-menubar-throughput", (_event, on: boolean) => {
    setPreference("menuBarThroughput", on === true);
    return preferences().menuBarThroughput;
  });
  if (process.platform === "win32") {
    ipcMain.handle("get-throughput-widget", () => preferences().throughputWidget);
    ipcMain.handle("set-throughput-widget", (_event, on: boolean) => {
      setPreference("throughputWidget", on === true);
      return preferences().throughputWidget;
    });
  }
  if (process.platform === "darwin") {
    ipcMain.handle("get-hide-tray-icon", () => preferences().hideTrayIcon);
    ipcMain.handle("set-hide-tray-icon", (_event, hidden: boolean) => {
      setPreference("hideTrayIcon", hidden === true);
      return preferences().hideTrayIcon;
    });
    ipcMain.handle("get-tray-icon-style", () => preferences().trayIconStyle);
    ipcMain.handle("set-tray-icon-style", (_event, style: unknown) => {
      setPreference(
        "trayIconStyle",
        style === "template" || style === "outline" ? style : "original",
      );
      return preferences().trayIconStyle;
    });
  }
  // The open window's live throughput — the same 1s dish reading the dashboard draws.
  // The timestamp marks the renderer as reporting, so the recorder's poll defers.
  ipcMain.on("report-throughput", (_event, downBps: number, upBps: number) => {
    lastRendererReportMs = Date.now();
    if (!throughputReadoutWanted()) return;
    latestThroughput = { downBps, upBps, atMs: lastRendererReportMs };
    applyMenuBarThroughput();
  });
  // One writer for both surfaces: a toggle from tray or window repaints, starts/stops
  // the watchdog, and tells any open window so its switch follows.
  onPreferencesChanged((prefs) => {
    applyMenuBarThroughput();
    updateThroughputWatchdog();
    mainWindow?.webContents.send(MENUBAR_THROUGHPUT_CHANNEL, prefs.menuBarThroughput);
    if (hideIconItem !== null) hideIconItem.checked = prefs.hideTrayIcon;
    syncLinuxTrayMenu();
    mainWindow?.webContents.send(HIDE_TRAY_ICON_CHANNEL, prefs.hideTrayIcon);
    mainWindow?.webContents.send(TRAY_ICON_STYLE_CHANNEL, prefs.trayIconStyle);
    mainWindow?.webContents.send(THROUGHPUT_WIDGET_CHANNEL, prefs.throughputWidget);
  });
}

void app.whenReady().then(async () => {
  // A second launch (the desktop shortcut while the tray copy runs) would start a
  // second collector and crash on the data-dir writer lock; hand the launch to the
  // running instance instead.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on("second-instance", showWindow);
  // Dev shows Electron's default icon; a packaged build carries its own, so set the
  // dock icon only in dev.
  if (process.platform === "darwin" && !app.isPackaged) {
    const icon = nativeImage.createFromPath(iconPath);
    if (!icon.isEmpty()) app.dock?.setIcon(icon);
  }
  // The cloud account belongs to this host, not to packaging; bound before the window
  // loads so the renderer's first /cloud/* call has somewhere to land.
  // Against a dev server, the session is the one that server's cloud proxy holds:
  // the recorder runs inside it, so a separate session here would leave a window
  // signed in and its own limits unenforceable.
  startCloud(rendererRoot, devServerUrl ? resolve(process.cwd(), ".starlink-cookie") : undefined);
  registerCloudHandlers();
  // A dev server runs its own recorder; a second collector here would double-poll
  // the dish.
  if (!devServerUrl) {
    await startCollector(rendererRoot);
    handleAppProtocol(rendererRoot, handleApiRequest, handleCloudRequest);
    configureLoginItem();
    // Bound to the recorder just started, so alerting begins with the app, not a window.
    startAlertNotifications();
    startMenuBarThroughput();
  }
  // Registered for dev and packaged alike: notifications are the alerting channel.
  registerNotificationHandler();
  registerMenuBarThroughputHandler();
  registerHostHandlers();
  createTray();
  // Runs in dev too, so a lowered package.json version shows the popup.
  startUpdateChecks(handleUpdateState);
  // A login-triggered launch stays in the tray (no window), so booting doesn't pop one.
  if (!openedAtLogin()) createWindow();
});

// Lives in the tray after its window closes, so collection keeps running; quits only
// via the tray's Quit. Hence no quit on window-all-closed.
app.on("window-all-closed", () => {});

app.on("activate", showWindow);
