// Per-device data allowances: deciding when a device has used its share and
// what to announce. Decisions only: no clock, storage or router. Both the
// recorder and the UI import from here; the code lives in core/meter/:
//
//   meter/rule.ts      the rule, its usage and "has it run out?" questions
//   meter/cycles.ts    when an allowance starts over
//   meter/evaluate.ts  checking every rule on each poll
//   meter/edit.ts      creating, editing, restarting and re-keying rules
//   meter/format.ts    how allowances and timers are written

export { cycleFromParams, periodBounds, type MeterCycle } from "./meter/cycles";
export { formatAllowance, formatDuration, splitDuration } from "./meter/format";
export {
  allocationSpent,
  announcementSubject,
  announcesAsGroup,
  chargedBytes,
  countdownLeftMs,
  countdownSpent,
  countdownStartMs,
  MAX_COUNTDOWN_MS,
  METER_ALERT_HOLD_MS,
  restoredRule,
  ruleHoldsDevice,
  ruleKey,
  ruleSpent,
  sharedUsageByGroup,
  usageBytes,
  windowShut,
  type MeterReading,
  type MeterRule,
  type MeterTransition,
} from "./meter/rule";
export { collapseGroupAnnouncements, evaluateMeters } from "./meter/evaluate";
export {
  createRule,
  listChanged,
  resolveRuleKeys,
  restartCycle,
  upsertRule,
  type IdentityResolver,
  type MeterRuleTerms,
} from "./meter/edit";
