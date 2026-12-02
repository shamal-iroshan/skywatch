// Client for the Starlink dish's local gRPC API (SpaceX.API.Device.Device/Handle),
// spoken as grpc-web through the dev-server proxy at /dishy.
//
// Requests are trivial — a single empty sub-message selected by oneof field
// number — so they are hand-encoded. Responses are decoded dynamically with
// the descriptor set dumped from the dish's own gRPC reflection service
// (public/dish.protoset), so field numbers and types are never guessed.

import {
  createFileRegistry,
  fromBinary,
  fromJson,
  toBinary,
  toJson,
  type DescMessage,
  type JsonValue,
  type Registry,
} from "@bufbuild/protobuf";
import { FileDescriptorSetSchema } from "@bufbuild/protobuf/wkt";
import type {
  DishConfigJson,
  DishDeviceInfoJson,
  DishDiagnosticsJson,
  DishHistoryJson,
  DishLocationJson,
  DishObstructionMapJson,
  DishStatusJson,
  RadioStatsJson,
  WifiClientJson,
  WifiNetworkConfigJson,
  WifiStatusJson,
} from "./deviceJson";
import { encodeOneofRequest } from "./deviceRequest";
import { grpcWebUnaryCall } from "./grpcWeb";

// Same Device service on both boxes; the schema protoset is identical. These are
// the same-origin proxy paths (the Vite dev server and Electron's app:// handler
// forward them to the LAN), so the window never dials the devices directly.
const DISH_HANDLE_URL = "/dishy/SpaceX.API.Device.Device/Handle";
const ROUTER_HANDLE_URL = "/router/SpaceX.API.Device.Device/Handle";

/** The router's LAN address — the only one it answers on, which is what makes it
 *  collidable with another router's default. lib/routerDiagnosis turns a failure
 *  to reach it into the one wording every surface reports. */
export const ROUTER_LAN_ADDRESS = "192.168.1.1";
export const ROUTER_LAN_HANDLE_URL = `http://${ROUTER_LAN_ADDRESS}:9001/SpaceX.API.Device.Device/Handle`;

/** The dish's LAN address. A relative handle URL resolves against a browser's
 *  own origin through its dev/Electron proxy; code that runs outside a browser
 *  (the dev server's own process, preparing a cloud write) has no such origin
 *  and needs this absolute one instead. */
export const DISH_LAN_ADDRESS = "192.168.100.1";
export const DISH_LAN_HANDLE_URL = `http://${DISH_LAN_ADDRESS}:9201/SpaceX.API.Device.Device/Handle`;

// Oneof field numbers inside SpaceX.API.Device.Request (from the dish schema).
const REQUEST_FIELD = {
  reboot: 1001,
  factoryReset: 1011,
  getStatus: 1004,
  getHistory: 1007,
  getDeviceInfo: 1008,
  getLocation: 1017,
  dishStow: 2002,
  dishGetObstructionMap: 2008,
  wifiGetClients: 3002,
  getRadioStats: 1036,
  getDiagnostics: 6000,
  dishGetConfig: 2011,
  wifiGetConfig: 3009,
  dishClearObstructionMap: 2017,
  dishFactoryReset: 2021,
} as const;

export * from "./deviceJson";

interface DishResponseJson {
  dishGetStatus?: DishStatusJson;
  dishGetHistory?: DishHistoryJson;
  wifiGetHistory?: { eventLog?: { events?: unknown[] } };
  getDeviceInfo?: { deviceInfo?: DishDeviceInfoJson };
  getLocation?: DishLocationJson;
  dishGetObstructionMap?: DishObstructionMapJson;
  wifiGetClients?: { clients?: WifiClientJson[] };
  getRadioStats?: RadioStatsJson;
  dishGetConfig?: { dishConfig?: DishConfigJson & Record<string, unknown> };
  dishGetDiagnostics?: DishDiagnosticsJson;
  wifiGetConfig?: { wifiConfig?: WifiNetworkConfigJson };
  wifiGetStatus?: WifiStatusJson;
}

// ---------- client ----------

