// How the dashboard's throughput, latency and power cards are shown, and how
// that choice is remembered between launches. Each parser turns whatever is in
// storage (missing, corrupt, from an older build) into a valid value, so a bad
// entry falls back to the default instead of breaking the dashboard.

import { gaugeScale } from "./gaugeScale";

export const CHART_MODE_KEY = "skywatch-chart-mode";
export const METER_STYLES_KEY = "skywatch-meter-styles";
export const CHART_WINDOW_KEY = "skywatch-chart-window";

/** "chart": the history graphs. "live": only the current reading. Either way
 *  the samples keep being recorded, so the charts are whole when switched back. */
export type ChartMode = "chart" | "live";
export type MeterStyle = "analog" | "digital";
export type MeterCard = "throughput" | "latency" | "power";
export type MeterStyles = Record<MeterCard, MeterStyle>;

/** The chart windows on offer, in minutes. */
export const CHART_WINDOW_MINUTES = [15, 60, 360] as const;
const DEFAULT_WINDOW_MINUTES = 15;

// Throughput reads in Mbps; a quiet link sits near zero, so sqrt keeps it visible.
// The ends of each arc go unlabelled: the dial's big readout sits between them
// and a wide value ("142.6") would print over "0" and the maximum.
export const THROUGHPUT_SCALE = gaugeScale(1000, [10, 50, 100, 250, 500], "sqrt");
export const LATENCY_SCALE = gaugeScale(300, [20, 50, 100, 200], "sqrt");
export const POWER_SCALE = gaugeScale(150, [25, 50, 75, 100, 125]);

function readJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseChartMode(raw: string | null): ChartMode {
  return readJson(raw) === "live" ? "live" : "chart";
}

export function parseMeterStyles(raw: string | null): MeterStyles {
  const stored = readJson(raw);
  const styleOf = (card: MeterCard): MeterStyle =>
    typeof stored === "object" &&
    stored !== null &&
    (stored as Record<string, unknown>)[card] === "digital"
      ? "digital"
      : "analog";
  return {
    throughput: styleOf("throughput"),
    latency: styleOf("latency"),
    power: styleOf("power"),
  };
}

export function parseChartWindow(raw: string | null): number {
  const stored = readJson(raw);
  return CHART_WINDOW_MINUTES.some((minutes) => minutes === stored)
    ? (stored as number)
    : DEFAULT_WINDOW_MINUTES;
}
