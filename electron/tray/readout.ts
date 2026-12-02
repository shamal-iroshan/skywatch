// The live throughput readout: the macOS menu-bar title, the tray tooltip, and
// the Windows floating widget. Windows and Linux tray icons show no figures.
//
// Two sources feed it. While a window is open it reports the dashboard's own
// 1 s reading; otherwise the recorder polls the dish itself. Only one of them
// runs at a time, so the dish is never asked twice a second.

import { ipcMain } from "electron";
import { onThroughput, setLiveThroughputEnabled, type ThroughputSample } from "../collector";
import {
  HIDE_TRAY_ICON_CHANNEL,
  MENUBAR_THROUGHPUT_CHANNEL,
  THROUGHPUT_WIDGET_CHANNEL,
  TRAY_ICON_STYLE_CHANNEL,
} from "../ipc";
import { onPreferencesChanged, preferences, setPreference } from "../preferences";
import { onWindowClosed, sendToWindow } from "../window";
import {
  hideThroughputWidget,
  paintThroughputWidget,
  showThroughputWidget,
} from "./floatingWidget";
import { formatMenuBarRate, formatSpacedRate } from "./rateFormat";
import {
  onTrayMenuRebuilt,
  refreshTrayIcon,
  setTrayTitle,
  setTrayToolTip,
  syncReadoutItems,
  trayExists,
} from "./tray";

const TICK_MS = 1_000;
/** A window quiet this long (minimized windows are throttled) hands the polling
 *  to the recorder. */
const RENDERER_REPORT_STALE_MS = 4_000;
/** A reading older than this shows as 0. Longer than the handover above, so
 *  closing the window doesn't flash a zero. */
const SAMPLE_STALE_MS = 6_000;
/** Width the title is right-aligned to, so the icon stays put while numbers
 *  change. Fits "↓300.0Mb/s ↑300.0Mb/s" plus a gap. */
const TITLE_WIDTH = 18;
/** Digit-wide space that macOS doesn't trim from the title. */
const FIGURE_SPACE = " ";

let latest: ThroughputSample | null = null;
let lastRendererReportMs = 0;
let tickTimer: ReturnType<typeof setInterval> | null = null;

function menuBarReadoutOn(): boolean {
  return process.platform === "darwin" && preferences().menuBarThroughput;
}

function widgetOn(): boolean {
  return process.platform === "win32" && preferences().throughputWidget;
}

function readoutWanted(): boolean {
  return menuBarReadoutOn() || widgetOn();
}

function rendererReporting(): boolean {
  return Date.now() - lastRendererReportMs < RENDERER_REPORT_STALE_MS;
}

/** "↓39Kb/s ↑159Kb/s", padded to a fixed width unless the icon is hidden. */
function menuBarTitle(downBps: number, upBps: number, padded: boolean): string {
  const text = `↓${formatMenuBarRate(downBps)} ↑${formatMenuBarRate(upBps)}`;
  return padded ? text.padStart(TITLE_WIDTH, FIGURE_SPACE) : text;
}

/** Repaint every readout from the latest reading, or clear the ones that are off. */
function paint(): void {
  if (!trayExists()) return;
  const menuBarOn = menuBarReadoutOn();
  const widget = widgetOn();
  syncReadoutItems(menuBarOn, preferences().throughputWidget);
  refreshTrayIcon();

  const fresh = latest !== null && Date.now() - latest.atMs < SAMPLE_STALE_MS;
  const downBps = fresh ? latest!.downBps : 0;
  const upBps = fresh ? latest!.upBps : 0;

  if (process.platform === "darwin") {
    setTrayTitle(menuBarOn ? menuBarTitle(downBps, upBps, !preferences().hideTrayIcon) : "");
  }
  // GNOME shows no tray tooltips, and changing it redraws an open menu.
  setTrayToolTip(
    (menuBarOn || widget) && process.platform !== "linux"
      ? `Skywatch\n↓ ${formatSpacedRate(downBps)}   ↑ ${formatSpacedRate(upBps)}`
      : "Skywatch",
  );

  if (widget) {
    showThroughputWidget();
    paintThroughputWidget(formatSpacedRate(downBps), formatSpacedRate(upBps));
  } else if (process.platform === "win32") {
    hideThroughputWidget();
  }
}

/** Each second: let the recorder poll only while no window reports, then repaint
 *  (which ages a silent feed to zero). */
function tick(): void {
  setLiveThroughputEnabled(!rendererReporting());
  paint();
}

/** Run the ticker only while some readout is on. */
function updateTicker(): void {
  const wanted = readoutWanted();
  if (wanted && tickTimer === null) {
    tickTimer = setInterval(tick, TICK_MS);
  } else if (!wanted && tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
    setLiveThroughputEnabled(false);
  }
}

/** Listen to the recorder's feed. Only runs in the packaged app (the dev server
 *  runs its own recorder). */
export function startRecorderThroughputFeed(): void {
  onThroughput((sample) => {
    // A late reading from the recorder while a window has taken over again.
    if (rendererReporting()) return;
    latest = sample;
    paint();
  });
}

/** IPC for the readout preferences and the window's throughput reports. */
export function registerReadoutIpc(): void {
  if (process.platform === "darwin") {
    ipcMain.handle("get-menubar-throughput", () => preferences().menuBarThroughput);
    ipcMain.handle("set-menubar-throughput", (_event, on: boolean) => {
      setPreference("menuBarThroughput", on === true);
      return preferences().menuBarThroughput;
    });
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
  if (process.platform === "win32") {
    ipcMain.handle("get-throughput-widget", () => preferences().throughputWidget);
    ipcMain.handle("set-throughput-widget", (_event, on: boolean) => {
      setPreference("throughputWidget", on === true);
      return preferences().throughputWidget;
    });
  }
  // The window's own 1 s reading; also marks the window as reporting.
  ipcMain.on("report-throughput", (_event, downBps: number, upBps: number) => {
    lastRendererReportMs = Date.now();
    if (!readoutWanted()) return;
    latest = { downBps, upBps, atMs: lastRendererReportMs };
    paint();
  });
  onWindowClosed(() => {
    lastRendererReportMs = 0;
  });
  onTrayMenuRebuilt(() => {
    paint();
    updateTicker();
  });
  // One place reacts to a change from either the tray or the window, and tells
  // an open window so its switches follow.
  onPreferencesChanged((prefs) => {
    paint();
    updateTicker();
    sendToWindow(MENUBAR_THROUGHPUT_CHANNEL, prefs.menuBarThroughput);
    sendToWindow(HIDE_TRAY_ICON_CHANNEL, prefs.hideTrayIcon);
    sendToWindow(TRAY_ICON_STYLE_CHANNEL, prefs.trayIconStyle);
    sendToWindow(THROUGHPUT_WIDGET_CHANNEL, prefs.throughputWidget);
  });
}
