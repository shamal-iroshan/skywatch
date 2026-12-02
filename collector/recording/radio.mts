// Wi-Fi radio temperatures, fetched on demand for one UI panel and not stored.
// Cached for RADIO_CACHE_TTL_MS, and callers arriving together share one request.
// A router failure keeps the last reading: it isn't a dish problem.

import type { RadioStatReading } from "../../core/telemetry.ts";
import { RADIO_CACHE_TTL_MS } from "../config.mts";
import { getRadioReadings } from "../devices/router.mts";

export interface RadioSnapshot {
  readings: RadioStatReading[];
  atMs: number;
}

let latest: RadioSnapshot | null = null;
let refreshInFlight: Promise<void> | null = null;

async function refresh(): Promise<void> {
  try {
    const readings = await getRadioReadings();
    if (readings.length > 0) latest = { readings, atMs: Date.now() };
  } catch {
    // Router unreachable, or not a Starlink router.
  }
}

export async function radioSnapshot(): Promise<RadioSnapshot | null> {
  const stale = !latest || Date.now() - latest.atMs >= RADIO_CACHE_TTL_MS;
  if (stale) {
    refreshInFlight ??= refresh().finally(() => {
      refreshInFlight = null;
    });
    await refreshInFlight;
  }
  return latest;
}
