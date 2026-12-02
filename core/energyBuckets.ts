// Per-minute energy + traffic buckets folded from per-second telemetry samples.
// Pure and IO-free: the recorder folds each poll's samples here before writing
// them to disk.

import { startOfMonth, startOfYear, toEpochSec } from "./calendar";
import type { TelemetrySample } from "./telemetry";

export interface MinuteBucket {
  minute: number;
  wattSeconds: number;
  samples: number;
  /** Downlink/uplink volume in bits (absent on rows written before data-usage tracking). */
  downlinkBits?: number;
  uplinkBits?: number;
}

/** Group per-second samples into per-minute energy+traffic buckets. Each sample ≈ 1s. */
export function foldSamplesToMinutes(samples: TelemetrySample[]): Map<number, MinuteBucket> {
  const buckets = new Map<number, MinuteBucket>();
  for (const sample of samples) {
    const minute = Math.floor(sample.timestampMs / 60_000) * 60;
    const bucket = buckets.get(minute) ?? {
      minute,
      wattSeconds: 0,
      samples: 0,
      downlinkBits: 0,
      uplinkBits: 0,
    };
    bucket.wattSeconds += sample.powerW ?? 0;
    // per-second sample: bps over one second ≈ bits transferred
    bucket.downlinkBits = (bucket.downlinkBits ?? 0) + (sample.downlinkBps ?? 0);
    bucket.uplinkBits = (bucket.uplinkBits ?? 0) + (sample.uplinkBps ?? 0);
    bucket.samples += 1;
    buckets.set(minute, bucket);
  }
  return buckets;
}

/** One archived calendar month, folded from that month's minutes — the row a
 *  minute-level store keeps once the minute itself has aged out of detail
 *  retention, so a year of history stays answerable as one row per month
 *  instead of one row per minute. */
export interface MonthBucket {
  /** Epoch seconds at the local start of the month. */
  month: number;
  wattSeconds: number;
  /** Minutes actually recorded that month — the honesty check on a summary. */
  samples: number;
  downlinkBits: number;
  uplinkBits: number;
}

/** Local start of the current calendar year, epoch seconds. */
export function startOfYearSec(now: Date): number {
  return toEpochSec(startOfYear(now.getTime()));
}

/** Local start of the calendar month a minute falls in, epoch seconds. */
export function monthKeyOf(minuteSec: number): number {
  return toEpochSec(startOfMonth(minuteSec * 1000));
}

/** Group a set of expired minute buckets into per-month archive rows. Pure —
 *  callers decide what counts as expired and how the result is merged with
 *  whatever a month's row already holds. */
export function foldMinutesToMonths(buckets: MinuteBucket[]): Map<number, MonthBucket> {
  const months = new Map<number, MonthBucket>();
  for (const bucket of buckets) {
    const month = monthKeyOf(bucket.minute);
    const row = months.get(month) ?? {
      month,
      wattSeconds: 0,
      samples: 0,
      downlinkBits: 0,
      uplinkBits: 0,
    };
    row.wattSeconds += bucket.wattSeconds;
    row.samples += bucket.samples;
    row.downlinkBits += bucket.downlinkBits ?? 0;
    row.uplinkBits += bucket.uplinkBits ?? 0;
    months.set(month, row);
  }
  return months;
}
