// The recorder's data-allowance API (/api/clients/meters), as the UI uses it.

import type { MeterCycle, MeterRule } from "@core/dataMeter";
import type { PauseState } from "@core/devicePause";
import { formatScheduleParam, type Schedule } from "@core/schedule";
import { apiRequest } from "./apiHost";

/** A rule as the recorder serves it (see collector/meters/ruleRequests.mts). */
export interface MeterRuleView extends MeterRule {
  /** What the rule is judged against: the group's total for a shared
   *  allowance, otherwise the device's own usage. */
  usageBytes: number;
  /** What this device itself used. */
  ownUsageBytes: number;
  deviceName: string;
  /** The recorder's verdict (it holds the group total and the countdown clock). */
  reached: boolean;
  /** Whether the device is blocked at the router (the device's state, shared by
   *  all its rules). */
  pauseState: PauseState;
  /** Whether this rule is one of the reasons the device is blocked. */
  holding: boolean;
  pauseError?: string;
  /** The group that set this rule, if any. */
  groupName?: string;
}

/** The terms of a device's own rule. */
export interface DeviceRuleTerms {
  allocationBytes: number;
  autoPause: boolean;
  cycle: MeterCycle;
  /** A countdown, alongside or instead of the allowance. */
  countdownMs?: number;
  /** Allowed hours, alongside the allowance. */
  schedule?: Schedule;
}

export interface RulesReply {
  rules: MeterRuleView[];
  /** Whether a pause would actually be sent (needs an account session). */
  pauseEnforceable: boolean;
}

/** A cycle as request parameters. */
export function cycleParams(cycle: MeterCycle): Record<string, string> {
  switch (cycle.kind) {
    case "weekly":
      return { cycle: cycle.kind, weekday: String(cycle.weekday) };
    case "monthly":
    case "billing":
      return { cycle: cycle.kind, day: String(cycle.day) };
    case "custom":
      return { cycle: cycle.kind, days: String(cycle.days), start: String(cycle.startMs) };
    case "daily":
    case "once":
      return { cycle: cycle.kind };
  }
}

function deviceRulePath(clientKey: string, terms: DeviceRuleTerms): string {
  const query = new URLSearchParams({
    client: clientKey,
    allocation: String(Math.round(terms.allocationBytes)),
    autoPause: terms.autoPause ? "1" : "0",
    ...cycleParams(terms.cycle),
    ...(terms.countdownMs === undefined
      ? {}
      : { countdown: String(Math.round(terms.countdownMs)) }),
    ...(terms.schedule === undefined ? {} : { schedule: formatScheduleParam(terms.schedule) }),
  });
  return `/api/clients/meters?${query.toString()}`;
}

const devicePath = (clientKey: string) =>
  `/api/clients/meters?client=${encodeURIComponent(clientKey)}`;

/** Every rule, or one device's. Throws when the recorder doesn't answer. */
export async function fetchRules(clientKey?: string): Promise<RulesReply> {
  const response = await apiRequest(clientKey ? devicePath(clientKey) : "/api/clients/meters");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as Partial<RulesReply>;
  return { rules: body.rules ?? [], pauseEnforceable: body.pauseEnforceable === true };
}

/** Create or replace a device's own rule. Throws if the recorder refuses. */
export async function saveDeviceRule(clientKey: string, terms: DeviceRuleTerms): Promise<void> {
  const response = await apiRequest(deviceRulePath(clientKey, terms), { method: "POST" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/** Delete every rule naming the device (also takes it out of its groups).
 *  Throws if the recorder refuses. */
export async function removeAllDeviceRules(clientKey: string): Promise<void> {
  const response = await apiRequest(devicePath(clientKey), { method: "DELETE" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/** Delete only the device's own rule; its group rules stay. Best-effort. */
export async function removeDeviceRule(clientKey: string): Promise<void> {
  await apiRequest(`${devicePath(clientKey)}&scope=own`, { method: "DELETE" }).catch(() => {});
}

/**
 * Start one rule's cycle over. Named by its group, or by the device for its own
 * rule; never by device alone, which would restart every group the device is
 * in (and so other devices' usage). Best-effort.
 */
export async function restartRule(scope: { groupId?: string; clientKey?: string }): Promise<void> {
  const query = new URLSearchParams(
    scope.groupId === undefined ? { client: scope.clientKey ?? "" } : { group: scope.groupId },
  );
  await apiRequest(`/api/clients/meters/reset?${query.toString()}`, { method: "POST" }).catch(
    () => {},
  );
}

/** Start the leading rule over for the device card, which knows its device and
 *  (for a group rule) the group. Throws if the recorder refuses. */
export async function restartDeviceRule(clientKey: string, groupId?: string): Promise<void> {
  const query = new URLSearchParams(
    groupId === undefined ? { client: clientKey } : { group: groupId, client: clientKey },
  );
  const response = await apiRequest(`/api/clients/meters/reset?${query.toString()}`, {
    method: "POST",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}
