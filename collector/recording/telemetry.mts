// Dish telemetry: the 6 h window of 1 s samples behind the charts, and the
// per-minute energy and latency buckets behind the day/week/month views.
//
// Energy is integrated only over minutes actually sampled: recorder downtime
// shows up as lower coverage, never as invented kWh. Gaps up to ~15 minutes are
// refilled from the dish's ring buffer on the next poll.

import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import {
  decodeHistoryWindow,
  decodeOutageEvents,
  decodeWifiHistoryEvents,
  type TelemetrySample,
} from "../../core/telemetry.ts";
import { TelemetryAccumulator } from "../../core/telemetryAccumulator.ts";
import { energyRangeBounds, summarizeEnergy, type Range } from "../../core/energySummary.ts";
import { foldSamplesToLatencyMinutes } from "../../core/latencyBuckets.ts";
import { summarizeLatency } from "../../core/latencySummary.ts";
import { FILES, SAMPLE_WINDOW_MS } from "../config.mts";
import { getDishHistory, type DishHistory } from "../devices/dish.mts";
import { getRouterHistory } from "../devices/router.mts";
import { foldSamplesToMinutes, type MinuteBucket } from "../../core/energyBuckets.ts";
import type { LatencyMinuteBucket } from "../../core/latencyBuckets.ts";
import { alertStore, energyStore, eventStore, latencyStore } from "./stores.mts";

const sampleWindow = new TelemetryAccumulator(SAMPLE_WINDOW_MS);
let samples: TelemetrySample[] = [];

/** The 1 s samples in the window, oldest first. */
export function recentSamples(): TelemetrySample[] {
  return samples;
}

// ---- Router ping, stamped onto each sample ----

// The router keeps no history of its PoP ping, so the series exists only because
// the recorder samples it. Set by the alert poll from the router status it
// already fetched; null while the router doesn't answer, so a gap stays a gap.
let routerLatencyMs: number | null = null;
let routerPingSuccessPercent: number | null = null;

export function setRouterPing(latencyMs: number | null, pingSuccessPercent: number | null): void {
  routerLatencyMs = latencyMs;
  routerPingSuccessPercent = pingSuccessPercent;
}

// ---- Minute buckets ----

// The minutes seen but not yet finished (the newest one at the head of the ring
// buffer), recomputed each poll. Memory only: the next poll rebuilds them from
// the dish's buffer, and the files hold only finished minutes.
const openEnergyMinutes = new Map<number, MinuteBucket>();
const openLatencyMinutes = new Map<number, LatencyMinuteBucket>();

/** Keep minutes newer than what's on disk. Replacing (not adding) makes
 *  re-seeing a minute across overlapping polls harmless. */
function holdOpenMinutes<B>(open: Map<number, B>, fresh: Map<number, B>, lastWritten: number) {
  for (const [minute, bucket] of fresh) if (minute > lastWritten) open.set(minute, bucket);
}

/** Write every held minute older than `currentMinute`, oldest first. */
function flushFinishedMinutes<B>(
  open: Map<number, B>,
  append: (bucket: B) => void,
  currentMinute: number,
): number {
  const finished = [...open.keys()]
    .filter((minute) => minute < currentMinute)
    .sort((a, b) => a - b);
  for (const minute of finished) {
    append(open.get(minute)!);
    open.delete(minute);
  }
  return finished.length;
}

/** Stored minutes in [startSec, endSec) plus the ones still open, so "today"
 *  includes the current partial minute. */
function bucketsInRange<B extends { minute: number }>(
  stored: B[],
  open: Map<number, B>,
  startSec: number,
  endSec: number,
): B[] {
  for (const bucket of open.values()) {
    if (bucket.minute >= startSec && bucket.minute < endSec) stored.push(bucket);
  }
  return stored;
}

export function energySummary(range: Range, now: Date) {
  const { startSec, endSec } = energyRangeBounds(range, now);
  const buckets = bucketsInRange(
    energyStore.readRange(startSec, endSec),
    openEnergyMinutes,
    startSec,
    endSec,
  );
  return summarizeEnergy(buckets, range, now);
}

export function latencySummary(range: Range, now: Date) {
  const { startSec, endSec } = energyRangeBounds(range, now);
  const buckets = bucketsInRange(
    latencyStore.readRange(startSec, endSec),
    openLatencyMinutes,
    startSec,
    endSec,
  );
  return summarizeLatency(buckets, range, now);
}

// ---- Dish history poll ----

/** Fold one dish history reply into the samples, the event log and the minute
 *  stores. Returns false when the dish didn't answer. */