export class DishClient {
  private constructor(
    private readonly handleUrl: string,
    private readonly requestSchema: DescMessage,
    private readonly responseSchema: DescMessage,
    private readonly registry: Registry,
  ) {}

  /**
   * Load the descriptor set dumped from the dish's reflection service. Code
   * outside a browser (no proxy origin) passes an absolute `handleUrl`.
   */
  static async load(
    target: "dish" | "router" = "dish",
    options: { handleUrl?: string; protosetUrl?: string; protosetBytes?: Uint8Array } = {},
  ): Promise<DishClient> {
    const protosetBytes = options.protosetBytes
      ? options.protosetBytes
      : new Uint8Array(await (await fetch(options.protosetUrl ?? "/dish.protoset")).arrayBuffer());
    const fileDescriptorSet = fromBinary(FileDescriptorSetSchema, protosetBytes);
    const registry = createFileRegistry(fileDescriptorSet);
    const requestSchema = registry.getMessage("SpaceX.API.Device.Request");
    const responseSchema = registry.getMessage("SpaceX.API.Device.Response");
    if (!requestSchema || !responseSchema)
      throw new Error("Device Request/Response missing from dish.protoset");
    const handleUrl =
      options.handleUrl ?? (target === "dish" ? DISH_HANDLE_URL : ROUTER_HANDLE_URL);
    return new DishClient(handleUrl, requestSchema, responseSchema, registry);
  }

  private async call(
    fieldNumber: number,
    abortSignal?: AbortSignal,
    subMessageBytes: number[] = [],
  ): Promise<DishResponseJson> {
    const responseBytes = await grpcWebUnaryCall(
      this.handleUrl,
      encodeOneofRequest(fieldNumber, subMessageBytes),
      abortSignal,
    );
    const responseMessage = fromBinary(this.responseSchema, responseBytes);
    return toJson(this.responseSchema, responseMessage, {
      registry: this.registry,
    }) as DishResponseJson;
  }

  async getStatus(abortSignal?: AbortSignal): Promise<DishStatusJson> {
    return (await this.call(REQUEST_FIELD.getStatus, abortSignal)).dishGetStatus ?? {};
  }

  /** The ROUTER's own status — same request field, different device, different
   *  response branch. Carries the router's alert set (PoE faults, mesh health). */
  async getRouterStatus(abortSignal?: AbortSignal): Promise<WifiStatusJson> {
    return (await this.call(REQUEST_FIELD.getStatus, abortSignal)).wifiGetStatus ?? {};
  }

  async getHistory(abortSignal?: AbortSignal): Promise<DishHistoryJson> {
    return (await this.call(REQUEST_FIELD.getHistory, abortSignal)).dishGetHistory ?? {};
  }

  /** The router's event log: the same get_history request, answered by the
   *  router as wifi_get_history. Meaningful on the ROUTER target. */
  async getWifiHistory(abortSignal?: AbortSignal): Promise<{ eventLog?: { events?: unknown[] } }> {
    return (await this.call(REQUEST_FIELD.getHistory, abortSignal)).wifiGetHistory ?? {};
  }

  async getDeviceInfo(abortSignal?: AbortSignal): Promise<DishDeviceInfoJson> {
    return (
      (await this.call(REQUEST_FIELD.getDeviceInfo, abortSignal)).getDeviceInfo?.deviceInfo ?? {}
    );
  }

  async getObstructionMap(abortSignal?: AbortSignal): Promise<DishObstructionMapJson> {
    return (
      (await this.call(REQUEST_FIELD.dishGetObstructionMap, abortSignal)).dishGetObstructionMap ??
      {}
    );
  }

  /**
   * Dish GPS position. Throws GrpcWebError status 7 on consumer plans —
   * "Disabled due to policy" since the May 2026 firmware; the app's old
   * "Allow access on local network" toggle no longer exists.
   */
  async getLocation(abortSignal?: AbortSignal): Promise<DishLocationJson> {
    return (await this.call(REQUEST_FIELD.getLocation, abortSignal)).getLocation ?? {};
  }

