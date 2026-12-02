// The Electron main process: start-up and wiring only.
//
// Skywatch is a background recorder. It keeps running in the tray after its
// window closes and quits only from the tray's Quit. The sandboxed window talks
// to this process through the preload bridge; no localhost port is opened.
//
//   window.ts          the dashboard window
//   tray/              tray icon and menu, throughput readout, Windows widget
//   notifications.ts   alert notifications and their on/off state
//   hostIpc.ts         identity, links, router address, updates, account bridge
//   collector.ts       the in-process recorder
//   cloud.ts           the Starlink account session
//   crashGuard.ts      keeps network errors from showing a crash dialog

import { app, nativeImage } from "electron";
import { resolve } from "node:path";
import { handleAppProtocol, registerAppProtocolScheme } from "./appProtocol";
import { handleCloudRequest, startCloud } from "./cloud";
import { handleApiRequest, startCollector } from "./collector";
import { installCrashGuard } from "./crashGuard";
import { registerCloudIpc, registerHostIpc, startUpdateNotices } from "./hostIpc";
import { applyFirstRunLoginItem, openedAtLogin } from "./loginItem";
import { registerNotificationIpc, startAlertNotifications } from "./notifications";
import { devServerUrl, iconPath, rendererRoot } from "./paths";
import { registerReadoutIpc, startRecorderThroughputFeed } from "./tray/readout";
import { createTray } from "./tray/tray";
import { createWindow, showWindow } from "./window";

// Sets the per-user data folder; must happen before anything reads it.
app.setName("Skywatch");
// Must be registered before the app is ready.
registerAppProtocolScheme();
installCrashGuard();

async function startApp(): Promise<void> {
  // A second launch hands over to the running copy instead of starting a second
  // recorder (which would fail on the data folder lock).
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on("second-instance", showWindow);

  // Packaged builds carry their own dock icon; dev would show Electron's.
  if (process.platform === "darwin" && !app.isPackaged) {
    const icon = nativeImage.createFromPath(iconPath);
    if (!icon.isEmpty()) app.dock?.setIcon(icon);
  }

  // Before the window loads, so its first /cloud/* call is answered. Against a
  // dev server, share that server's session: its recorder enforces the limits.
  startCloud(rendererRoot, devServerUrl ? resolve(process.cwd(), ".starlink-cookie") : undefined);
  registerCloudIpc();

  // A dev server runs its own recorder; a second one here would double-poll.
  if (!devServerUrl) {
    await startCollector(rendererRoot);
    handleAppProtocol(rendererRoot, handleApiRequest, handleCloudRequest);
    applyFirstRunLoginItem();
    // Alerts start with the app, not with a window.
    startAlertNotifications();
    startRecorderThroughputFeed();
  }

  registerNotificationIpc();
  registerReadoutIpc();
  registerHostIpc();
  createTray();
  startUpdateNotices();
  // Launched at login: stay in the tray.
  if (!openedAtLogin()) createWindow();
}

void app.whenReady().then(startApp);

// Closing the window keeps the recorder running in the tray.
app.on("window-all-closed", () => {});
app.on("activate", showWindow);
