// The one way the recorder talks to the dish and router: a gRPC-web unary call
// with a deadline, decoded to JSON. Keeping the deadline here means no call can
// be written without one.

import { networkInterfaces } from "node:os";
import { createFileRegistry, fromBinary, toJson, type DescMessage } from "@bufbuild/protobuf";
import { FileDescriptorSetSchema } from "@bufbuild/protobuf/wkt";
import { readFileSync } from "node:fs";
import { grpcWebUnaryCall } from "../../core/grpcWeb.ts";
import { identityFromEnv } from "../../core/hostNetworkIdentity.ts";
import { createRouterOrigins } from "../../core/routerEndpoint.ts";
import { readDevRouterAddress } from "../devRouterAddress.mts";
import {
  EMBEDDED,
  PROTOSET_PATH,
  REQUEST_TIMEOUT_MS,
  ROUTER_PATH,
  ROUTER_URL_OVERRIDE,
} from "../config.mts";
import { recordSelfTraffic } from "../recording/selfTraffic.mts";

export type DeviceJson = Record<string, unknown>;

const registry = createFileRegistry(
  fromBinary(FileDescriptorSetSchema, readFileSync(PROTOSET_PATH)),
);

/** Fail at startup, not on the first poll, if the protoset lacks a message. */
function requireMessage(typeName: string): DescMessage {
  const schema = registry.getMessage(typeName);
  if (!schema) throw new Error(`${typeName} missing from protoset`);
  return schema;
}

const responseSchema = requireMessage("SpaceX.API.Device.Response");

function encodeVarint(value: number): number[] {
  const bytes: number[] = [];
  while (value > 0x7f) {
    bytes.push((value & 0x7f) | 0x80);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
  return bytes;
}

/** A Request with one empty oneof sub-message selected by field number. */
function requestBytes(fieldNumber: number): Uint8Array {
  return new Uint8Array([...encodeVarint((fieldNumber << 3) | 2), 0]);
}

/** Call one device URL. Its traffic is counted as the recorder's own. */
export async function deviceCall(
  url: string,
  fieldNumber: number,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<DeviceJson> {
  const bytes = await grpcWebUnaryCall(
    url,
    requestBytes(fieldNumber),
    AbortSignal.timeout(timeoutMs),
    {
      onBytes: ({ requestBytes: sent, responseBytes: received }) =>
        recordSelfTraffic({ receivedBytes: received, sentBytes: sent }),
    },
  );
  return toJson(responseSchema, fromBinary(responseSchema, bytes), { registry }) as DeviceJson;
}

// ---- Router address ----

/**
 * Where the user says the router is, when 192.168.1.1 is wrong. Read on every
 * call because the recorder runs for weeks. The Electron app installs a reader
 * for its setting; standalone, the dev server's address file is used.
 */
let readConfiguredRouterAddress: () => string | null = EMBEDDED ? () => null : readDevRouterAddress;

export function setRouterAddressReader(reader: () => string | null): void {
  readConfiguredRouterAddress = reader;
}

const routerOrigins = createRouterOrigins(
  () => [
    ...(identityFromEnv()?.ipAddresses ?? []),
    ...Object.values(networkInterfaces())
      .flat()
      .filter((entry) => entry && entry.family === "IPv6" && !entry.internal)
      .map((entry) => entry!.address),
  ],
  () => readConfiguredRouterAddress(),
);

/**
 * Call the router, trying each address it might be at. `timeoutMs` covers all
 * attempts together: outages are timed from how long calls take to fail, so a
 * fallback must not double that time. An address owned by another router
 * refuses instantly, leaving the budget for the next one.
 */
export async function routerCall(
  fieldNumber: number,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<DeviceJson> {
  if (ROUTER_URL_OVERRIDE) return deviceCall(ROUTER_URL_OVERRIDE, fieldNumber, timeoutMs);
  const deadline = Date.now() + timeoutMs;
  return routerOrigins.run((origin) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("router call budget spent");
    return deviceCall(origin + ROUTER_PATH, fieldNumber, remaining);
  });
}
