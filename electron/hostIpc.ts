// IPC handlers for facts and actions only the main process has: this machine's
// identity, project links, the router address, the update check and the
// Starlink account bridge.

import { BrowserWindow, ipcMain, shell } from "electron";
import { notificationsRequested } from "../core/alertNotification";
import { ROUTER_LAN_ADDRESS } from "../core/dishClient";
import { normalizeIpAddress, type RouterAddress } from "../core/ipAddress";
import { isProjectLinkKey } from "../core/projectLinks";
import type { UpdateState } from "../core/updateCheck";
import { handleCloudRequest, signIn } from "./cloud";
import { t } from "./i18n";
import { UPDATE_STATE_CHANNEL } from "./ipc";
import { notificationState, notify } from "./notifications";
import { devServerUrl } from "./paths";
import { preferences, setPreference } from "./preferences";
import { projectLinkUrl } from "./projectLinkUrl";
import { hostIdentity, rememberSelfDevice } from "./selfDevice";
import { rebuildTrayMenu } from "./tray/tray";
import { setUpdateChecks, skipUpdate, startUpdateChecks, updateState } from "./updateCheck";
import { sendToWindow } from "./window";

/** The router address setting, with the default the window shows as a placeholder. */
function routerAddress(): RouterAddress {
  return { router: preferences().routerAddress, routerDefault: ROUTER_LAN_ADDRESS };
}

export function registerHostIpc(): void {
  // Every device gets the same roster from the router, so "this device" is
  // worked out from this machine's own interfaces plus what the window matched.
  ipcMain.handle("get-self-identity", () => hostIdentity());
  ipcMain.handle("remember-self-device", (_event, clientId: unknown) => {
    if (typeof clientId === "number") rememberSelfDevice(clientId);
  });
  ipcMain.handle("get-recorder-in-process", () => !devServerUrl);

  // Takes a key, never a URL: the window can only open the fixed project links.
  ipcMain.on("open-project-link", (_event, key: unknown) => {
    if (isProjectLinkKey(key)) void shell.openExternal(projectLinkUrl(key));
  });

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
  // An address that doesn't parse is refused (null) rather than stored.
  ipcMain.handle("set-router-address", (_event, address: string | null): RouterAddress | null => {
    const normalized = address === null ? null : normalizeIpAddress(address);
    if (address !== null && normalized === null) return null;
    setPreference("routerAddress", normalized);
    return routerAddress();
  });
}

/**
 * The account sign-in window, and the window's /cloud/* calls carried over IPC
 * (a dev-server window can't fetch app:// routes). Only /cloud/ paths are
 * served through this bridge.
 */
export function registerCloudIpc(): void {
  ipcMain.handle("starlink-signin", (event) =>
    signIn(BrowserWindow.fromWebContents(event.sender) ?? undefined),
  );
  ipcMain.handle(
    "cloud-request",
    async (
      _event,
      { path, method = "GET", body }: { path: string; method?: string; body?: unknown },
    ) => {
      if (!path.startsWith("/cloud/")) return { status: 404, body: { error: "not_found" } };
      // Routed on the path alone; the origin only makes the URL absolute.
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

/** Tell the window and the tray about a new release, and post one notification
 *  per version. */
function handleUpdateState(state: UpdateState): void {
  sendToWindow(UPDATE_STATE_CHANNEL, state);
  rebuildTrayMenu();
  if (!state.available || state.skipped || state.latest === null) return;
  if (preferences().notifiedUpdateVersion === state.latest) return;
  if (!notificationsRequested(notificationState())) return;
  setPreference("notifiedUpdateVersion", state.latest);
  notify(
    t("desktop.updateNotificationTitle", { version: state.latest }),
    t("desktop.updateNotificationBody"),
  );
}

/** Start the GitHub release check (in dev too: lower the version to test it). */
export function startUpdateNotices(): void {
  startUpdateChecks(handleUpdateState);
}
