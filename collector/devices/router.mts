// Requests the recorder sends to the router. The router is a separate box that
// can be down (or bypassed) while the dish is fine, so callers treat its
// failures as "no reading", never as a dish problem.

import type { RadioStatReading } from "../../core/telemetry.ts";
import { FIELD } from "../config.mts";
import { routerCall } from "./rpc.mts";

/** get_history sent to the router returns its own event log (reboots, updates,
 *  band switches) in the same UXEvent shape as the dish's. */
export async function getRouterHistory(): Promise<{ eventLog?: { events?: unknown[] } }> {
  const json = (await routerCall(FIELD.getHistory)) as {
    wifiGetHistory?: { eventLog?: { events?: unknown[] } };
  };
  return json.wifiGetHistory ?? {};
}

export interface RouterStatus {
  alerts?: Record<string, boolean>;
  popPingLatencyMs?: number;
  /** The router's own rolling five-minute drop rate. */
  popPingDropRate5m?: number;
}

/**
 * The router's get_status: its alerts and its ping to the PoP, in one call.
 * Ping figures must come from here, never from get_ping (1009): polling that
 * rebooted the router within ~15 minutes in every trial (2026-07-20).
 */
export async function getRouterStatus(): Promise<RouterStatus> {
  const json = (await routerCall(FIELD.getStatus)) as { wifiGetStatus?: RouterStatus };
  return json.wifiGetStatus ?? {};
}

/** Wi-Fi radio temperatures. This firmware fills `temp2` only, so read that first. */
export async function getRadioReadings(): Promise<RadioStatReading[]> {
  const json = (await routerCall(FIELD.getRadioStats)) as {
    getRadioStats?: {
      radioStats?: Array<{
        band?: string;
        thermalStatus?: { temp?: number; temp2?: number; dutyCycle?: number };
      }>;
    };
  };
  const readings: RadioStatReading[] = [];
  for (const radio of json.getRadioStats?.radioStats ?? []) {
    const tempC = radio.thermalStatus?.temp2 ?? radio.thermalStatus?.temp;
    if (tempC === undefined || !Number.isFinite(tempC)) continue;
    readings.push({
      band: radio.band ?? "unknown",
      tempC,
      dutyCycle: radio.thermalStatus?.dutyCycle ?? 100,
    });
  }
  return readings;
}

/** proto3 JSON writes a NaN double as the string "NaN"; the router sends that
 *  for quiet clients. */
export interface WireStats {
  bytes?: string;
  throughputMbpsLast1mAvg?: number | "NaN";
  throughputMbpsLast15sAvg?: number | "NaN";
}

export interface WireClient {
  /** Masked to the vendor OUI, so several devices can share one. */
  macAddress?: string;
  name?: string;
  givenName?: string;
  role?: string;
  /** The router's per-device id. Reissued when a private MAC rotates. */
  clientId?: number;
  /** Per-client hash that helps recognise a device whose clientId changed. */
  captiveClientId?: string;
  ipAddress?: string;
  /** True while the router blocks this device's internet, whoever set it. */
  blocked?: boolean;
  rxStats?: WireStats;
  txStats?: WireStats;
  rxStatsValid?: boolean;
  txStatsValid?: boolean;
}

/** The router's client roster with each device's byte counters. */
export async function getRouterClients(): Promise<WireClient[]> {
  const json = (await routerCall(FIELD.wifiGetClients)) as {
    wifiGetClients?: { clients?: WireClient[] };
  };
  return json.wifiGetClients?.clients ?? [];
}
