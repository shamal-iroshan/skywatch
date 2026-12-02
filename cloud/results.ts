// Errors raised inside the cloud client and the replies they turn into.

import { GrpcWebError } from "../core/grpcWeb";

export interface CloudResult {
  status: number;
  body: unknown;
}

/** The session is gone or expired: the UI should ask to reconnect, not blame
 *  the internet connection. */
export class SessionExpiredError extends Error {
  constructor() {
    super("Starlink session expired or not connected");
    this.name = "SessionExpiredError";
  }
}

/** The account hasn't reported a router yet. Not a fault: the telemetry feed is
 *  briefly empty and fills in again on its own. */
export class ControllerUnknownError extends Error {
  constructor() {
    super("Starlink has not reported a router on this account yet");
    this.name = "ControllerUnknownError";
  }
}

/** gRPC UNAUTHENTICATED. */
const GRPC_UNAUTHENTICATED = 16;
/** gRPC NOT_FOUND: the gateway has no session to the device. */
export const GRPC_NOT_FOUND = 5;

/** The gateway refused the session token. */
export function isUnauthenticated(error: unknown): boolean {
  return error instanceof GrpcWebError && error.grpcStatus === GRPC_UNAUTHENTICATED;
}

/** Treat a gateway "unauthenticated" as an expired session; rethrow the rest. */
export function rethrowAsSessionExpired(error: unknown): never {
  if (isUnauthenticated(error)) throw new SessionExpiredError();
  throw error;
}

export function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}

export const OK: CloudResult = { status: 200, body: { ok: true } };

export const BAD_REQUEST: CloudResult = { status: 400, body: { error: "bad_request" } };

export const NOT_CONNECTED: CloudResult = {
  status: 428,
  body: {
    error: "not_connected",
    message: "An authorized account is required — sign in to use this feature.",
  },
};

/** Wherever a router has to be named: a "wait and retry", not an outage. */
export const NO_CONTROLLER: CloudResult = {
  status: 503,
  body: {
    error: "router_not_reported",
    message:
      "Starlink hasn't reported your router yet, so there's nothing to send this to. Try again once it checks in.",
  },
};

/** The host didn't install the callback this feature needs. */
export function unavailable(error: string): CloudResult {
  return { status: 503, body: { error } };
}

export function upstreamFailed(error: unknown): CloudResult {
  return { status: 502, body: { error: "upstream_failed", message: (error as Error).message } };
}

export function deviceCallFailed(error: unknown, extra: object = {}): CloudResult {
  return {
    status: 502,
    body: { error: "device_call_failed", message: (error as Error).message, ...extra },
  };
}

export function deviceCallTimeout(what: string): CloudResult {
  return {
    status: 504,
    body: {
      error: "device_call_timeout",
      message: `Starlink did not answer the ${what} in time. Try again.`,
    },
  };
}
