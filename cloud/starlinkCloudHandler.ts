// Client for the user's own starlink.com account. It holds the session cookie,
// keeps the short-lived token fresh, and serves the /cloud/* routes the UI reads
// plus the device writes. Each host injects its own fetch and cookie store (dev
// server: a file and Node fetch; Electron: the OS keychain and net.fetch).
//
// Kept apart from the recorder: account data needs only the internet and a
// cookie, not a working dish poller.
//
//   session.ts        token refresh, authenticated HTTP and gateway calls
//   account.ts        account / service line / controller router lookup
//   deviceWrites.ts   device pause and rename, dish and router settings
//   validation.ts     what a write request may contain
//   results.ts        errors and the replies they map to
//   cookies.ts        cookie jar merging
//   deviceTelemetry.ts per-device stats from the telemetry feed

import type { DishConfigJson } from "../core/dishClient";
import type { RouterClientUpdate } from "../core/routerClientUpdate";
import type { RouterConfigUpdate } from "../core/routerConfigUpdate";
import { createAccountDirectory } from "./account";
import { SSO_COOKIE_RE } from "./cookies";
import { deviceTelemetryFrom } from "./deviceTelemetry";
import { createDeviceWrites, type DeviceWriteHooks } from "./deviceWrites";
import {
  ControllerUnknownError,
  NO_CONTROLLER,
  NOT_CONNECTED,
  OK,
  SessionExpiredError,
  unavailable,
  upstreamFailed,
  type CloudResult,
} from "./results";
import { createSession, type GatewayCall } from "./session";

export { mergeSetCookies } from "./cookies";
export { deviceTelemetryFrom } from "./deviceTelemetry";
export { ControllerUnknownError, SessionExpiredError, type CloudResult } from "./results";

type GatewayRead<T> = (targetId: string, callGateway: GatewayCall) => Promise<T>;

export interface CloudHandlerOptions extends DeviceWriteHooks {
  /** Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Cookie storage. Without readCookie there is no session ("not connected"). */
  readCookie?: () => string | null;
  writeCookie?: (cookie: string) => void;
  clearCookie?: () => void;
  /** Pause before retrying after a session miss. On the extension a just-set
   *  cookie needs a moment before fetches carry it. Tests pass 0. */
  retryDelayMs?: number;
  /** Time limit for each device call through the gateway. */
  deviceCallTimeoutMs?: number;
  /** Wait before retrying a router write the gateway couldn't deliver. */
  deviceRetryDelayMs?: number;
  /** Drop the transport's own cached state, for hosts that keep any. */
  forgetHosts?: () => void;
  /** Reads the router's subnet through the gateway (works for a bypassed router). */
  readRouterSubnet?: GatewayRead<string | null>;
  /** Reads the connected-device roster through the gateway (works away from home). */
  readRouterClients?: GatewayRead<unknown[]>;
  /** Reads the router's Wi-Fi config (SSIDs, mesh nodes, saved device names). */
  readRouterConfig?: GatewayRead<unknown>;
}

const BAD_COOKIE: CloudResult = {
  status: 400,
  body: {
    error: "bad_cookie",
    message: "That doesn't look like a Starlink session — it must include Starlink.Com.Sso.",
  },
};

