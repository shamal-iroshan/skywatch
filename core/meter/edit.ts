// Creating, editing, restarting and re-keying rules.

import { scheduleActive, scheduleSegment, type Schedule } from "../schedule";
import { cycleStartMs, periodBounds, type MeterCycle } from "./cycles";
import { announcementSubject, MAX_COUNTDOWN_MS, ruleKey, usageBytes, type MeterRule } from "./rule";

/** The terms of a new or edited rule. `lifetimeRx/Tx` are the counter now, so a
 *  new rule measures from today, not from whatever the device already used. */
export interface MeterRuleTerms {
  clientKey: string;
  allocationBytes: number;
  autoPause?: boolean;
  cycle: MeterCycle;
  lifetimeRx: number;
  lifetimeTx: number;
  nowMs: number;
  /** Set for a group's rule; absent for the device's own. */
  groupId?: string;
  sharedAllowance?: boolean;
  /** A countdown beside the allowance, clamped to a day. */
  countdownMs?: number;
  /** Allowed hours, beside the other two measures. */
  schedule?: Schedule;
}

/** Looks up the identity a device answers to now, following merges. */
export interface IdentityResolver {
  resolveKey: (key: string) => string;
}

/** Whether a reconciled list differs from the original. Checks length first,
 *  because these lists can shrink and an index-only check would miss it. */
export function listChanged<T>(next: readonly T[], previous: readonly T[]): boolean {
  return next.length !== previous.length || next.some((item, index) => item !== previous[index]);
}

/**
 * Move rules onto the identity their device answers to now (after the router
 * reissued its id). If two rules land on the same key, the most recently set
 * one wins. Nothing is dropped: a device missing from a poll is away, not gone.
 */
export function resolveRuleKeys(
  rules: readonly MeterRule[],
  resolver: IdentityResolver,
): MeterRule[] {
  const kept = new Map<string, MeterRule>();
  for (const rule of rules) {
    const clientKey = resolver.resolveKey(rule.clientKey);
    const moved = clientKey === rule.clientKey ? rule : { ...rule, clientKey };
    const held = kept.get(ruleKey(moved));
    if (held && (held.updatedMs ?? 0) >= (rule.updatedMs ?? 0)) continue;
    kept.set(ruleKey(moved), moved);
  }
  return [...kept.values()];
}

/** Timetable fields for a rule set now, so the first stretch applies at once
 *  rather than at the next turnover. */
function openingWindow(
  schedule: Schedule | undefined,
  nowMs: number,
): Pick<MeterRule, "schedule" | "windowEndMs" | "windowBlocked" | "windowActed"> {
  if (!scheduleActive(schedule)) return {};
  const segment = scheduleSegment(schedule, nowMs);
  return {
    schedule,
    windowEndMs: segment.endMs,
    windowBlocked: segment.blocked,
    windowActed: false,
  };
}

/** Countdown as stored: whole milliseconds, 1 ms to one day. */
function normalizedTerms<T extends MeterRuleTerms>(terms: T): T {
  if (terms.countdownMs === undefined) return terms;
  return {
    ...terms,
    countdownMs: Math.min(MAX_COUNTDOWN_MS, Math.max(1, Math.round(terms.countdownMs))),
  };
}

export function createRule(input: MeterRuleTerms): MeterRule {
  const terms = normalizedTerms(input);
  const bounds = periodBounds(terms.cycle, terms.nowMs);
  return {
    clientKey: terms.clientKey,
    allocationBytes: terms.allocationBytes,
    autoPause: terms.autoPause ?? true,
    cycle: terms.cycle,
    anchorRx: terms.lifetimeRx,
    anchorTx: terms.lifetimeTx,
    observedRx: terms.lifetimeRx,
    observedTx: terms.lifetimeTx,
    periodStartMs: cycleStartMs(terms.cycle, bounds, terms.nowMs),
    periodEndMs: bounds.endMs,
    actedThisCycle: false,
    updatedMs: terms.nowMs,
    createdMs: terms.nowMs,
    ...(terms.groupId === undefined ? {} : { groupId: terms.groupId }),
    ...(terms.sharedAllowance ? { sharedAllowance: true } : {}),
    ...(terms.countdownMs === undefined
      ? {}
      : { countdownMs: terms.countdownMs, countdownStartMs: terms.nowMs, countdownActed: false }),
    ...openingWindow(terms.schedule, terms.nowMs),
  };
}

