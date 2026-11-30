import { expect, test } from "vitest";
import type { OutageEvent } from "@core/telemetry";
import type { OutageReport } from "@core/postmortem";
import { startOfLocalDayMs, summarizeToday } from "./todaySummary";

// Noon, local time, so "today" has twelve hours behind it.
const NOW = new Date(2026, 10, 30, 12, 0, 0).getTime();
const MIDNIGHT = startOfLocalDayMs(NOW);
const HOUR = 3_600_000;

const outage = (startMs: number, durationMs: number): OutageEvent => ({
  startMs,
  durationMs,
  cause: "EVENT_REASON_OUTAGE_OBSTRUCTED",
  severity: "critical",
});

const report = (id: string, startMs: number, durationMs: number) =>
  ({
    id,
    source: "dishUnreachable",
    startMs,
    endMs: startMs + durationMs,
    durationMs,
  }) as unknown as OutageReport;

test("midnight is local", () => {
  expect(new Date(MIDNIGHT).getHours()).toBe(0);
  expect(NOW - MIDNIGHT).toBe(12 * HOUR);
});

test("a quiet day is all up", () => {
  expect(summarizeToday([], [], NOW)).toEqual({
    outages: 0,
    downtimeMs: 0,
    longestMs: 0,
    uptimePercent: 100,
  });
});

test("counts today's outages, ignores yesterday's and non-outages", () => {
  const events: OutageEvent[] = [
    outage(MIDNIGHT + HOUR, 60_000),
    outage(MIDNIGHT + 2 * HOUR, 30_000),
    outage(MIDNIGHT - 2 * HOUR, 60_000),
    {
      startMs: MIDNIGHT + 3 * HOUR,
      durationMs: 0,
      cause: "EVENT_REASON_CLIENT_SWITCHING_BAND",
      severity: "advisory",
    },
  ];
  const summary = summarizeToday(events, [], NOW);
  expect(summary.outages).toBe(2);
  expect(summary.downtimeMs).toBe(90_000);
  expect(summary.longestMs).toBe(60_000);
  expect(summary.uptimePercent).toBeCloseTo(100 - (90_000 / (12 * HOUR)) * 100, 6);
});

test("an outage running over midnight counts only its share of today", () => {
  const summary = summarizeToday([outage(MIDNIGHT - 60_000, 120_000)], [], NOW);
  expect(summary.downtimeMs).toBe(60_000);
});

test("a dish-unreachable report with no event of its own counts, without double counting", () => {
  const summary = summarizeToday(
    [outage(MIDNIGHT + HOUR, 60_000)],
    [report("a", MIDNIGHT + HOUR + 30_000, 60_000), report("b", MIDNIGHT + 5 * HOUR, 10 * 60_000)],
    NOW,
  );
  expect(summary.outages).toBe(2);
  expect(summary.downtimeMs).toBe(90_000 + 10 * 60_000);
});
