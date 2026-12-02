// Binds the host-agnostic cloud client to Electron and serves /cloud/* over the
// app:// protocol. The session cookie is held in the per-user data directory,
// encrypted with the OS keychain (safeStorage) rather than dev's plaintext file.
// The request logic — token refresh, the starlink.com calls — is the shared
// createCloudHandler; Node's global fetch honours the manually set Cookie header,
// exactly as the dev proxy relies on.

import { app, safeStorage, type BrowserWindow } from "electron";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCloudHandler } from "../cloud/starlinkCloudHandler";
import { DishClient, DISH_LAN_HANDLE_URL, ROUTER_LAN_HANDLE_URL } from "../core/dishClient";
import type { DishConfigJson } from "../core/dishClient";
import { prepareDishConfigUpdate } from "../core/dishConfigUpdate";
import {
  buildRouterConfigRequest,
  readRouterConfigContext,
  readCurrentSubnet,
  readRouterWifiConfig,
  type RouterConfigUpdate,
} from "../core/routerConfigUpdate";
import { prepareRouterClientUpdate, readRouterClients } from "../core/routerClientUpdate";
import type { RouterClientUpdate } from "../core/routerClientUpdate";
import { timedFetch } from "./cloudTiming";
import { hostIdentity } from "./selfDevice";
import { clearLoginCookies, signInWithStarlink, type SignInResult } from "./starlinkSignIn";

let handler: ReturnType<typeof createCloudHandler> | null = null;
let cookieFile = "";
/** Set when the session file is shared with another process, which writes it as
 *  plain text. safeStorage is keyed to this app, so an encrypted one is private
 *  to it and nothing else on the machine could read the session out of it. */
let sharedCookieFile = false;

/** null, never "", so every reader agrees on what "no session" looks like. */
function readCookie(): string | null {
  try {
    if (!existsSync(cookieFile)) return null;
    const stored = readFileSync(cookieFile);
    const cookie =
      !sharedCookieFile && safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(stored)
        : stored.toString("utf8");
    return cookie.trim() || null;
  } catch {
    return null;
  }
}

function writeCookie(cookie: string): void {
  const data =
    !sharedCookieFile && safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(cookie)
      : Buffer.from(cookie, "utf8");
  writeFileSync(cookieFile, data);
}

function clearCookie(): void {
  try {
    rmSync(cookieFile);
  } catch {
    // already gone
  }
}

/** Create the cloud client once, after the app is ready (the data path needs it). */
export function startCloud(rendererRoot: string, sessionFile?: string): void {
  cookieFile = sessionFile ?? join(app.getPath("userData"), "starlink-session.bin");
  sharedCookieFile = sessionFile !== undefined;
  const protosetPath = app.isPackaged
    ? join(rendererRoot, "dish.protoset")
    : join(app.getAppPath(), "public/dish.protoset");
  let routerPromise: Promise<DishClient> | null = null;
  let dishPromise: Promise<DishClient> | null = null;
  // Every router callback needs the same client, and the gateway ones need it
  // only as a codec — loading it dials nothing.
  const loadRouter = () =>
    (routerPromise ??= DishClient.load("router", {
      handleUrl: ROUTER_LAN_HANDLE_URL,
      protosetBytes: new Uint8Array(readFileSync(protosetPath)),
    }));
  handler = createCloudHandler({
    fetch: timedFetch,
    readCookie,
    writeCookie,
    clearCookie,
    prepareDeviceUpdate: async (update, targetId, callGateway) =>
      prepareRouterClientUpdate(await loadRouter(), update, targetId, callGateway, hostIdentity()),
    prepareDishConfigUpdate: async (changes) => {
      dishPromise ??= DishClient.load("dish", {
        handleUrl: DISH_LAN_HANDLE_URL,
        protosetBytes: new Uint8Array(readFileSync(protosetPath)),
      });
      return prepareDishConfigUpdate(await dishPromise, changes);
    },
    // Encoding only — the client is never dialled here, so this works on a kit
    // whose router answers nothing on the LAN. A subnet change reads the current
    // networks through the caller's gateway, which has the same reach.
    prepareRouterConfigUpdate: async (update, targetId, callGateway) => {
      const client = await loadRouter();
      const context = await readRouterConfigContext(update, client, targetId, callGateway);
      return client.encodeRequest(buildRouterConfigRequest(targetId, update, context));
    },
    readRouterSubnet: async (targetId, callGateway) =>
      readCurrentSubnet(await loadRouter(), targetId, callGateway),
    readRouterClients: async (targetId, callGateway) =>
      readRouterClients(await loadRouter(), targetId, callGateway),
    readRouterConfig: async (targetId, callGateway) =>
      readRouterWifiConfig(await loadRouter(), targetId, callGateway),
  });
}

/** Whether an account session exists for a pause to go out on. */
export function accountSignedIn(): boolean {
  return handler !== null && readCookie() !== null;
}

/**
 * Pause or unpause a device from main, with no window involved. The recorder
 * calls this when a device spends its data allowance. It uses the same queued,
 * validated path as the window's own pause, so the two can't build a write from
 * stale snapshots of each other.
 */
export async function pauseDevice(clientId: number, paused: boolean): Promise<void> {
  if (!handler) throw new Error("Cloud not started");
  const { status, body } = await handler.updateClient({ kind: "pause", clientId, paused });
  if (status === 200) return;
  const message = (body as { message?: string })?.message ?? `HTTP ${status}`;
  throw new Error(status === 428 ? "No Starlink account connected" : message);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Serve one /cloud request: session connect/disconnect, or a data route. */
export async function handleCloudRequest(request: Request): Promise<Response> {
  if (!handler) return json(503, { error: "cloud not started" });
  const route = new URL(request.url).pathname;

  if (route === "/cloud/session") {
    if (request.method === "DELETE") {
      const { status, body } = handler.disconnect();
      await clearLoginCookies();
      return json(status, body);
    }
    if (request.method === "POST") {
      const { cookie } = (await request.json().catch(() => ({}))) as { cookie?: string };
      const { status, body } = await handler.connect(cookie ?? "");
      return json(status, body);
    }
    return json(405, { error: "method_not_allowed" });
  }

  if (route === "/cloud/device" && request.method === "POST") {
    const update = (await request.json().catch(() => ({}))) as RouterClientUpdate;
    const { status, body } = await handler.updateClient(update);
    return json(status, body);
  }

  if (route === "/cloud/dish-config" && request.method === "POST") {
    const changes = (await request.json().catch(() => ({}))) as DishConfigJson;
    const { status, body } = await handler.updateDishConfig(changes);
    return json(status, body);
  }

  if (route === "/cloud/router-config" && request.method === "POST") {
    const update = (await request.json().catch(() => ({}))) as RouterConfigUpdate;
    const { status, body } = await handler.updateRouterConfig(update);
    return json(status, body);
  }

  const { status, body } = await handler.handle(route);
  return json(status, body);
}

/** Connect the account from a starlink.com login window (see starlinkSignIn.ts). */
export async function signIn(parent?: BrowserWindow): Promise<SignInResult> {
  if (!handler) return { ok: false, message: "errors.cloudNotStarted" };
  return signInWithStarlink(handler.connect, parent);
}
