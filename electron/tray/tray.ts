// The tray (macOS menu bar) icon and its menu.
//
// Platform differences:
// - macOS/Windows: left click opens the window, right click pops up the menu.
// - Linux (AppIndicator, e.g. Ubuntu) never sends click events, so the menu is
//   attached with setContextMenu, and it must be attached again after any item
//   changes (syncLinuxTrayMenu) or Linux keeps showing the old state.
// - Linux redraws an open menu whenever the icon or tooltip changes, which made
//   it flicker; while the menu is open the tooltip is held still.

import { Menu, nativeImage, shell, Tray, type MenuItem } from "electron";
import { PROJECT_LINKS } from "../../core/projectLinks";
import {
  notificationsOnConfirmation,
  notificationsProblem,
  notificationsRequested,
} from "../../core/alertNotification";
import { t } from "../i18n";
import { loginItemEnabled, setLoginItem } from "../loginItem";
import { notificationState, notify, onNotificationStateChange } from "../notifications";
import { iconPath, trayOutlinePath, trayTemplatePath } from "../paths";
import { onPreferencesChanged, preferences, setPreference } from "../preferences";
import { projectLinkUrl } from "../projectLinkUrl";
import { updateState } from "../updateCheck";
import { showWindow } from "../window";

const ITEM = {
  notify: "notify-alerts",
  notifyReason: "notify-alerts-reason",
  menuBarThroughput: "menubar-throughput",
  hideIcon: "hide-tray-icon",
  widget: "throughput-widget",
} as const;

/** Safety release in case "menu-will-close" never arrives. */
const MENU_HOLD_MAX_MS = 60_000;
const ICON_SIZE = { width: 18, height: 18 };

let tray: Tray | null = null;
let trayMenu: Menu | null = null;
let toolTip: string | null = null;
let menuOpen = false;
let menuOpenTimer: ReturnType<typeof setTimeout> | null = null;
const rebuildListeners = new Set<() => void>();

/** Items changed in place after the menu is built (rebuilding would close it). */
let items: {
  notify: MenuItem | null;
  notifyReason: MenuItem | null;
  menuBarThroughput: MenuItem | null;
  hideIcon: MenuItem | null;
  widget: MenuItem | null;
} = { notify: null, notifyReason: null, menuBarThroughput: null, hideIcon: null, widget: null };

export function trayExists(): boolean {
  return tray !== null;
}

// ---- Icon ----

function appIcon() {
  const image = nativeImage.createFromPath(iconPath);
  return image.isEmpty() ? image : image.resize(ICON_SIZE);
}

/** The macOS menu-bar image in the chosen style. */
function macIcon() {
  const style = preferences().trayIconStyle;
  if (style === "original") return appIcon();
  const image = nativeImage.createFromPath(
    style === "outline" ? trayOutlinePath : trayTemplatePath,
  );
  image.setTemplateImage(true);
  return image;
}

/** macOS: show the chosen icon, or none when the user hid it behind the readout. */
export function refreshTrayIcon(): void {
  if (tray === null || process.platform !== "darwin") return;
  const prefs = preferences();
  const hidden = prefs.menuBarThroughput && prefs.hideTrayIcon;
  tray.setImage(hidden ? nativeImage.createEmpty() : macIcon());
}

// ---- Title and tooltip ----

/** macOS only: text beside the menu-bar icon. */
export function setTrayTitle(title: string): void {
  if (title === "") tray?.setTitle("");
  else tray?.setTitle(title, { fontType: "monospaced" });
}

/** Set only when the text changes, and never while the menu is open. */
export function setTrayToolTip(text: string): void {
  if (tray === null || text === toolTip || menuOpen) return;
  toolTip = text;
  tray.setToolTip(text);
}

// ---- Menu ----

function syncLinuxTrayMenu(): void {
  if (process.platform === "linux" && tray !== null && trayMenu !== null) {
    tray.setContextMenu(trayMenu);
  }
}

function releaseMenuHold(): void {
  menuOpen = false;
  if (menuOpenTimer !== null) clearTimeout(menuOpenTimer);
  menuOpenTimer = null;
}

function setTrayMenu(menu: Menu): void {
  trayMenu = menu;
  menu.on("menu-will-show", () => {
    menuOpen = true;
    if (menuOpenTimer !== null) clearTimeout(menuOpenTimer);
    menuOpenTimer = setTimeout(releaseMenuHold, MENU_HOLD_MAX_MS);
  });
  menu.on("menu-will-close", releaseMenuHold);
  syncLinuxTrayMenu();
}

function checkbox(
  id: string,
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
  extra: { visible?: boolean } = {},
) {
  return {
    id,
    label,
    type: "checkbox" as const,
    checked,
    ...extra,
    click: (item: MenuItem) => onChange(item.checked),
  };
}

