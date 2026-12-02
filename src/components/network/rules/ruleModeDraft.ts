// Which of the three things a rule measures (a data limit, a timetable or a
// countdown), shared by both rule forms so a save reads the mode the same way.

import { useState } from "react";
import type { TFunction } from "i18next";
import type { MeterCycle } from "@core/dataMeter";
import type { Schedule } from "@core/schedule";
import type { AllowanceDraft } from "./allowanceDraft";
import type { ScheduleDraft } from "./scheduleTerms";

/** What a rule measures, as three things to choose between rather than an
 *  allowance with extras bolted on. Each shows only its own fields. */
export type RuleMode = "limit" | "timer" | "schedule";

/** What auto-pause does as it is currently set. */
export function autoPauseDetail(
  on: boolean,
  mode: RuleMode,
  several: boolean,
  t: TFunction,
): string {
  if (!on) return t("rules.autoPauseOff");
  if (mode === "timer")
    return several ? t("rules.autoPauseTimerSeveral") : t("rules.autoPauseTimerOne");
  if (mode === "schedule")
    return several ? t("rules.autoPauseScheduleSeveral") : t("rules.autoPauseScheduleOne");
  return several ? t("rules.autoPauseLimitSeveral") : t("rules.autoPauseLimitOne");
}

export interface RuleModeDraft {
  mode: RuleMode;
  chooseMode: (next: RuleMode) => void;
  /** Only a schedule offers an allowance beside it, and it opens off: those
   *  hours are usually unrestricted, and a cap is the exception someone adds. */
  capping: boolean;
  setCapping: (next: boolean) => void;
  /** A schedule's allowance is opt-in; a plain limit always carries one. */
  capBytes: number;
  /** Whether the rule divides an allowance at all. */
  carriesAllowance: boolean;
  /** Whether the rule as set would hold anything at all — a rule has to
   *  measure something, and a timetable counts the same as a byte figure. */
  measuresSomething: boolean;
}

/** Which of the three things a rule measures, and what switching between them
 *  changes. Shared by both forms so either save reads the mode the same way. */
export function useRuleModeDraft(
  stored: { countdownMs?: number; schedule?: Schedule; allocationBytes?: number } | undefined,
  allowance: AllowanceDraft,
  timetable: ScheduleDraft,
): RuleModeDraft {
  const [mode, setMode] = useState<RuleMode>(
    stored?.countdownMs !== undefined
      ? "timer"
      : stored?.schedule && stored.schedule.windows.length > 0
        ? "schedule"
        : "limit",
  );
  const [capping, setCapping] = useState(mode === "schedule" && (stored?.allocationBytes ?? 0) > 0);
  const chooseMode = (next: RuleMode) => {
    setMode(next);
    // The draft writes a countdown on a cycle that does not roll, so its own flag
    // has to follow the mode rather than be read back from it.
    allowance.setTimer(next === "timer");
    // A schedule with no window is a mode that looks like it did nothing, so the
    // first one is opened rather than asked for.
    if (next === "schedule" && timetable.windows.length === 0) timetable.addWindow();
  };
  const capBytes =
    mode === "schedule" ? (capping ? allowance.allocationBytes : 0) : allowance.allocationBytes;
  const carriesAllowance = mode === "limit" || (mode === "schedule" && capping);
  const measuresSomething =
    mode === "timer"
      ? (allowance.countdownMs ?? 0) > 0
      : mode === "schedule"
        ? timetable.schedule !== null
        : capBytes > 0;
  return { mode, chooseMode, capping, setCapping, capBytes, carriesAllowance, measuresSomething };
}

/** The rule as it is written down. Measures the mode does not use are dropped,
 *  so a rule is never enforced on hours the form no longer shows. */
export function ruleTerms(
  rules: RuleModeDraft,
  allowance: AllowanceDraft,
  timetable: ScheduleDraft,
): {
  allocationBytes: number;
  autoPause: boolean;
  cycle: MeterCycle;
  countdownMs?: number;
  schedule?: Schedule;
} {
  return {
    // A rule keeping only a schedule carries no allowance, and the recorder
    // reads nothing as no cap rather than a cap of nothing.
    allocationBytes: rules.mode === "timer" ? 0 : rules.capBytes,
    autoPause: allowance.autoPause,
    cycle: allowance.cycle,
    ...(rules.mode === "timer" && allowance.countdownMs !== undefined
      ? { countdownMs: allowance.countdownMs }
      : {}),
    ...(rules.mode === "schedule" && timetable.schedule ? { schedule: timetable.schedule } : {}),
  };
}