  /** Connected clients — meaningful on the ROUTER target. */
  async getWifiClients(abortSignal?: AbortSignal): Promise<WifiClientJson[]> {
    return (
      (await this.call(REQUEST_FIELD.wifiGetClients, abortSignal)).wifiGetClients?.clients ?? []
    );
  }

  /** Per-radio Wi-Fi stats — meaningful on the ROUTER target. The only real
   *  temperatures anything on this network reports; the dish answers Unimplemented. */
  async getRadioStats(abortSignal?: AbortSignal): Promise<RadioStatsJson> {
    return (await this.call(REQUEST_FIELD.getRadioStats, abortSignal)).getRadioStats ?? {};
  }

  /** Reboot this device (dish or router). Drops connectivity for a few minutes. */
  async reboot(abortSignal?: AbortSignal): Promise<void> {
    await this.call(REQUEST_FIELD.reboot, abortSignal);
  }

  /** Wipe the device back to its shipped state. On a router that includes the
   *  WiFi name and passphrase, and bypass mode with them: it is the only exit
   *  the official app leaves once bypass is on. FactoryResetRequest is empty. */
  async factoryReset(abortSignal?: AbortSignal): Promise<void> {
    await this.call(REQUEST_FIELD.factoryReset, abortSignal);
  }

  /** Wipe the dish back to its shipped state. The dish answers the generic
   *  factory_reset above with Unimplemented; this is its own request. */
  async dishFactoryReset(abortSignal?: AbortSignal): Promise<void> {
    // DishFactoryResetRequest { bool app_reset = 1 } — field 1, varint wire type
    await this.call(REQUEST_FIELD.dishFactoryReset, abortSignal, [0x08, 0x01]);
  }

  /** Stow (fold flat) or unstow the dish. Motorized (mast) models only. */
  async stow(unstow: boolean, abortSignal?: AbortSignal): Promise<void> {
    // DishStowRequest { bool unstow = 1 } — field 1, varint wire type
    await this.call(REQUEST_FIELD.dishStow, abortSignal, unstow ? [0x08, 0x01] : []);
  }

  // ---------- schema-encoded requests (config writes and richer payloads) ----------

  /** Encode a full Request from proto3 JSON via the bundled schema. */
  /** Encode a Device.Request for an authenticated host to send through the cloud
   *  gateway. This does not perform a local router write. */
  encodeRequest(requestJson: object): Uint8Array {
    return toBinary(
      this.requestSchema,
      fromJson(this.requestSchema, requestJson as JsonValue, { registry: this.registry }),
    );
  }

  /** Decode a Device.Response the host fetched through the cloud gateway. Pairs
   *  with `encodeRequest` for the reads that have no LAN path. */
  decodeResponse(responseBytes: Uint8Array): DishResponseJson {
    return toJson(this.responseSchema, fromBinary(this.responseSchema, responseBytes), {
      registry: this.registry,
    }) as DishResponseJson;
  }

  /** Current dish configuration (sleep schedule, snow melt, update window …). */
  async getConfig(abortSignal?: AbortSignal): Promise<DishConfigJson & Record<string, unknown>> {
    return (
      (await this.call(REQUEST_FIELD.dishGetConfig, abortSignal)).dishGetConfig?.dishConfig ?? {}
    );
  }

  /** Dish self-diagnostics: disablement code, hardware self-test, alerts. */
  async getDiagnostics(abortSignal?: AbortSignal): Promise<DishDiagnosticsJson> {
    return (await this.call(REQUEST_FIELD.getDiagnostics, abortSignal)).dishGetDiagnostics ?? {};
  }

  /** Wipe the learned sky map and restart the obstruction survey. */
  async clearObstructionMap(abortSignal?: AbortSignal): Promise<void> {
    await this.call(REQUEST_FIELD.dishClearObstructionMap, abortSignal);
  }

  /** Router WiFi configuration (SSID, channels, mesh) — ROUTER target. */
  async getWifiConfig(abortSignal?: AbortSignal): Promise<WifiNetworkConfigJson> {
    return (
      (await this.call(REQUEST_FIELD.wifiGetConfig, abortSignal)).wifiGetConfig?.wifiConfig ?? {}
    );
  }
}
