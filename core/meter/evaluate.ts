// One poll's worth of rule checking: fold in the counters, roll cycles and
// timetables, latch whatever ran out, and report what to announce.
//
// Pure: no clock, storage or router. Rules carry all their state and the caller
// saves what comes back.

import { scheduleActive, scheduleSegment } from "../schedule";
import { cycleStartMs, periodBounds } from "./cycles";
import {
  allocationSpent,
  announcementSubject,
  announcesAsGroup,
  chargedBytes,
  countdownSpent,
  METER_ALERT_HOLD_MS,
  sharedUsageByGroup,
  windowShut,
  type MeterReading,
  type MeterRule,
  type MeterTransition,
} from "./rule";

/** Fold in the latest counter and turn over a timetable stretch or cycle that
 *  has ended. A device with no reading is away; its frozen counter still rolls. */
function rollRule(current: MeterRule, reading: MeterReading | undefined, nowMs: number): MeterRule {
  let rule = { ...current };
  if (reading) {
    rule.observedRx = reading.lifetimeRx;
    rule.observedTx = reading.lifetimeTx;
  }
  if (scheduleActive(rule.schedule) && nowMs >= (rule.windowEndMs ?? 0)) {
    const segment = scheduleSegment(rule.schedule, nowMs);
    rule = {
      ...rule,
      windowEndMs: segment.endMs,
      windowBlocked: segment.blocked,
      windowActed: false,
    };
  }
  if (nowMs >= rule.periodEndMs) {
    const bounds = periodBounds(rule.cycle, nowMs);
    rule = {
      ...rule,
      anchorRx: rule.observedRx,
      anchorTx: rule.observedTx,
      periodStartMs: cycleStartMs(rule.cycle, bounds, nowMs),
      periodEndMs: bounds.endMs,
      actedThisCycle: false,
    };
  }
  return rule;
}

/** Latch whatever ran out and record announcements. At most one "reached" per
 *  rule; a timetable closing latches silently (it's the rule working, nightly). */
function latchRule(
  current: MeterRule,
  sharedUsage: ReadonlyMap<string, number>,
  nowMs: number,
  transitions: MeterTransition[],
): MeterRule {
  let rule = current;
  const charged = chargedBytes(rule, sharedUsage);
  // Only the allowance and countdown latches announce. A shut window must not
  // count as "already announced": traffic can still flow (watch-only, or a
  // pause that never landed) and spend the allowance.
  let announced = rule.actedThisCycle || rule.countdownActed === true;
  const reach = () => {
    if (announced) return;
    announced = true;
    rule = { ...rule, reachedAtMs: nowMs };
    transitions.push({
      kind: "reached",
      clientKey: rule.clientKey,
      usageBytes: charged,
      atMs: nowMs,
      rule,
    });
  };

  if (!rule.actedThisCycle && allocationSpent(rule, sharedUsage)) {
    rule = { ...rule, actedThisCycle: true };
    reach();
  }
  if (rule.countdownActed !== true && countdownSpent(rule, nowMs)) {
    rule = { ...rule, countdownActed: true };
    reach();
  }
  if (windowShut(rule) && rule.windowActed !== true) rule = { ...rule, windowActed: true };

  // Retire by the stamp, so watch-only rules and failed pauses stop announcing too.
  if (rule.reachedAtMs !== undefined && nowMs - rule.reachedAtMs >= METER_ALERT_HOLD_MS) {
    rule = { ...rule, reachedAtMs: undefined };
    transitions.push({
      kind: "expired",
      clientKey: rule.clientKey,
      usageBytes: charged,
      atMs: nowMs,
      rule,
    });
  }
  return rule;
}

/**
 * Fold one poll's readings into every rule and report what crossed. Every rule
 * is rolled before any is tested, or a shared allowance would be judged on a
 * sum still holding another member's last-cycle usage.
 *
 * Nothing here decides pausing; that is asked of the resulting rules.
 */
export function evaluateMeters(
  rules: readonly MeterRule[],
  readings: readonly MeterReading[],
  nowMs: number,
): { rules: MeterRule[]; transitions: MeterTransition[] } {
  const byKey = new Map(readings.map((reading) => [reading.clientKey, reading]));
  const rolled = rules.map((rule) => rollRule(rule, byKey.get(rule.clientKey), nowMs));
  const sharedUsage = sharedUsageByGroup(rolled);
  const transitions: MeterTransition[] = [];
  const next = rolled.map((rule) => latchRule(rule, sharedUsage, nowMs, transitions));
  return { rules: next, transitions };
}

/** Group members that crossed together are announced once, by the first. */
export function collapseGroupAnnouncements(
  transitions: readonly MeterTransition[],
): MeterTransition[] {
  const seen = new Set<string>();
  return transitions.filter((transition) => {
    if (!announcesAsGroup(transition.rule)) return true;
    const key = `${announcementSubject(transition.rule)}:${transition.kind}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
