// Changes sent to the dish and router through the account's gateway: pausing
// and renaming devices, dish settings, and router settings. Each one is checked
// first (validation.ts) and encoded by a trusted host callback; the window
// never supplies protobuf.

import type { DishConfigJson } from "../core/dishClient";
import { GrpcWebError } from "../core/grpcWeb";
import type { RouterClientUpdate } from "../core/routerClientUpdate";
import type { RouterConfigUpdate } from "../core/routerConfigUpdate";
import type { AccountDirectory } from "./account";
import {
  BAD_REQUEST,
  ControllerUnknownError,
  deviceCallFailed,
  deviceCallTimeout,
  GRPC_NOT_FOUND,
  isTimeout,
  isUnauthenticated,
  NO_CONTROLLER,
  NOT_CONNECTED,
  OK,
  rethrowAsSessionExpired,
  SessionExpiredError,
  unavailable,
  type CloudResult,
} from "./results";
import type { GatewayCall, Session } from "./session";
import { validClientUpdate, validDishConfig, validRouterConfig } from "./validation";

export interface DeviceWriteHooks {
  /** Encodes one client update, reading what it must preserve via `callGateway`. */
  prepareDeviceUpdate?: (
    update: RouterClientUpdate,
    targetId: string,
    callGateway: GatewayCall,
  ) => Promise<Uint8Array>;
  /** Encodes one dish config change for the local dish. */
  prepareDishConfigUpdate?: (changes: DishConfigJson) => Promise<Uint8Array>;
  /** Encodes one router config change (a subnet change reads the current
   *  network block via `callGateway`). */
  prepareRouterConfigUpdate?: (
    update: RouterConfigUpdate,
    targetId: string,
    callGateway: GatewayCall,
  ) => Promise<Uint8Array>;
}

interface DeviceWriteContext extends DeviceWriteHooks {
  session: Session;
  account: AccountDirectory;
  readCookie: () => string | null;
  deviceCallTimeoutMs: number;
  deviceRetryDelayMs: number;
  /** Drop every cached answer (session, account, transport). */
  forgetEverything: () => void;
  /** Run `run` against the controller with a bounded, authenticated gateway. */
  withRouterGateway: <T>(
    run: (targetId: string, callGateway: GatewayCall) => Promise<T>,
  ) => Promise<T>;
}

/** The write itself failed, as opposed to something before it. Carried on the
 *  error so a session retry doesn't inherit a flag from the first attempt. */
class DispatchFailure extends Error {
  constructor(readonly reason: unknown) {
    super("router config write failed");
    this.name = "DispatchFailure";
  }
}

/** Whether a write can safely be repeated. A subnet change carries the network
 *  block read before the first try, so resending it could write stale data. */
function retriesWhenMissing(update: RouterConfigUpdate): boolean {
  return update.kind === "bypass" || update.kind === "customDns" || update.kind === "factoryReset";
}

/** These reconfigure the network that carries their own reply, so a reply lost
 *  after sending means the change took effect. */
function seversItsOwnReply(update: RouterConfigUpdate): boolean {
  return update.kind === "subnet" || update.kind === "bypass" || update.kind === "factoryReset";
}

