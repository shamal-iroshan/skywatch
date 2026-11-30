// What today looked like, since local midnight: how many outages, how long the
// internet was down in total, and so how much of the day it was up. Built from
// the same rows as the events log (dish events plus the recorder's reports), and
// counting only what that log rates as an outage, so the two never disagree.

import type { OutageEvent } from "@core/telemetry";
import { assignReports, type OutageReport } from "@core/postmortem";
import { eventDetailKind } from "../alerts/eventDetail";

export interface TodaySummary {
  outages: number;
  /** Down time since midnight; overlapping reports of one outage count once. */
  downtimeMs: number;
  longestMs: number;
  /** Share of the day so far the link was up, 0–100. */
  uptimePercent: number;
}

export function startOfLocalDayMs(nowMs: number): number {
  const day = new Date(nowMs);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

export function summarizeToday(
  events: readonly OutageEvent[],
  reports: readonly OutageReport[],
  nowMs: number,
): TodaySummary {
  const dayStartMs = startOfLocalDayMs(nowMs);
  const { byEvent, unclaimed } = assignReports(reports, events);
  const spans: [number, number][] = [];
  const add = (startMs: number, durationMs: number) => {
    const from = Math.max(startMs, dayStartMs);
    const to = Math.min(startMs + Math.max(durationMs, 0), nowMs);
    if (startMs + Math.max(durationMs, 0) < dayStartMs || startMs > nowMs) return;
    spans.push([from, Math.max(from, to)]);
  };
  for (const event of events) {
    const owned = byEvent.get(event) ?? null;
    if (eventDetailKind(event, owned) !== "outage") continue;
    add(event.startMs, event.durationMs);
    // The recorder's timing of the same outage can run longer than the dish's.
    if (owned) add(owned.startMs, owned.durationMs);
  }
  for (const report of unclaimed) add(report.startMs, report.durationMs);

  // Merge overlaps: the dish and the recorder can both describe one outage.
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  const lengths = merged.map(([from, to]) => to - from);
  const downtimeMs = lengths.reduce((sum, length) => sum + length, 0);
  const elapsedMs = Math.max(1, nowMs - dayStartMs);
  return {
    outages: merged.length,
    downtimeMs,
    longestMs: lengths.length ? Math.max(...lengths) : 0,
    uptimePercent: Math.max(0, 100 - (downtimeMs / elapsedMs) * 100),
  };
}
