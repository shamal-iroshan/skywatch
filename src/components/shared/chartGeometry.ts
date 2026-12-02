// The pure maths behind TelemetryChart: the y-axis scale, splitting a series at
// data gaps, and turning points into SVG paths.

import type { BucketPoint } from "./telemetryBuckets";

export interface PlotPoint {
  x: number;
  y: number;
}

/** The smallest "nice" number (1, 1.5, 2, 2.5, 4, 5, 8 × 10ⁿ) at least `rawMax`. */
export function niceCeiling(rawMax: number): number {
  if (rawMax <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(rawMax));
  for (const multiplier of [1, 1.5, 2, 2.5, 4, 5, 8, 10]) {
    if (magnitude * multiplier >= rawMax) return magnitude * multiplier;
  }
  return magnitude * 10;
}

/**
 * The y-axis top and its gridlines, from one derivation: the top is a whole
 * number of tick steps, so the top gridline is always the top. (Picking them
 * separately once gave a 150 top with lines every 40, leaving a spike drawn in
 * an unlabelled band.) `maxValue` fixes the top for bounded series (100%).
 */
export function yAxisScale(
  buckets: readonly BucketPoint[],
  maxValue: number | undefined,
  headroom: number,
): { yMax: number; yTickValues: number[] } {
  let observedMax = 0;
  for (const bucket of buckets) {
    for (const value of bucket.values) {
      if (value !== null && value > observedMax) observedMax = value;
    }
  }
  const rawCeiling = maxValue ?? observedMax * headroom;
  const tickStep = niceCeiling(rawCeiling / 4);
  const yMax = maxValue ?? Math.max(Math.ceil(rawCeiling / tickStep), 1) * tickStep;
  const yTickValues: number[] = [];
  for (let tick = tickStep; tick <= yMax * 1.001; tick += tickStep) yTickValues.push(tick);
  return { yMax, yTickValues };
}

/**
 * One series as runs of points, split wherever the data has a hole. Joining
 * across a hole would draw a straight line between readings hours apart.
 */
export function toRuns(
  buckets: readonly BucketPoint[],
  seriesIndex: number,
  xForTime: (timestampMs: number) => number,
  yForValue: (value: number) => number,
): PlotPoint[][] {
  const runs: PlotPoint[][] = [];
  let current: PlotPoint[] = [];
  for (const bucket of buckets) {
    const value = bucket.values[seriesIndex];
    if (value === null || bucket.hasGapBefore) {
      if (current.length > 0) runs.push(current);
      current = [];
    }
    if (value === null) continue;
    current.push({ x: xForTime(bucket.timestampMs), y: yForValue(value) });
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

const coordinate = (point: PlotPoint) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`;

/** The line through each run. Each starts where its data starts (never along
 *  the baseline), and a lone point gets a zero-length segment so it shows. */
export function linePath(runs: readonly PlotPoint[][]): string {
  return runs
    .map((run) => {
      let path = `M${coordinate(run[0])}`;
      for (const point of run.slice(1)) path += `L${coordinate(point)}`;
      if (run.length === 1) path += `L${coordinate(run[0])}`;
      return path;
    })
    .join("");
}

/** A filled shape under each run down to `groundY`, leaving the same holes as
 *  the line. */
export function areaPath(runs: readonly PlotPoint[][], groundY: number): string {
  const ground = groundY.toFixed(1);
  return runs
    .map((run) => {
      const firstX = run[0].x.toFixed(1);
      const lastX = run[run.length - 1].x.toFixed(1);
      const edge = run.map((point) => `L${coordinate(point)}`).join("");
      return `M${firstX},${ground}${edge}L${lastX},${ground}Z`;
    })
    .join("");
}