export function createDeviceWrites(context: DeviceWriteContext) {
  const { session, account, readCookie, deviceCallTimeoutMs, deviceRetryDelayMs } = context;
  let clientQueueTail: Promise<void> = Promise.resolve();

  // ---- Device pause / rename ----

  async function applyClientUpdate(update: RouterClientUpdate): Promise<CloudResult> {
    if (!readCookie()) return NOT_CONNECTED;
    const prepare = context.prepareDeviceUpdate;
    if (!prepare) return unavailable("device_update_unavailable");
    try {
      // Reading the client list and writing it back happen in one step, so a
      // later update can't be built from data older than an earlier write.
      await context.withRouterGateway(async (targetId, callGateway) => {
        const requestBytes = await prepare(update, targetId, callGateway);
        await callGateway(requestBytes).catch(rethrowAsSessionExpired);
      });
      return OK;
    } catch (error) {
      if (error instanceof SessionExpiredError) return NOT_CONNECTED;
      if (error instanceof ControllerUnknownError) return NO_CONTROLLER;
      if (isTimeout(error)) return deviceCallTimeout("device update");
      return deviceCallFailed(error);
    }
  }

  /** Every update rewrites the router's whole client list, so they run one at a
   *  time through a single queue. */
  function updateClient(update: RouterClientUpdate): Promise<CloudResult> {
    if (!validClientUpdate(update)) return Promise.resolve(BAD_REQUEST);
    const mutation = clientQueueTail.then(() => applyClientUpdate(update));
    // A failed update must not block the ones after it.
    clientQueueTail = mutation.then(
      () => undefined,
      () => undefined,
    );
    return mutation;
  }

  // ---- Dish config ----

  async function applyDishConfigUpdate(changes: DishConfigJson): Promise<CloudResult> {
    if (!readCookie()) return NOT_CONNECTED;
    const prepare = context.prepareDishConfigUpdate;
    if (!prepare) return unavailable("dish_config_update_unavailable");
    try {
      const requestBytes = await prepare(changes);
      const abortSignal = AbortSignal.timeout(deviceCallTimeoutMs);
      await session.withFreshCookie(async (cookie) => {
        await session.gateway(cookie, abortSignal)(requestBytes).catch(rethrowAsSessionExpired);
      }, abortSignal);
      return OK;
    } catch (error) {
      if (error instanceof SessionExpiredError) return NOT_CONNECTED;
      if (isTimeout(error)) return deviceCallTimeout("config change");
      return deviceCallFailed(error);
    }
  }

  function updateDishConfig(changes: DishConfigJson): Promise<CloudResult> {
    if (!validDishConfig(changes)) return Promise.resolve(BAD_REQUEST);
    return applyDishConfigUpdate(changes);
  }

  // ---- Router config ----

  async function sendRouterConfigUpdate(update: RouterConfigUpdate): Promise<CloudResult> {
    if (!readCookie()) return NOT_CONNECTED;
    const prepare = context.prepareRouterConfigUpdate;
    if (!prepare) return unavailable("router_config_update_unavailable");
    try {
      // Preparing gets its own time budget, so it can't eat the write's.
      const prepareSignal = AbortSignal.timeout(deviceCallTimeoutMs);
      await session.withFreshCookie(async (cookie) => {
        const targetId = await account.resolveControllerId(cookie, prepareSignal, false);
        const requestBytes = await prepare(
          update,
          targetId,
          session.gateway(cookie, prepareSignal),
        );
        const send = session.gateway(cookie, AbortSignal.timeout(deviceCallTimeoutMs));
        try {
          await send(requestBytes);
        } catch (failure) {
          if (isUnauthenticated(failure)) throw new SessionExpiredError();
          throw new DispatchFailure(failure);
        }
      }, prepareSignal);
      return OK;
    } catch (thrown) {
      const dispatched = thrown instanceof DispatchFailure;
      const error = dispatched ? thrown.reason : thrown;
      if (error instanceof SessionExpiredError) return NOT_CONNECTED;
      if (error instanceof ControllerUnknownError) return NO_CONTROLLER;
      // The reply was lost (timeout or dropped socket, depending on the host)
      // after sending a change that cuts its own network: that's success. Only a
      // gRPC error is the far end actually refusing.
      if (seversItsOwnReply(update) && dispatched && !(error instanceof GrpcWebError)) {
        return { status: 200, body: { ok: true, applied: true } };
      }
      if (isTimeout(error)) {
        if (dispatched) return deviceCallTimeout("router change");
        return {
          status: 504,
          body: {
            error: "prepare_call_timeout",
            message:
              "Starlink didn't answer in time while preparing the change, so nothing was sent. Try again.",
          },
        };
      }
      // NOT_FOUND: the gateway has no session to the router. Nothing was
      // applied; only trying again later can work.
      const unreachable = error instanceof GrpcWebError && error.grpcStatus === GRPC_NOT_FOUND;
      return deviceCallFailed(error, unreachable ? { deviceUnreachable: true } : {});
    }
  }

  /**
   * Send a router change, and if the gateway can't reach the router, try once
   * more from scratch. Resending the same bytes can't help (the target id is
   * inside them, and an id learned during a bypass switch can name a mesh node),
   * so everything cached is dropped and the request is rebuilt.
   */
  async function applyRouterConfigUpdate(update: RouterConfigUpdate): Promise<CloudResult> {
    const first = await sendRouterConfigUpdate(update);
    const body = first.body as { deviceUnreachable?: boolean } | undefined;
    if (!body?.deviceUnreachable || !retriesWhenMissing(update)) return first;
    context.forgetEverything();
    await new Promise((resolve) => setTimeout(resolve, deviceRetryDelayMs));
    return sendRouterConfigUpdate(update);
  }

  function updateRouterConfig(update: RouterConfigUpdate): Promise<CloudResult> {
    if (!validRouterConfig(update)) return Promise.resolve(BAD_REQUEST);
    return applyRouterConfigUpdate(update);
  }

  return { updateClient, updateDishConfig, updateRouterConfig };
}
