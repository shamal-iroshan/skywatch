// When a data allowance starts over.

import { DAY_MS, dayOfMonth, startOfDay } from "../calendar";

export type MeterCycle =
  | { kind: "daily" }
  /** `weekday` is 0–6 from Sunday, as Date.getDay reports it. */
  | { kind: "weekly"; weekday: number }
  /** `day` is the day of the month it rolls on, clamped to short months. */
  | { kind: "monthly"; day: number }
  | { kind: "custom"; days: number; startMs: number }
  /** The account's billing cycle; `day` is copied from the account. */
  | { kind: "billing"; day: number }
  /** A fixed allowance that never rolls, topped up by hand. */
  | { kind: "once" };

/** The cycle a request asks for, or null when it names none. Values are clamped. */
export function cycleFromParams(params: URLSearchParams, nowMs: number): MeterCycle | null {
  const number = (name: string, fallback: number) => {
    const raw = params.get(name);
    const value = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const dayOfTheMonth = () => Math.min(31, Math.max(1, number("day", 1)));
  switch (params.get("cycle")) {
    case "daily":
      return { kind: "daily" };
    case "once":
      return { kind: "once" };
    case "weekly":
      return { kind: "weekly", weekday: Math.min(6, Math.max(0, number("weekday", 1))) };
    case "monthly":
      return { kind: "monthly", day: dayOfTheMonth() };
    case "billing":
      return { kind: "billing", day: dayOfTheMonth() };
    case "custom":
      return {
        kind: "custom",
        days: Math.max(1, number("days", 30)),
        startMs: number("start", nowMs),
      };
    default:
      return null;
  }
}

/** The cycle `atMs` falls in. A cycle that never rolls ends at Infinity. */
export function periodBounds(cycle: MeterCycle, atMs: number): { startMs: number; endMs: number } {
  switch (cycle.kind) {
    case "daily": {
      const startMs = startOfDay(atMs);
      return { startMs, endMs: startMs + DAY_MS };
    }
    case "weekly": {
      const today = startOfDay(atMs);
      const back = (new Date(today).getDay() - cycle.weekday + 7) % 7;
      const startMs = today - back * DAY_MS;
      return { startMs, endMs: startMs + 7 * DAY_MS };
    }
    case "monthly": {
      const thisMonth = dayOfMonth(atMs, cycle.day);
      const startMs = atMs >= thisMonth ? thisMonth : dayOfMonth(atMs, cycle.day, -1);
      const endMs = atMs >= thisMonth ? dayOfMonth(atMs, cycle.day, 1) : thisMonth;
      return { startMs, endMs };
    }
    case "custom": {
      // Counted from the rule's own start date, so the boundaries don't depend
      // on when the rule was written.
      const span = Math.max(1, Math.round(cycle.days)) * DAY_MS;
      const periods = Math.floor((atMs - cycle.startMs) / span);
      const startMs = cycle.startMs + periods * span;
      return { startMs, endMs: startMs + span };
    }
    case "billing":
      return periodBounds({ kind: "monthly", day: cycle.day }, atMs);
    case "once":
      return { startMs: 0, endMs: Number.POSITIVE_INFINITY };
  }
}

/** Where a cycle opened at `nowMs` starts. A cycle that never rolls has no
 *  calendar boundary (periodBounds says 1970), so it starts when opened. */
export function cycleStartMs(
  cycle: MeterCycle,
  bounds: { startMs: number },
  nowMs: number,
): number {
  return cycle.kind === "once" ? nowMs : bounds.startMs;
}
