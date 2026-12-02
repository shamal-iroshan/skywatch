// The editable terms of one allowance (size, reset cycle, countdown), and the
// slider maths behind the allowance field.

import { useState } from "react";
import { MAX_COUNTDOWN_MS, type MeterCycle } from "@core/dataMeter";
import { GB, HOUR_MS, MINUTE_MS, gigabytes, splitDuration } from "./ruleWording";

/** The slider's possible maximums, in GB. */
export const CEILING_RUNGS_GB = [10, 25, 50, 100, 250, 500, 1000];

/** "50 GB" / "1 TB". */
export function ceilingLabel(gigabyteValue: number): string {
  return gigabyteValue >= 1000 ? `${gigabyteValue / 1000} TB` : `${gigabyteValue} GB`;
}

/** The smallest slider maximum above `gigabyteValue`. */
export function ceilingFor(gigabyteValue: number): number {
  return CEILING_RUNGS_GB.find((rung) => rung > gigabyteValue) ?? Math.ceil(gigabyteValue);
}

/** The next (or previous) slider maximum that still fits the value, wrapping. */
export function stepCeiling(current: number, gigabyteValue: number, delta: 1 | -1): number {
  const reachable = CEILING_RUNGS_GB.filter((rung) => rung > gigabyteValue);
  if (reachable.length === 0) return ceilingFor(gigabyteValue);
  const index = reachable.indexOf(current);
  if (index === -1) return reachable[0];
  return reachable[(index + delta + reachable.length) % reachable.length];
}

/** A day of the month, 1–31. */
export function clampDay(dayOfMonth: number): number {
  return Math.min(31, Math.max(1, Math.floor(dayOfMonth)));
}

/** One day later/earlier, wrapping 31 → 1. */
export function stepDay(dayOfMonth: number, delta: 1 | -1): number {
  return ((dayOfMonth - 1 + delta + 31) % 31) + 1;
}

/** Slider step for a given maximum, so it stays fine-grained when small. */
export function stepFor(ceiling: number): number {
  if (ceiling <= 25) return 0.1;
  if (ceiling <= 100) return 0.5;
  if (ceiling <= 1000) return 5;
  return 25;
}

export interface AllowanceDraft {
  allocationText: string;
  setAllocationText: (next: string) => void;
  allocationBytes: number;
  autoPause: boolean;
  setAutoPause: (next: boolean) => void;
  cycle: MeterCycle;
  kind: MeterCycle["kind"];
  setKind: (next: MeterCycle["kind"]) => void;
  billingDay: number | null;
  ceiling: number;
  setCeiling: (next: number) => void;
  weekday: number;
  setWeekday: (next: number) => void;
  dayText: string;
  setDayText: (next: string) => void;
  day: number;
  /** True while the rule counts down rather than measuring an allowance. */
  timer: boolean;
  setTimer: (next: boolean) => void;
  /** The countdown as set, or undefined on an allowance rule. */
  countdownMs: number | undefined;
  hoursText: string;
  setHoursText: (next: string) => void;
  minutesText: string;
  setMinutesText: (next: string) => void;
}

function cycleFor(
  kind: MeterCycle["kind"],
  weekday: number,
  day: number,
  startedMs: number,
  billingDay: number | null,
): MeterCycle {
  if (kind === "weekly") return { kind, weekday };
  if (kind === "monthly") return { kind, day };
  if (kind === "custom") return { kind, days: 30, startMs: startedMs };
  if (kind === "billing") return { kind, day: billingDay ?? day };
  return { kind };
}

/** The editable terms of one allowance. `startedMs` seeds a custom cycle's first
 *  boundary; without `billingDay` the option needing it is refused. */
export function useAllowanceDraft(options: {
  allocationBytes?: number;
  autoPause?: boolean;
  cycle?: MeterCycle;
  countdownMs?: number;
  billingDay: number | null;
  startedMs: number;
}): AllowanceDraft {
  const { cycle: stored, billingDay, startedMs } = options;
  const opening = splitDuration(options.countdownMs ?? HOUR_MS);
  const [timer, setTimer] = useState(options.countdownMs !== undefined);
  const [hoursText, setHoursText] = useState(String(opening.hours));
  const [minutesText, setMinutesText] = useState(String(opening.minutes));
  const [allocationText, setAllocationText] = useState(
    options.allocationBytes === undefined ? "50" : gigabytes(options.allocationBytes),
  );
  const [ceiling, setCeiling] = useState(() =>
    ceilingFor(options.allocationBytes === undefined ? 50 : options.allocationBytes / GB),
  );
  const [autoPause, setAutoPause] = useState(options.autoPause ?? true);
  const [kind, setKind] = useState<MeterCycle["kind"]>(stored?.kind ?? "monthly");
  const [weekday, setWeekday] = useState(stored?.kind === "weekly" ? stored.weekday : 1);
  // Billing seeds this too, so an edit made with no account reachable saves the
  // rule's own date back rather than the 1st.
  const [dayText, setDayText] = useState(
    stored?.kind === "monthly" || stored?.kind === "billing" ? String(stored.day) : "1",
  );

  const day = clampDay(Number(dayText) || 1);
  const countdownMs = Math.min(
    MAX_COUNTDOWN_MS,
    Math.max(0, Number(hoursText) || 0) * HOUR_MS +
      Math.max(0, Number(minutesText) || 0) * MINUTE_MS,
  );
  return {
    allocationText,
    setAllocationText,
    allocationBytes: Math.max(0, Number(allocationText) || 0) * GB,
    autoPause,
    setAutoPause,
    // A countdown runs from its own start, so it is written on a cycle that does
    // not move that start under it.
    cycle: timer ? { kind: "once" } : cycleFor(kind, weekday, day, startedMs, billingDay),
    kind,
    setKind,
    billingDay,
    ceiling,
    setCeiling,
    weekday,
    setWeekday,
    dayText,
    setDayText,
    day,
    timer,
    setTimer,
    countdownMs: timer ? countdownMs : undefined,
    hoursText,
    setHoursText,
    minutesText,
    setMinutesText,
  };
}