function buildTrayMenu(): Menu {
  const prefs = preferences();
  const update = updateState();
  const mac = process.platform === "darwin";
  const windows = process.platform === "win32";

  const menu = Menu.buildFromTemplate([
    { label: t("desktop.openApp"), click: showWindow },
    ...(update.available && !update.skipped
      ? [
          {
            label: t("desktop.updateAvailable", { version: update.latest }),
            click: () => void shell.openExternal(PROJECT_LINKS.download),
          },
        ]
      : []),
    { type: "separator" },
    // Alerts arrive with no window open, so they can be switched from here.
    checkbox(
      ITEM.notify,
      t("desktop.notifyMe"),
      notificationsRequested(notificationState()),
      (checked) => {
        setPreference("notifications", checked);
        // The first notification triggers the macOS permission prompt and
        // proves the channel works.
        if (checked) {
          const confirmation = notificationsOnConfirmation(t);
          notify(confirmation.title, confirmation.body);
        }
      },
    ),
    // Why notifications aren't arriving. Hidden while they work.
    { id: ITEM.notifyReason, label: "", enabled: false, visible: false },
    // Tray.setTitle exists only on macOS.
    ...(mac
      ? [
          checkbox(
            ITEM.menuBarThroughput,
            t("desktop.showThroughputMenuBar"),
            prefs.menuBarThroughput,
            (checked) => setPreference("menuBarThroughput", checked),
          ),
        ]
      : []),
    ...(windows
      ? [
          checkbox(ITEM.widget, t("desktop.floatingWidget"), prefs.throughputWidget, (checked) =>
            setPreference("throughputWidget", checked),
          ),
        ]
      : []),
    ...(mac
      ? [
          checkbox(
            ITEM.hideIcon,
            t("desktop.hideMenuBarIcon"),
            prefs.hideTrayIcon,
            (checked) => setPreference("hideTrayIcon", checked),
            { visible: prefs.menuBarThroughput },
          ),
        ]
      : []),
    {
      label: t("desktop.startAtLogin"),
      type: "checkbox",
      checked: loginItemEnabled(),
      // If the OS refuses, put the tick back to what is really set.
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

  items = {
    notify: menu.getMenuItemById(ITEM.notify),
    notifyReason: menu.getMenuItemById(ITEM.notifyReason),
    menuBarThroughput: menu.getMenuItemById(ITEM.menuBarThroughput),
    hideIcon: menu.getMenuItemById(ITEM.hideIcon),
    widget: menu.getMenuItemById(ITEM.widget),
  };
  return menu;
}

/** Runs after each menu rebuild (the readout repaints from it). */
export function onTrayMenuRebuilt(listener: () => void): void {
  rebuildListeners.add(listener);
}

/** Build the menu again, e.g. when an update appears or is skipped. */
export function rebuildTrayMenu(): void {
  if (tray === null) return;
  setTrayMenu(buildTrayMenu());
  for (const listener of rebuildListeners) listener();
}

/** Keep the readout items in step with the preferences. Written only on change:
 *  this runs every second. */
export function syncReadoutItems(menuBarOn: boolean, widgetOn: boolean): void {
  const { menuBarThroughput, widget, hideIcon } = items;
  if (menuBarThroughput !== null && menuBarThroughput.checked !== menuBarOn)
    menuBarThroughput.checked = menuBarOn;
  if (widget !== null && widget.checked !== widgetOn) widget.checked = widgetOn;
  if (hideIcon !== null && hideIcon.visible !== menuBarOn) hideIcon.visible = menuBarOn;
}

export function createTray(): void {
  tray = new Tray(process.platform === "darwin" ? macIcon() : appIcon());
  setTrayToolTip("Skywatch");
  rebuildTrayMenu();
  // setContextMenu would make a left click open the menu on macOS, so the
  // menu is popped up by hand. Linux uses setContextMenu (see setTrayMenu).
  tray.on("click", showWindow);
  tray.on("right-click", () => {
    if (trayMenu !== null) tray?.popUpContextMenu(trayMenu);
  });

  onNotificationStateChange((state) => {
    if (items.notify !== null) items.notify.checked = notificationsRequested(state);
    if (items.notifyReason !== null) {
      const problem = notificationsProblem(state);
      items.notifyReason.visible = problem !== null;
      items.notifyReason.label = problem ?? "";
    }
    syncLinuxTrayMenu();
  });
  onPreferencesChanged((prefs) => {
    if (items.hideIcon !== null) items.hideIcon.checked = prefs.hideTrayIcon;
    syncLinuxTrayMenu();
  });
}
