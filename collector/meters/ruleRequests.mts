// Turning API requests into rules and groups, and rules into what the UI shows.

import {
  chargedBytes,
  cycleFromParams,
  MAX_COUNTDOWN_MS,
  ruleHoldsDevice,
  ruleSpent,
  sharedUsageByGroup,
  usageBytes,
  type MeterCycle,
  type MeterRule,
} from "../../core/dataMeter.ts";
import type { PauseState } from "../../core/devicePause.ts";
import type { DeviceGroup, GroupAllowanceMode } from "../../core/deviceGroup.ts";
import { parseScheduleParam, type Schedule } from "../../core/schedule.ts";
import { clientTotals, deviceGroups, meters } from "../recording/stores.mts";
import { meterDeviceName } from "./announcements.mts";

/** A rule as the UI draws it. Matches `MeterRuleView` in src/hooks/useDataMeter.ts. */
export type MeterRuleView = MeterRule & {
  /** What the rule is judged against: the group's total for a shared allowance. */
  usageBytes: number;
  /** What this one device used. */
  ownUsageBytes: number;
  deviceName: string;
  reached: boolean;
  pauseState: PauseState;
  holding: boolean;
  pauseError?: string;
  groupName?: string;
};

export function ruleView(
  rule: MeterRule,
  sharedUsage: ReadonlyMap<string, number> = sharedUsageByGroup(meters.all()),
): MeterRuleView {
  const group = rule.groupId === undefined ? undefined : deviceGroups.find(rule.groupId);
  const pause = meters.pauses().get(rule.clientKey);
  return {
    ...rule,
    usageBytes: chargedBytes(rule, sharedUsage),
    ownUsageBytes: usageBytes(rule),
    // Decided here, where the group total and the countdown clock both live.
    reached: ruleSpent(rule, Date.now(), sharedUsage),
    pauseState: pause?.state ?? "none",
    holding: ruleHoldsDevice(rule),
    ...(pause?.error === undefined ? {} : { pauseError: pause.error }),
    deviceName: meterDeviceName(rule.clientKey),
    // A group down to one device covers only that device: no group name.
    ...(group && group.memberKeys.length > 1 ? { groupName: group.name } : {}),
  };
}

interface AllowanceTerms {
  cycle: MeterCycle;
  allocationBytes: number;
  autoPause: boolean;
  countdownMs?: number;
  schedule?: Schedule;
}

/** A countdown in ms, capped at a day; null when absent or not a positive number. */
function countdownFromParams(params: URLSearchParams): number | null {
  const raw = params.get("countdown");
  if (raw === null || raw.trim() === "") return null;
  const countdownMs = Number(raw);
  if (!Number.isFinite(countdownMs) || countdownMs <= 0) return null;
  return Math.min(MAX_COUNTDOWN_MS, countdownMs);
}

/**
 * The terms shared by device rules and groups, or null when invalid. A rule
 * needs a data allowance unless it has a countdown or a schedule (those measure
 * time instead).
 */
function allowanceTermsFromParams(params: URLSearchParams): AllowanceTerms | null {
  const cycle = cycleFromParams(params, Date.now());
  if (!cycle) return null;
  const allocationBytes = Number(params.get("allocation"));
  const countdownMs = countdownFromParams(params);
  const schedule = parseScheduleParam(params.get("schedule"));
  const hasAllowance = Number.isFinite(allocationBytes) && allocationBytes > 0;
  if (countdownMs === null && schedule === null && !hasAllowance) return null;
  return {
    cycle,
    allocationBytes: Number.isFinite(allocationBytes) ? Math.max(0, allocationBytes) : 0,
    autoPause: params.get("autoPause") !== "0",
    ...(countdownMs === null ? {} : { countdownMs }),
    ...(schedule === null ? {} : { schedule }),
  };
}

/** Create or replace a device's own rule. */
export function upsertMeterFrom(clientKey: string, params: URLSearchParams): MeterRule | null {
  const terms = allowanceTermsFromParams(params);
  if (!terms) return null;
  const counters = clientTotals.lifetimes().find((entry) => entry.clientKey === clientKey);
  return meters.upsert({
    clientKey,
    ...terms,
    lifetimeRx: counters?.lifetimeRx ?? 0,
    lifetimeTx: counters?.lifetimeTx ?? 0,
    nowMs: Date.now(),
  });
}

/** Create or replace a group allowance. */
export function upsertGroupFrom(params: URLSearchParams): DeviceGroup | null {
  const name = params.get("name")?.trim();
  const memberKeys = (params.get("members") ?? "")
    .split(",")
    .map((key) => key.trim())
    .filter((key) => key !== "");
  if (!name || memberKeys.length === 0) return null;
  const terms = allowanceTermsFromParams(params);
  if (!terms) return null;
  // Same default as the form, so a request without a mode means the same thing.
  const mode: GroupAllowanceMode = params.get("mode") === "pooled" ? "pooled" : "perMember";
  return deviceGroups.upsert({
    groupId: params.get("group") ?? undefined,
    name,
    memberKeys,
    mode,
    ...terms,
    nowMs: Date.now(),
  });
}
