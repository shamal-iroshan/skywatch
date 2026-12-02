// A data-allowance rule and the questions asked of it: how much has it counted,
// has it run out, is it holding its device off the network.
//
// A rule can measure three things at once, and the strictest wins:
//   - an allowance of bytes per cycle (`allocationBytes`, `cycle`)
//   - a countdown timer (`countdownMs`)
//   - a timetable of allowed hours (`schedule`)
//
// Usage is `lifetime counter - anchor`, read from the same counter the monthly
// usage list uses, so the two can never drift apart. Starting a cycle over just
// moves the anchor up to the counter.

import type { Schedule } from "../schedule";
import type { MeterCycle } from "./cycles";

/** One device's counter as it reads now, keyed by its current identity. */
export interface MeterReading {
  clientKey: string;
  lifetimeRx: number;
  lifetimeTx: number;
}

export interface MeterRule {
  clientKey: string;
  /** The cycle's budget in bytes. 0 means no byte limit (time-only rule). */
  allocationBytes: number;
  /** False only watches: usage is counted and announced, but no pause is sent. */
  autoPause: boolean;
  cycle: MeterCycle;
  /** Counter values when this cycle opened. */
  anchorRx: number;
  anchorTx: number;
  /** Counter values as last seen. A device that is away has a frozen counter,
   *  so this is still the right anchor when its cycle rolls. */
  observedRx: number;
  observedTx: number;
  periodStartMs: number;
  /** Infinity for a cycle that never rolls. */
  periodEndMs: number;
  /** This cycle's allowance has been acted on ("acted", not "over": a device
   *  unpaused by hand isn't paused again by the same cycle). */
  actedThisCycle: boolean;
  /** When the limit was reached, while the announcement stands. */
  reachedAtMs?: number;
  /** When the terms were last set; the newer rule wins a conflict. */
  updatedMs?: number;
  createdMs: number;
  /** The group this rule comes from; absent for a device's own rule. A device
   *  holds one rule per group that names it. */
  groupId?: string;
  /** Charge the group's total usage instead of this device's own. */
  sharedAllowance?: boolean;
  /** Hold the device once this long has passed (max one day). */
  countdownMs?: number;
  /** The countdown's own clock, so it can sit beside a monthly allowance whose
   *  cycle keeps rolling. */
  countdownStartMs?: number;
  countdownActed?: boolean;
  /** The hours the device may be online. */
  schedule?: Schedule;
  /** When the timetable's current stretch ends, and whether it is a shut one.
   *  Its own boundary, or every nightly close would reset the month's usage. */
  windowEndMs?: number;
  windowBlocked?: boolean;
  /** Like actedThisCycle, for the timetable's current stretch. */
  windowActed?: boolean;
}

export interface MeterTransition {
  /** `reached`: a rule ran out of something. `expired`: that announcement has
   *  stood for METER_ALERT_HOLD_MS and is retired. Pausing is worked out from
   *  the rules separately (see devicePause.ts), not from these events. */
  kind: "reached" | "expired";
  clientKey: string;
  /** Bytes used in the current (or just-ended) cycle. */
  usageBytes: number;
  atMs: number;
  rule: MeterRule;
}

/** How long a "limit reached" announcement stands. The limit itself lasts the
 *  rest of the cycle; the alert history keeps the record. */
export const METER_ALERT_HOLD_MS = 60_000;

/** The longest countdown a rule can have. */
export const MAX_COUNTDOWN_MS = 24 * 3_600_000;

/** What tells rules apart: a device can hold one rule per group plus its own. */
export function ruleKey(rule: Pick<MeterRule, "clientKey" | "groupId">): string {
  return `${rule.groupId ?? "device"}:${rule.clientKey}`;
}

/**
 * A rule as read back from storage. JSON turns Infinity into null, which would
 * make a never-rolling cycle roll on the first poll after a restart. Older
 * countdowns kept their start in `periodStartMs`; that is carried across so the
 * timer isn't restarted.
 */