export async function pollDishHistory(): Promise<boolean> {
  let history: DishHistory;
  try {
    history = await getDishHistory();
  } catch (error) {
    console.warn(`[historian] dish unreachable: ${(error as Error).message}`);
    return false;
  }

  // The dish's event list rolls over and resets on reboot; keep what we see.
  const newEvents = eventStore.upsert(decodeOutageEvents(history));
  if (newEvents > 0) console.log(`[historian] recorded ${newEvents} event(s) from the dish log`);

  try {
    const routerEvents = eventStore.upsert(decodeWifiHistoryEvents(await getRouterHistory()));
    if (routerEvents > 0)
      console.log(`[historian] recorded ${routerEvents} event(s) from the router log`);
  } catch (error) {
    console.warn(`[historian] router history unreachable: ${(error as Error).message}`);
  }

  const now = Date.now();
  const window = decodeHistoryWindow(history, now);
  samples = sampleWindow.ingest(
    history,
    now,
    { latencyMs: routerLatencyMs, pingSuccessPercent: routerPingSuccessPercent },
    window,
  );

  holdOpenMinutes(
    openEnergyMinutes,
    foldSamplesToMinutes(window.samples),
    energyStore.lastWrittenMinute,
  );
  holdOpenMinutes(
    openLatencyMinutes,
    foldSamplesToLatencyMinutes(window.samples),
    latencyStore.lastWrittenMinute,
  );

  const currentMinute = Math.floor(now / 60_000) * 60;
  const written = flushFinishedMinutes(
    openEnergyMinutes,
    (bucket) => energyStore.append(bucket),
    currentMinute,
  );
  flushFinishedMinutes(openLatencyMinutes, (bucket) => latencyStore.append(bucket), currentMinute);
  if (written > 0) {
    const newest = new Date(energyStore.lastWrittenMinute * 1000).toLocaleTimeString();
    console.log(`[historian] persisted ${written} minute(s); newest ${newest}`);
  }
  return true;
}

// ---- Sample snapshot ----

/** Rounded to chart precision for the snapshot file and the API. */
export function compactSample(sample: TelemetrySample): TelemetrySample {
  const round = (value: number, places: number) => Math.round(value * places) / places;
  return {
    timestampMs: sample.timestampMs,
    latencyMs: sample.latencyMs === null ? null : round(sample.latencyMs, 10),
    dropRate: round(sample.dropRate, 1000),
    downlinkBps: Math.round(sample.downlinkBps),
    uplinkBps: Math.round(sample.uplinkBps),
    powerW: round(sample.powerW, 10),
    // A snapshot from before these fields existed restores them as undefined.
    routerLatencyMs: Number.isFinite(sample.routerLatencyMs)
      ? round(sample.routerLatencyMs!, 10)
      : null,
    routerPingSuccessPercent: Number.isFinite(sample.routerPingSuccessPercent)
      ? round(sample.routerPingSuccessPercent!, 100)
      : null,
  };
}

/** Restore the chart window saved before the last shutdown. */
export function loadSampleSnapshot(): void {
  if (!existsSync(FILES.samplesSnapshot)) return;
  try {
    const persisted = JSON.parse(readFileSync(FILES.samplesSnapshot, "utf8")) as TelemetrySample[];
    const cutoffMs = Date.now() - SAMPLE_WINDOW_MS;
    samples = sampleWindow.seed(persisted.filter((sample) => sample.timestampMs >= cutoffMs));
    console.log(`[historian] restored ${samples.length} samples from snapshot`);
  } catch (error) {
    console.warn(`[historian] snapshot unreadable, starting fresh: ${(error as Error).message}`);
  }
}

export function writeSampleSnapshot(): void {
  if (samples.length === 0) return;
  try {
    // Write then rename, so a crash mid-write never leaves a torn file.
    const tempPath = `${FILES.samplesSnapshot}.tmp`;
    writeFileSync(tempPath, JSON.stringify(samples.map(compactSample)));
    renameSync(tempPath, FILES.samplesSnapshot);
  } catch (error) {
    console.warn(`[historian] snapshot write failed: ${(error as Error).message}`);
  }
}

/**
 * The snapshot is rewritten every minute, so its age says how long the recorder
 * was off. Record that gap as a "recorder off" episode so history reads "not
 * recorded" rather than "nothing happened". Under three minutes is a restart.
 */
export function recordRecorderGap(): void {
  if (!existsSync(FILES.samplesSnapshot)) return;
  const lastAliveMs = statSync(FILES.samplesSnapshot).mtimeMs;
  const nowMs = Date.now();
  if (nowMs - lastAliveMs < 3 * 60_000) return;
  alertStore.open("system", "recorderOff", lastAliveMs);
  alertStore.close("system", "recorderOff", nowMs);
}
