// Stitching successive dish history polls into one longer series (the dish
// itself keeps only about 15 minutes).

import type { DishHistoryJson } from "./dishClient";
import { decodeHistoryWindow, type RouterReadings, type TelemetrySample } from "./telemetry";

/**
 * A position in the dish's since-boot sample counter — how far a consumer has
 * already read the ring buffer. Small and copyable so it can be held in memory
 * by a long-lived loop or persisted by one that is torn down between polls.
 */
export interface SampleCursor {
  /** Absolute count of samples the dish had written the last time we read. 0
   *  means "unknown" — nothing read yet, or a buffer seeded without one. */
  counter: number;
  /** Timestamp (ms) of the newest sample already taken. The fallback dedup key
   *  for when the counter cannot be trusted. */
  newestSampleMs: number;
}

/**
 * The samples in this poll's window that have not been recorded yet.
 *
 * Consecutive polls re-read the dish's 15-minute ring buffer, so all but the
 * newest few seconds overlap what the previous poll already saw. This is the one
 * place that decides which samples are genuinely new, so the record neither
 * stores a sample twice nor skips one.
 *
 * Pure — no state, no side effects.
 *
 * New is judged by the dish's since-boot sample counter when it can be trusted,
 * and by timestamp when it cannot: a reboot restarts the counter, and a buffer
 * just restored from a snapshot has no counter yet. Both untrusted cases take the
 * one timestamp fallback, leaving a single edge to reason about rather than two.
 */
export function selectFreshSamples(
  window: { samples: TelemetrySample[]; newestCounter: number },
  cursor: SampleCursor,
): TelemetrySample[] {
  if (window.samples.length === 0) return [];
  const counterTrustworthy = cursor.counter > 0 && window.newestCounter >= cursor.counter;
  if (!counterTrustworthy) {
    // Nothing recorded yet: the whole window is new.
    if (cursor.newestSampleMs === 0) return window.samples;
    // Otherwise keep only what is newer by clock than the newest sample held. The
    // +500ms absorbs the sub-second jitter in a sample's stamped time across
    // overlapping polls, so a sample already held is never re-appended.
    return window.samples.filter((sample) => sample.timestampMs > cursor.newestSampleMs + 500);
  }
  // A trustworthy counter means exactly the samples past it are new: take them
  // by position, independent of how many the caller currently holds.
  const freshCount = Math.min(window.newestCounter - cursor.counter, window.samples.length);
  return window.samples.slice(window.samples.length - freshCount);
}

/**
 * Stitches ring-buffer polls into one continuous series holding a fixed span of
 * clock.
 *
 * The span is real time, so a silence occupies room in the buffer: six hours of
 * retention across a five-hour outage holds one hour of readings, and the
 * outage is part of what those six hours have to say. Consumers window by
 * timestamp, and a buffer measured the same way can never hand them more time
 * than they asked for.
 */
export class TelemetryAccumulator {
  private samples: TelemetrySample[] = [];
  private newestCounter = 0;

  constructor(private readonly retentionMs: number) {}

  /** Drop everything older than the retention span, measured back from the
   *  newest sample held. A buffer seeded from a snapshot is entirely in the
   *  past; measured back from Date.now() it would empty itself on restore. */
  private trim(): void {
    if (this.samples.length === 0) return;
    const cutoffMs = this.samples[this.samples.length - 1].timestampMs - this.retentionMs;
    const firstKept = this.samples.findIndex((sample) => sample.timestampMs >= cutoffMs);
    if (firstKept > 0) this.samples = this.samples.slice(firstKept);
  }

  /**
   * Backfill with previously persisted samples (from the historian service or
   * a snapshot file) before live polling starts. No-op once live data exists.
   */
  seed(persistedSamples: TelemetrySample[]): TelemetrySample[] {
    if (this.samples.length === 0 && persistedSamples.length > 0) {
      this.samples = [...persistedSamples];
      this.trim();
    }
    return this.samples;
  }

  /**
   * `router` holds the latest readings taken from the router, stamped onto the
   * samples this poll appends. The router is polled slower than the dish's 1 Hz
   * ring, so one reading lands on the handful of samples it spans — a step-wise
   * series, which is what a point-in-time value honestly is. A field left null
   * stays null on those samples rather than repeating the last known value.
   */
  ingest(
    history: DishHistoryJson,
    nowMs: number,
    router: RouterReadings = {},
    /** Skips the decode below when a caller already has it (avoids re-unrolling
     *  the same ring buffer twice in one poll cycle). */
    precomputedWindow?: ReturnType<typeof decodeHistoryWindow>,
  ): TelemetrySample[] {
    const window = precomputedWindow ?? decodeHistoryWindow(history, nowMs);
    if (window.samples.length === 0) return this.samples;

    // Which samples are new is decided by the shared, pure selectFreshSamples: by
    // counter normally, by timestamp when a reboot has run the counter backwards
    // or a seeded buffer has no counter yet. The buffer holds the user's recorded
    // history and is never discarded across a reboot — only appended to.
    const freshSamples = selectFreshSamples(window, {
      counter: this.newestCounter,
      newestSampleMs: this.samples.length ? this.samples[this.samples.length - 1].timestampMs : 0,
    });
    for (const sample of freshSamples) {
      if (router.latencyMs != null) sample.routerLatencyMs = router.latencyMs;
      if (router.pingSuccessPercent != null) {
        sample.routerPingSuccessPercent = router.pingSuccessPercent;
      }
    }
    this.samples.push(...freshSamples);
    this.newestCounter = window.newestCounter;

    this.trim();
    return this.samples;
  }
}