export function restoredRule(rule: MeterRule): MeterRule {
  const restored =
    rule.countdownMs === undefined || rule.countdownStartMs !== undefined
      ? rule
      : { ...rule, countdownStartMs: rule.periodStartMs, countdownActed: rule.actedThisCycle };
  return Number.isFinite(restored.periodEndMs)
    ? restored
    : { ...restored, periodEndMs: Number.POSITIVE_INFINITY };
}

// ---- Usage ----

/** Bytes this device used this cycle (never negative). */
export function usageBytes(rule: MeterRule): number {
  return (
    Math.max(0, rule.observedRx - rule.anchorRx) + Math.max(0, rule.observedTx - rule.anchorTx)
  );
}

/** Each shared allowance's total across its members, computed fresh each time. */
export function sharedUsageByGroup(rules: readonly MeterRule[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const rule of rules) {
    if (rule.groupId === undefined || !rule.sharedAllowance) continue;
    totals.set(rule.groupId, (totals.get(rule.groupId) ?? 0) + usageBytes(rule));
  }
  return totals;
}

/**
 * Bytes charged against the allowance: the device's own, or its group's total
 * for a shared allowance. Every comparison with `allocationBytes` must use this.
 * `sharedUsage` is required on purpose: leaving it out would silently charge a
 * group member only its own usage.
 */
export function chargedBytes(rule: MeterRule, sharedUsage: ReadonlyMap<string, number>): number {
  const own = usageBytes(rule);
  if (rule.groupId === undefined || !rule.sharedAllowance) return own;
  return sharedUsage.get(rule.groupId) ?? own;
}

// ---- Countdown ----

/** When the countdown began (older rules kept it in periodStartMs). */
export function countdownStartMs(rule: MeterRule): number {
  return rule.countdownStartMs ?? rule.periodStartMs;
}

/** Time left on the countdown, or null when the rule has none. */
export function countdownLeftMs(rule: MeterRule, nowMs: number): number | null {
  if (rule.countdownMs === undefined) return null;
  return Math.max(0, countdownStartMs(rule) + rule.countdownMs - nowMs);
}

// ---- Has it run out? ----

/** The byte allowance is used up. A rule with no allowance (0) never is. */
export function allocationSpent(
  rule: MeterRule,
  sharedUsage: ReadonlyMap<string, number>,
): boolean {
  if (rule.allocationBytes <= 0) return false;
  return chargedBytes(rule, sharedUsage) >= rule.allocationBytes;
}

export function countdownSpent(rule: MeterRule, nowMs: number): boolean {
  return rule.countdownMs !== undefined && (countdownLeftMs(rule, nowMs) ?? 0) <= 0;
}

/** The timetable is in a shut stretch. Read from the rule (set at each turnover)
 *  so every caller agrees until the next one. */
export function windowShut(rule: MeterRule): boolean {
  return rule.windowBlocked === true;
}

/** Any of the three measures has run out. */
export function ruleSpent(
  rule: MeterRule,
  nowMs: number,
  sharedUsage: ReadonlyMap<string, number>,
): boolean {
  return allocationSpent(rule, sharedUsage) || countdownSpent(rule, nowMs) || windowShut(rule);
}

/**
 * The rule is holding its device off the network. Based on the latches, not
 * the measures: a device unpaused by hand must stay unpaused, and the device
 * is only free when all three measures have let go.
 */
export function ruleHoldsDevice(rule: MeterRule): boolean {
  return rule.actedThisCycle || rule.countdownActed === true || windowShut(rule);
}

// ---- Announcements ----

/** The announcement belongs to the group, not the device: a shared allowance
 *  runs out once for everyone, and a group countdown ends on one clock. */
export function announcesAsGroup(rule: MeterRule): boolean {
  return (
    rule.groupId !== undefined && (rule.sharedAllowance === true || rule.countdownMs !== undefined)
  );
}

/** The key an announcement is filed under: the group or the device. */
export function announcementSubject(rule: MeterRule): string {
  return announcesAsGroup(rule) ? `group:${rule.groupId}` : rule.clientKey;
}
