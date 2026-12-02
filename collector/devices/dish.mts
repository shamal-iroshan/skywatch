// Requests the recorder sends to the dish.

import type { DishStatusJson } from "../../core/dishClient.ts";
import { routerPresence, type RouterPresence } from "../../core/routerPresence.ts";
import { DISH_URL, FIELD, OBSTRUCTION_TIMEOUT_MS } from "../config.mts";
import { deviceCall } from "./rpc.mts";

// The history ring buffer is passed straight to core/telemetry's decoders.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DishHistory = any;

/** The dish's ~15 minute ring buffer of per-second readings and its event log. */
export async function getDishHistory(): Promise<DishHistory> {
  const json = (await deviceCall(DISH_URL, FIELD.getHistory)) as { dishGetHistory?: unknown };
  return json.dishGetHistory ?? {};
}

async function getDishStatus(): Promise<DishStatusJson | null> {
  const json = (await deviceCall(DISH_URL, FIELD.getStatus)) as { dishGetStatus?: DishStatusJson };
  return json.dishGetStatus ?? null;
}

export interface DishAlertReading {
  /** `toJson` drops false fields, so a key is present only while it is set. */
  alerts: Record<string, boolean>;
  /** Lets the alert engine tell a real dead Ethernet link from a latched flag. */
  ethSpeedMbps?: number;
  routerPresence: RouterPresence;
}

export async function getDishAlerts(): Promise<DishAlertReading> {
  const status = await getDishStatus();
  return {
    alerts: status?.alerts ?? {},
    ethSpeedMbps: status?.ethSpeedMbps,
    routerPresence: routerPresence(status),
  };
}

/** Live throughput, or null when the dish answered without a status. */
export async function getDishThroughput(): Promise<{ downBps: number; upBps: number } | null> {
  const status = (await getDishStatus()) as {
    downlinkThroughputBps?: number;
    uplinkThroughputBps?: number;
  } | null;
  if (!status) return null;
  return { downBps: status.downlinkThroughputBps ?? 0, upBps: status.uplinkThroughputBps ?? 0 };
}

export interface ObstructionMap {
  numRows?: number;
  numCols?: number;
  snr?: number[];
  maxThetaDeg?: number;
}

export async function getObstructionMap(): Promise<ObstructionMap | undefined> {
  const json = (await deviceCall(DISH_URL, FIELD.getObstructionMap, OBSTRUCTION_TIMEOUT_MS)) as {
    dishGetObstructionMap?: ObstructionMap;
  };
  return json.dishGetObstructionMap;
}
