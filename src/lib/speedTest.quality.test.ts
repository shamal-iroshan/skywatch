import { describe, expect, it } from "vitest";
import type { TelemetrySample } from "@core/telemetry";
import { linkQualityOver } from "./speedTest";

const sample = (timestampMs: number, latencyMs: number | null, dropRate = 0) =>
  ({ timestampMs, latencyMs, dropRate }) as TelemetrySample;

describe("linkQualityOver", () => {
  const samples = [
    sample(500, 99), // before the run
    sample(1_000, 20),
    sample(2_000, 30, 0.5),
    sample(3_000, null),
    sample(4_000, 25),
    sample(9_000, 99), // after the run
  ];

  it("takes the median ping, mean jitter and loss over the run's window", () => {
    const quality = linkQualityOver(samples, 1_000, 4_000);
    expect(quality.latencyMs).toBe(25);
    // |30-20| + |25-30| over two steps.
    expect(quality.jitterMs).toBe(7.5);
    // Drop rates 0, 0.5, 0, 0 averaged over four samples.
    expect(quality.lossPct).toBe(12.5);
  });

  it("reports nothing before a run, or when no ping was answered", () => {
    expect(linkQualityOver(samples, null, null).latencyMs).toBeNull();
    expect(linkQualityOver([sample(1_000, null)], 0, 2_000).latencyMs).toBeNull();
  });
});
