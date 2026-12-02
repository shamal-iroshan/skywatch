// The account session: keeps the short-lived Access.V1 token fresh and makes the
// authenticated HTTP and gRPC-web calls.

import { grpcWebUnaryCall } from "../core/grpcWeb";
import { mergeSetCookies, setCookiesOf } from "./cookies";
import { SessionExpiredError } from "./results";

export const AUTH_URL = "https://api.starlink.com/auth-rp/auth/user";
const API = "https://starlink.com/api";
const DEVICE_HANDLE = `${API}/SpaceX.API.Device.Device/Handle`;
/** Access.V1 is short-lived; refresh it at most this often. */
const REFRESH_TTL_MS = 60_000;

export type GatewayCall = (requestBytes: Uint8Array) => Promise<Uint8Array>;

export interface SessionOptions {
  fetch: typeof fetch;
  readCookie: () => string | null;
  writeCookie: (cookie: string) => void;
  /** Pause before the single retry after a session miss. */
  retryDelayMs: number;
  /** Called when Starlink rejects the session, so cached account data is dropped. */
  onExpired: () => void;
}

const isAuthFailure = (response: Response) => response.status === 401 || response.status === 403;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createSession(options: SessionOptions) {
  const { fetch: doFetch, readCookie, writeCookie, retryDelayMs, onExpired } = options;
  let cachedCookie: string | null = null;
  let cachedAt = 0;
  let refreshInFlight: Promise<string | null> | null = null;

  function forget(): void {
    cachedCookie = null;
    cachedAt = 0;
  }

  /**
   * The stored cookie with a fresh Access.V1 token (the API calls 401 without
   * one). `force` skips the 60 s cache. Callers without an abort signal share
   * one in-flight refresh; a bounded write gets its own, so it can't be stuck
   * behind an unrelated stalled read.
   */
  async function freshCookie(force = false, abortSignal?: AbortSignal): Promise<string | null> {
    const base = readCookie();
    if (!base) return null;
    if (!force && cachedCookie && Date.now() - cachedAt < REFRESH_TTL_MS) return cachedCookie;
    if (!force && refreshInFlight && !abortSignal) return refreshInFlight;

    const refresh = (async () => {
      const authResponse = await doFetch(AUTH_URL, {
        headers: { cookie: base },
        signal: abortSignal,
      });
      // A dead SSO session is refused here: that means "reconnect", not an outage.
      if (isAuthFailure(authResponse)) {
        onExpired();
        throw new SessionExpiredError();
      }
      const merged = mergeSetCookies(base, setCookiesOf(authResponse));
      // Saved so the next launch starts from the newest cookies. If the store
      // can't be written, this run still works from memory.
      if (merged !== base) {
        try {
          writeCookie(merged);
        } catch {
          // Keep going with the in-memory copy.
        }
      }
      cachedCookie = merged;
      cachedAt = Date.now();
      return cachedCookie;
    })();

    if (abortSignal) return refresh;
    refreshInFlight = refresh.finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  /**
   * Run calls with a valid token, recovering from one session miss. A miss
   * happens when the token expires mid-flight, or (on the extension) when a
   * just-installed cookie hasn't reached this fetch yet. Either way: pause, force
   * a refresh, try once more. A truly dead session fails again and surfaces as
   * "not connected".
   */
  async function withFreshCookie<T>(
    run: (cookie: string) => Promise<T>,
    abortSignal?: AbortSignal,
  ): Promise<T> {
    const attempt = async (force: boolean): Promise<T> => {
      const cookie = await freshCookie(force, abortSignal);
      if (!cookie) throw new SessionExpiredError();
      return run(cookie);
    };
    try {
      return await attempt(false);
    } catch (error) {
      if (!(error instanceof SessionExpiredError)) throw error;
      if (retryDelayMs > 0) await pause(retryDelayMs);
      return attempt(true);
    }
  }

  async function readJson(response: Response, what: string): Promise<unknown> {
    if (isAuthFailure(response)) throw new SessionExpiredError();
    if (!response.ok) throw new Error(`${what} → HTTP ${response.status}`);
    return response.json();
  }

  async function apiGet(path: string, cookie: string, abortSignal?: AbortSignal): Promise<unknown> {
    const response = await doFetch(`${API}${path}`, {
      headers: { cookie, accept: "application/json" },
      signal: abortSignal,
    });
    return readJson(response, `GET ${path}`);
  }

  async function apiPost(
    path: string,
    cookie: string,
    body: unknown,
    abortSignal?: AbortSignal,
  ): Promise<unknown> {
    const response = await doFetch(`${API}${path}`, {
      method: "POST",
      headers: { cookie, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: abortSignal,
    });
    return readJson(response, `POST ${path}`);
  }

  /** Name and email live on the auth host, not the /api proxy. */
  async function fetchIdentity(cookie: string): Promise<unknown> {
    const response = await doFetch(AUTH_URL, { headers: { cookie, accept: "application/json" } });
    return readJson(response, "auth/user");
  }

  /**
   * Identity for the account panel, or null. The panel must still show the plan
   * and address without it, but a miss while a new session settles is retried
   * once behind a forced refresh so name and email don't stay blank.
   */
  async function identityOrNull(cookie: string): Promise<unknown | null> {
    try {
      return await fetchIdentity(cookie);
    } catch (error) {
      if (!(error instanceof SessionExpiredError)) return null;
      if (retryDelayMs > 0) await pause(retryDelayMs);
      const refreshed = await freshCookie(true).catch(() => null);
      if (!refreshed) return null;
      return fetchIdentity(refreshed).catch(() => null);
    }
  }

  /** A gRPC-web call to a device through the account's gateway. */
  function gateway(cookie: string, abortSignal: AbortSignal): GatewayCall {
    return (requestBytes) =>
      grpcWebUnaryCall(DEVICE_HANDLE, requestBytes, abortSignal, {
        fetch: doFetch,
        headers: { cookie },
      });
  }

  return { forget, freshCookie, withFreshCookie, apiGet, apiPost, identityOrNull, gateway };
}

export type Session = ReturnType<typeof createSession>;
