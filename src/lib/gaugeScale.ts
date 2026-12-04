// Maps a reading onto a GaugeDial's sweep (0 at the bottom-left, 1 at the
// bottom-right). "sqrt" spreads out the low end, so a quiet link or a short
// ping still moves the needle; "linear" suits a reading that sits mid-range.

import type { GaugeTick } from "../assets/icons/GaugeDial";

export interface GaugeScale {
  /** 0–1 along the sweep, clamped to the scale. */
  fraction: (value: number) => number;
  ticks: GaugeTick[];
}

export function gaugeScale(
  max: number,
  ticks: readonly number[],
  curve: "sqrt" | "linear" = "linear",
): GaugeScale {
  const fraction = (value: number) => {
    const clamped = Math.max(0, Math.min(Number.isFinite(value) ? value : 0, max));
    return curve === "sqrt" ? Math.sqrt(clamped) / Math.sqrt(max) : clamped / max;
  };
  return {
    fraction,
    ticks: ticks.map((tick) => ({ label: String(tick), fraction: fraction(tick) })),
  };
}
