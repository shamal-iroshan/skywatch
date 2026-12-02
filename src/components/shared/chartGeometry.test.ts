import { describe, expect, it } from "vitest";
import { areaPath, linePath, niceCeiling, toRuns, yAxisScale } from "./chartGeometry";
import type { BucketPoint } from "./telemetryBuckets";

const bucket = (timestampMs: number, value: number | null, hasGapBefore = false) =>
  ({ timestampMs, values: [value], hasGapBefore }) as BucketPoint;

describe("niceCeiling", () => {
  it("rounds up to a nice number", () => {
    expect(niceCeiling(7)).toBe(8);
    expect(niceCeiling(32)).toBe(40);
    expect(niceCeiling(0)).toBe(1);
  });
});

describe("yAxisScale", () => {
  it("puts the top gridline on the axis top", () => {
    const { yMax, yTickValues } = yAxisScale([bucket(0, 130)], undefined, 1.08);
    expect(yTickValues.at(-1)).toBeCloseTo(yMax, 6);
    expect(yMax).toBeGreaterThanOrEqual(130 * 1.08);
  });

  it("uses a fixed top when one is given", () => {
    expect(yAxisScale([bucket(0, 40)], 100, 1.08).yMax).toBe(100);
  });
});

describe("runs and paths", () => {
  const identity = (v: number) => v;
  const buckets = [
    bucket(0, 1),
    bucket(10, 2),
    bucket(20, null),
    bucket(30, 3),
    bucket(40, 4, true),
  ];

  it("splits a series at missing values and gaps", () => {
    const runs = toRuns(buckets, 0, identity, identity);
    expect(runs.map((run) => run.length)).toEqual([2, 1, 1]);
  });

  it("draws one subpath per run, and a lone point as a zero-length segment", () => {
    const runs = toRuns(buckets, 0, identity, identity);
    expect(linePath(runs)).toBe("M0.0,1.0L10.0,2.0M30.0,3.0L30.0,3.0M40.0,4.0L40.0,4.0");
    expect(areaPath(runs.slice(0, 1), 50)).toBe("M0.0,50.0L0.0,1.0L10.0,2.0L10.0,50.0Z");
  });
});
