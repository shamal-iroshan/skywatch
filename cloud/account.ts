// What the account is: its number, its service line, and which router is the
// controller. Cached briefly, since these almost never change.

import { deviceTelemetryFrom } from "./deviceTelemetry";
import { ControllerUnknownError } from "./results";
import type { Session } from "./session";

const IDS_TTL_MS = 5 * 60_000;
const SERVICE_LINES_PATH =
  "/webagg/v2/accounts/service-lines?limit=100&page=0&isConverting=false&serviceAddressId=&onlyActive=false&searchString=&onlyNoUts=false";
const TELEMETRY_PATH = "/device-data/cache/v1/telemetry";

export interface AccountIds {
  /** Account reference id. */
  acc: string;
  /** Service line number. */
  sl: string;
}

interface ServiceLineResult {
  serviceLineNumber?: string;
  accountReferenceId?: string;
}

export function createAccountDirectory(session: Session) {
  let ids: { value: AccountIds; atMs: number } | null = null;
  let controller: { id: string; atMs: number } | null = null;

  function forget(): void {
    ids = null;
    controller = null;
  }

  /** The account and its first service line, which every page hangs off. */
  async function resolveIds(cookie: string, abortSignal?: AbortSignal): Promise<AccountIds> {
    if (ids && Date.now() - ids.atMs < IDS_TTL_MS) return ids.value;
    const list = (await session.apiGet(SERVICE_LINES_PATH, cookie, abortSignal)) as {
      content?: { results?: ServiceLineResult[] };
    };
    const first = list.content?.results?.[0];
    if (!first?.serviceLineNumber || !first?.accountReferenceId) {
      throw new Error("no service line on this account");
    }
    ids = {
      value: { acc: first.accountReferenceId, sl: first.serviceLineNumber },
      atMs: Date.now(),
    };
    return ids.value;
  }

  function fetchTelemetry(cookie: string, acc: string, abortSignal?: AbortSignal) {
    return session.apiPost(TELEMETRY_PATH, cookie, { accountNumber: acc }, abortSignal);
  }

  /**
   * Remember the controller named in a telemetry reply. Mesh nodes report as
   * routers too; the controller is the one 0 hops from itself.
   *
   * `lastResort` (only for a caller about to write) also accepts a lone router.
   * A background read must not: during a bypass switch the controller can drop
   * out of telemetry for a moment, and caching the mesh node then would break
   * every write until the cache expired.
   */
  function rememberController(telemetry: unknown, lastResort = false): boolean {
    const routers = Object.entries(deviceTelemetryFrom(telemetry)).filter(
      ([, device]) => device.kind === "router",
    );
    const found =
      routers.find(([, device]) => device.hops === 0) ??
      (lastResort && routers.length === 1 ? routers[0] : undefined);
    if (!found) return false;
    controller = { id: found[0], atMs: Date.now() };
    return true;
  }

  /**
   * The router to configure, taken from the account rather than the LAN, so a
   * bypassed router (invisible on the LAN) can still be configured. Writes pass
   * `useCache = false`: a cached id learned during a bypass switch can name a
   * mesh node, which refuses every write.
   */
  async function resolveControllerId(
    cookie: string,
    abortSignal?: AbortSignal,
    useCache = true,
  ): Promise<string> {
    if (useCache && controller && Date.now() - controller.atMs < IDS_TTL_MS) return controller.id;
    const { acc } = await resolveIds(cookie, abortSignal);
    const telemetry = await fetchTelemetry(cookie, acc, abortSignal);
    if (!rememberController(telemetry, true)) throw new ControllerUnknownError();
    return controller!.id;
  }

  return { forget, resolveIds, fetchTelemetry, rememberController, resolveControllerId };
}

export type AccountDirectory = ReturnType<typeof createAccountDirectory>;
