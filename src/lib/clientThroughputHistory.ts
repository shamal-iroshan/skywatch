// Per-device throughput series, read from the recorder (/api/clients).
//
// The router only reports a point-in-time rate per device, so the series is
// built by the always-on recorder, not by the window. The window seeds from the
// recorder's history and then tails its 1 Hz samples.

import { usageKey, type ClientUsageTotal } from "@core/clientUsage";
import type { TelemetrySample } from "@core/telemetry";
import { apiRequest } from "./apiHost";

/** How much per-device history is kept in memory. */
export const HISTORY_WINDOW_MS = 6 * 3_600_000;

/** One per-minute row from the recorder. */
interface ClientMinuteJson {
  minute: number;
  /** Device key (clientId); always set on rows the recorder serves. */
  key: string;
  macAddress: string;
  downMbps: number;
  upMbps: number;
}

/** One 1 Hz sample from the recorder. */
export interface ClientSampleJson {
  key: string;
  macAddress: string;
  atMs: number;
  downMbps: number;
  upMbps: number;
}

export interface SeededClientHistory {
  history: Map<string, TelemetrySample[]>;
  /** Newest sample in the seed (0 if none). The tail asks for samples after it,
   *  or it would fetch and append the whole window a second time. */
  newestSampleMs: number;
}

/** A throughput point in the shape the charts draw. */
function throughputPoint(atMs: number, downMbps: number, upMbps: number): TelemetrySample {
  return {
    timestampMs: atMs,
    latencyMs: null,
    dropRate: 0,
    downlinkBps: downMbps * 1_000_000,
    uplinkBps: upMbps * 1_000_000,
    powerW: 0,
    routerLatencyMs: null,
    routerPingSuccessPercent: null,
  };
}

/**
 * Load each device's recent series from the recorder. Uses the 1 Hz samples so
 * the seed matches the live tail's density, and falls back to per-minute rows
 * only for time the 1 Hz window doesn't reach (just after a recorder restart).
 * Best-effort: on failure the series simply starts empty.
 */
export async function fetchPersistedClientHistory(): Promise<SeededClientHistory> {
  const history = new Map<string, TelemetrySample[]>();
  let newestSampleMs = 0;
  const push = (key: string, point: TelemetrySample) => {
    const series = history.get(key) ?? [];
    series.push(point);
    history.set(key, series);
  };
  try {
    const response = await apiRequest("/api/clients?hours=6&samples=1", {
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) return { history, newestSampleMs };
    const payload = (await response.json()) as {
      history?: ClientMinuteJson[];
      samples?: ClientSampleJson[];
    };
    const samples = payload.samples ?? [];

    // Per device: devices sharing a masked MAC reach back different distances.
    const oldestRawByKey = new Map<string, number>();
    for (const sample of samples) {
      const known = oldestRawByKey.get(sample.key);
      if (known === undefined || sample.atMs < known) oldestRawByKey.set(sample.key, sample.atMs);
    }
    for (const row of payload.history ?? []) {
      const rawStartsMs = oldestRawByKey.get(row.key);
      // Skip minutes the 1 Hz window already covers, so nothing is plotted twice.
      if (rawStartsMs !== undefined && row.minute * 1000 >= rawStartsMs) continue;
      push(row.key, throughputPoint(row.minute * 1000, row.downMbps, row.upMbps));
    }
    for (const sample of samples) {
      push(sample.key, throughputPoint(sample.atMs, sample.downMbps, sample.upMbps));
      if (sample.atMs > newestSampleMs) newestSampleMs = sample.atMs;
    }
    // The two kinds were added in separate passes; the charts need time order.
    for (const series of history.values()) series.sort((a, b) => a.timestampMs - b.timestampMs);
  } catch {
    // Recorder down: start with an empty history.
  }
  return { history, newestSampleMs };
}

/**
 * Append a batch of samples, returning the newest timestamp (0 if none).
 *
 * Every series it touches is replaced with a new array: consumers memoize on the
 * series reference (the device chart's window), so mutating in place would
 * freeze that chart.
 */
export function appendClientSamples(
  history: Map<string, TelemetrySample[]>,
  fresh: ClientSampleJson[],
): number {
  const touched = new Set<string>();
  let newestMs = 0;
  for (const sample of fresh) {
    const existing = history.get(sample.key);
    // A second sample for the same device in this batch reuses its new array.
    const series = touched.has(sample.key) ? existing! : existing ? existing.slice() : [];
    touched.add(sample.key);
    series.push(throughputPoint(sample.atMs, sample.downMbps, sample.upMbps));
    history.set(sample.key, series);
    if (sample.atMs > newestMs) newestMs = sample.atMs;
  }
  return newestMs;
}

/** Drop points older than HISTORY_WINDOW_MS (in place). */
export function trimHistory(history: Map<string, TelemetrySample[]>, nowMs: number): void {
  const cutoff = nowMs - HISTORY_WINDOW_MS;
  for (const series of history.values()) {
    while (series.length > 0 && series[0].timestampMs < cutoff) series.shift();
  }
}

/** Monthly totals keyed the way the roster joins them, reusing `current` when
 *  nothing changed so a quiet network doesn't re-render every consumer. */
export function totalsByKey(
  current: Map<string, ClientUsageTotal>,
  next: readonly ClientUsageTotal[],
): Map<string, ClientUsageTotal> {
  const unchanged =
    current.size === next.length &&
    next.every((total) => {
      const held = current.get(usageKey(total.clientId, total.macAddress));
      return (
        held !== undefined &&
        held.rxBytes === total.rxBytes &&
        held.txBytes === total.txBytes &&
        held.sinceMs === total.sinceMs &&
        held.lastSeenMs === total.lastSeenMs &&
        held.name === total.name
      );
    });
  if (unchanged) return current;
  return new Map(next.map((total) => [usageKey(total.clientId, total.macAddress), total]));
}