/**
 * Apply new terms to a rule (or create it). Usage so far is kept; a changed
 * cycle only moves the boundaries. `chargedBytes` is what the new allowance is
 * judged against; pass it for a shared-allowance member or it re-arms while
 * the group is still over.
 */
export function upsertRule(
  existing: MeterRule | undefined,
  input: MeterRuleTerms & { chargedBytes?: number },
): MeterRule {
  const terms = normalizedTerms(input);
  if (!existing) return createRule(terms);
  const movesBoundaries = JSON.stringify(existing.cycle) !== JSON.stringify(terms.cycle);
  const bounds = movesBoundaries ? periodBounds(terms.cycle, terms.nowMs) : null;
  // Saving a countdown (even the same length) starts it again from now: that is
  // how a user restarts a timer that already ran out.
  const reTimed = terms.countdownMs !== undefined;
  // A changed timetable starts from its own current stretch.
  const reTimetabled =
    JSON.stringify(existing.schedule ?? null) !== JSON.stringify(terms.schedule ?? null);
  const rule: MeterRule = {
    ...existing,
    allocationBytes: terms.allocationBytes,
    autoPause: terms.autoPause ?? existing.autoPause,
    cycle: terms.cycle,
    updatedMs: terms.nowMs,
    ...(bounds
      ? { periodStartMs: cycleStartMs(terms.cycle, bounds, terms.nowMs), periodEndMs: bounds.endMs }
      : {}),
    groupId: terms.groupId,
    sharedAllowance: terms.sharedAllowance ? true : undefined,
    ...(reTimed
      ? { countdownMs: terms.countdownMs, countdownStartMs: terms.nowMs, countdownActed: false }
      : { countdownMs: undefined, countdownStartMs: undefined, countdownActed: undefined }),
    ...(reTimetabled
      ? {
          schedule: undefined,
          windowEndMs: undefined,
          windowBlocked: undefined,
          windowActed: undefined,
          ...openingWindow(terms.schedule, terms.nowMs),
        }
      : {}),
  };
  // Moving between device and group changes where the announcement is filed;
  // the caller clears the old one, so don't carry its stamp across.
  if (announcementSubject(rule) !== announcementSubject(existing)) rule.reachedAtMs = undefined;
  // An allowance raised above what's been used arms again. (A countdown was just
  // restarted above; a timetable can't be opened by editing.)
  if ((input.chargedBytes ?? usageBytes(rule)) < rule.allocationBytes)
    return { ...rule, actedThisCycle: false };
  return rule;
}

/**
 * Start a rule's allowance and countdown over from now: the top-up for a cycle
 * that never rolls, or the fix for a limit set too low. The timetable is not
 * reset; restarting must not be a way to open hours the rule keeps shut.
 */
export function restartCycle(rule: MeterRule, nowMs: number): MeterRule {
  const bounds = periodBounds(rule.cycle, nowMs);
  return {
    ...rule,
    anchorRx: rule.observedRx,
    anchorTx: rule.observedTx,
    periodStartMs: cycleStartMs(rule.cycle, bounds, nowMs),
    periodEndMs: bounds.endMs,
    actedThisCycle: false,
    // Otherwise every surface keeps saying the limit is reached.
    reachedAtMs: undefined,
    ...(rule.countdownMs === undefined ? {} : { countdownStartMs: nowMs, countdownActed: false }),
    ...openingWindow(rule.schedule, nowMs),
  };
}
