// The dashboard window. There is at most one; closing it leaves the app running
// in the tray, and showWindow() builds a new one when needed.

import { BrowserWindow, screen } from "electron";
import { APP_ENTRY_URL } from "./appProtocol";
import { t } from "./i18n";
import { devServerUrl, iconPath, preloadPath } from "./paths";
import { preferences, setPreference, type WindowBounds } from "./preferences";

const DEFAULT_SIZE = { width: 1500, height: 980 };
const BOUNDS_SAVE_DELAY_MS = 500;

let mainWindow: BrowserWindow | null = null;
let saveBoundsTimer: ReturnType<typeof setTimeout> | null = null;
const loadListeners = new Set<() => void>();
const closeListeners = new Set<() => void>();

/** Runs each time a window finishes loading the page. */
export function onWindowLoaded(listener: () => void): void {
  loadListeners.add(listener);
}

/** Runs when the window is closed. */
export function onWindowClosed(listener: () => void): void {
  closeListeners.add(listener);
}

/** Send a push message to the window, if one is open. */
export function sendToWindow(channel: string, ...args: unknown[]): void {
  mainWindow?.webContents.send(channel, ...args);
}

/** Whether the window is open, focused and not minimized. */
export function windowIsForeground(): boolean {
  return mainWindow !== null && mainWindow.isFocused() && !mainWindow.isMinimized();
}

/** Saved bounds from an unplugged monitor would open off-screen: only reuse them
 *  when their centre is on a connected display. */
function onConnectedDisplay(bounds: WindowBounds): boolean {
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  return screen
    .getAllDisplays()
    .some(
      ({ bounds: display }) =>
        x >= display.x &&
        x < display.x + display.width &&
        y >= display.y &&
        y < display.y + display.height,
    );
}

/** A maximized or fullscreen window reports the screen size, not the size the
 *  user chose, so those are never saved. */
function saveBounds(): void {
  if (mainWindow === null || mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
  setPreference("windowBounds", mainWindow.getBounds());
}

/** Save once a drag or resize settles, not on every frame. */
function scheduleBoundsSave(): void {
  if (saveBoundsTimer !== null) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    saveBoundsTimer = null;
    saveBounds();
  }, BOUNDS_SAVE_DELAY_MS);
}

export function createWindow(): void {
  const saved = preferences().windowBounds;
  const bounds = saved !== null && onConnectedDisplay(saved) ? saved : null;

  mainWindow = new BrowserWindow({
    width: bounds?.width ?? DEFAULT_SIZE.width,
    height: bounds?.height ?? DEFAULT_SIZE.height,
    ...(bounds ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: 800,
    minHeight: 700,
    title: t("desktop.windowTitle"),
    titleBarStyle: "hiddenInset",
    // Linux takes the taskbar icon from the window when no desktop entry
    // provides one (an AppImage run from a folder).
    ...(process.platform === "linux" ? { icon: iconPath } : {}),
    // Inside the sidebar's reserved top band (index.css).
    trafficLightPosition: { x: 10, y: 16 },
    show: false,
    // The dark --page colour. Electron's default white flashes during the
    // native close animation.
    backgroundColor: "#0b0e13",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: "no-user-gesture-required",
    },
  });

  // Keep our title instead of the page's <title>.
  mainWindow.on("page-title-updated", (event) => event.preventDefault());
  mainWindow.webContents.on("did-finish-load", () => {
    for (const listener of loadListeners) listener();
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("move", scheduleBoundsSave);
  mainWindow.on("resize", scheduleBoundsSave);
  // Saved on "close": by "closed" the window is gone and has no bounds.
  mainWindow.on("close", () => {
    if (saveBoundsTimer !== null) clearTimeout(saveBoundsTimer);
    saveBounds();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
    for (const listener of closeListeners) listener();
  });

  void mainWindow.loadURL(devServerUrl ?? APP_ENTRY_URL);
}

/** Bring the window forward, building it if it was closed. */
export function showWindow(): void {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  } else {
    createWindow();
  }
}