/** Create a client. State is per instance, so each test gets a clean one. */
export function createCloudHandler(options: CloudHandlerOptions = {}) {
  const readCookie = options.readCookie ?? (() => null);
  const writeCookie = options.writeCookie ?? (() => {});
  const clearCookie = options.clearCookie ?? (() => {});
  const deviceCallTimeoutMs = options.deviceCallTimeoutMs ?? 15_000;

  const session = createSession({
    fetch: options.fetch ?? fetch,
    readCookie,
    writeCookie,
    retryDelayMs: options.retryDelayMs ?? 150,
    onExpired: () => forgetSession(),
  });
  const account = createAccountDirectory(session);

  function forgetSession(): void {
    session.forget();
    account.forget();
  }

  /** Run one bounded call against the account's controller router. */
  function withRouterGateway<T>(run: GatewayRead<T>): Promise<T> {
    const abortSignal = AbortSignal.timeout(deviceCallTimeoutMs);
    return session.withFreshCookie(async (cookie) => {
      const targetId = await account.resolveControllerId(cookie, abortSignal);
      return run(targetId, session.gateway(cookie, abortSignal));
    }, abortSignal);
  }

  const writes = createDeviceWrites({
    session,
    account,
    readCookie,
    deviceCallTimeoutMs,
    // Spaces the one retry past the ~6 s outage measured on hardware.
    deviceRetryDelayMs: options.deviceRetryDelayMs ?? 5_000,
    forgetEverything: () => {
      forgetSession();
      options.forgetHosts?.();
    },
    withRouterGateway,
    prepareDeviceUpdate: options.prepareDeviceUpdate,
    prepareDishConfigUpdate: options.prepareDishConfigUpdate,
    prepareRouterConfigUpdate: options.prepareRouterConfigUpdate,
  });

  /** A read through the router gateway, or 503 when the host can't do it. */
  function gatewayRoute<T>(
    read: GatewayRead<T> | undefined,
    unavailableError: string,
    wrap: (value: T) => unknown,
  ): () => Promise<CloudResult> {
    return async () => {
      if (!read) return unavailable(unavailableError);
      return { status: 200, body: wrap(await withRouterGateway(read)) };
    };
  }

  const routes: Record<string, () => Promise<CloudResult>> = {
    "/cloud/account": async () => {
      const body = await session.withFreshCookie(async (cookie) => {
        const { acc, sl } = await account.resolveIds(cookie);
        const [identity, serviceLine, telemetry] = await Promise.all([
          session.identityOrNull(cookie),
          session.apiGet(`/webagg/v2/accounts/service-line/${sl}`, cookie),
          account.fetchTelemetry(cookie, acc).catch(() => null),
        ]);
        if (telemetry) account.rememberController(telemetry);
        return { identity, serviceLine, deviceTelemetry: deviceTelemetryFrom(telemetry) };
      });
      return { status: 200, body };
    },
    "/cloud/usage": async () => {
      const body = await session.withFreshCookie(async (cookie) => {
        const { acc, sl } = await account.resolveIds(cookie);
        return session.apiGet(
          `/telemetryagg/v1/data-usage/account/${acc}/service-line/${sl}/annotated`,
          cookie,
        );
      });
      return { status: 200, body };
    },
    "/cloud/telemetry": async () => {
      const body = await session.withFreshCookie(async (cookie) => {
        const { acc } = await account.resolveIds(cookie);
        return account.fetchTelemetry(cookie, acc);
      });
      return { status: 200, body };
    },
    "/cloud/router-subnet": gatewayRoute(
      options.readRouterSubnet,
      "router_subnet_unavailable",
      (subnet) => ({ subnet }),
    ),
    // The same roster the LAN serves, read via the account: works away from
    // home and for a router the LAN can't see.
    "/cloud/router-clients": gatewayRoute(
      options.readRouterClients,
      "router_clients_unavailable",
      (clients) => ({ clients }),
    ),
    "/cloud/router-config": gatewayRoute(
      options.readRouterConfig,
      "router_config_unavailable",
      (wifiConfig) => ({ wifiConfig }),
    ),
  };

  /** Serve a /cloud/* read. `route` is the path without the query. */
  async function handle(route: string): Promise<CloudResult> {
    if (!readCookie()) return NOT_CONNECTED;
    const run = routes[route];
    if (!run) return { status: 404, body: { error: "unknown_cloud_route", route } };
    try {
      return await run();
    } catch (error) {
      // A dead session is a reconnect prompt (428), not a network fault (502).
      if (error instanceof SessionExpiredError) return NOT_CONNECTED;
      if (error instanceof ControllerUnknownError) return NO_CONTROLLER;
      return upstreamFailed(error);
    }
  }

  /** Save a session and check it works, so a bad one is reported right away. */
  async function connect(cookie: string): Promise<CloudResult> {
    const trimmed = (cookie ?? "").trim();
    if (!SSO_COOKIE_RE.test(trimmed)) return BAD_COOKIE;
    try {
      writeCookie(trimmed);
    } catch (error) {
      return {
        status: 500,
        body: { error: "cookie_store_failed", message: (error as Error).message },
      };
    }
    forgetSession();
    try {
      await session.withFreshCookie((freshCookie) => account.resolveIds(freshCookie));
      return OK;
    } catch (error) {
      if (error instanceof SessionExpiredError) {
        return {
          status: 428,
          body: {
            error: "not_connected",
            message: "That session didn't authenticate — sign in at starlink.com again.",
          },
        };
      }
      return upstreamFailed(error);
    }
  }

  function disconnect(): CloudResult {
    clearCookie();
    forgetSession();
    return OK;
  }

  return {
    handle,
    connect,
    disconnect,
    updateClient: (update: RouterClientUpdate) => writes.updateClient(update),
    updateDishConfig: (changes: DishConfigJson) => writes.updateDishConfig(changes),
    updateRouterConfig: (update: RouterConfigUpdate) => writes.updateRouterConfig(update),
  };
}
