// "Data limit reached" announcements: the alert raised when a rule is spent and
// cleared when it lets go. A shared group allowance announces once for the group.

import type { AlertTransition } from "../../core/alertEngine.ts";
import {
  announcementSubject,
  announcesAsGroup,
  type MeterRule,
  type MeterTransition,
} from "../../core/dataMeter.ts";
import { CONNECT_ACCOUNT_ADVICE, dataLimitAlertSpec } from "../../core/dataMeterAlert.ts";
import type { DeviceGroup } from "../../core/deviceGroup.ts";
import { recordAlertTransitions } from "../recording/alerts.mts";
import { clientTotals, deviceGroups, meters } from "../recording/stores.mts";
import { pauseEnforceable } from "./host.mts";

/** The device's recorded name, or "device <key>" so a message never reads blank. */
export function meterDeviceName(clientKey: string): string {
  return clientTotals.totals(clientKey)[0]?.name?.trim() || `device ${clientKey}`;
}

/**
 * The alert for a rule being reached or cleared. `heldBy` is the rule's group for
 * callers that already removed it from the store: the announcement is keyed to
 * the group, and looking it up afterwards would leave the group's episode open.
 */
function meterAlertTransition(
  rule: MeterRule,
  reached: boolean,
  atMs: number,
  heldBy?: DeviceGroup,
): AlertTransition {
  const group = announcesAsGroup(rule) ? (heldBy ?? deviceGroups.find(rule.groupId!)) : undefined;
  const spec = dataLimitAlertSpec(rule, meterDeviceName(rule.clientKey), {
    advice: rule.autoPause && !pauseEnforceable() ? CONNECT_ACCOUNT_ADVICE : undefined,
    // A group down to one device reads as that device, the same as in the UI.
    groupName: group && group.memberKeys.length > 1 ? group.name : undefined,
  });
  return { kind: reached ? "fired" : "cleared", source: "system", key: spec.key, atMs, spec };
}

export function recordMeterAnnouncement(transition: MeterTransition): void {
  recordAlertTransitions([
    meterAlertTransition(transition.rule, transition.kind === "reached", transition.atMs),
  ]);
}

/**
 * Clear the announcement of a rule that is going away (other rules clear on a
 * later tick, but a removed rule takes its stamp with it). One member leaving a
 * shared allowance clears nothing while other members still announce.
 */
export function retireMeterAlert(
  rule: MeterRule | undefined,
  atMs: number,
  heldBy?: DeviceGroup,
): void {
  if (rule?.reachedAtMs === undefined) return;
  if (announcesAsGroup(rule)) {
    const stillAnnouncing = meters
      .all()
      .some(
        (other) =>
          other.groupId === rule.groupId &&
          other.clientKey !== rule.clientKey &&
          other.reachedAtMs !== undefined,
      );
    if (stillAnnouncing) return;
  }
  recordAlertTransitions([meterAlertTransition(rule, false, atMs, heldBy)]);
}

/**
 * Clear announcements for rules a group projection dropped or moved to the
 * group. `groups` is the set from before the projection, the only place a group
 * whose last member just left can still be found.
 */
export function retireProjectedOut(
  went: { dropped: MeterRule[]; reannounced: MeterRule[] },
  groups: readonly DeviceGroup[],
): void {
  const nowMs = Date.now();
  const heldBy = (rule: MeterRule) => groups.find((group) => group.groupId === rule.groupId);
  for (const rule of [...went.reannounced, ...went.dropped])
    retireMeterAlert(rule, nowMs, heldBy(rule));
}

/** Delete a group and its members' rules. Their blocks are lifted by the next
 *  poll, which finds no rule holding them. */
export function standDownGroup(groupId: string): void {
  const nowMs = Date.now();
  const going = deviceGroups.find(groupId);
  const members = meters.all().filter((rule) => rule.groupId === groupId);
  const announced = members.filter((rule) => rule.reachedAtMs !== undefined);
  const shared = members.some(announcesAsGroup);
  // Rules first (so no member still counts as announcing), the group last (so
  // the announcement can still be named by it).
  meters.removeGroup(groupId);
  for (const rule of shared ? announced.slice(0, 1) : announced)
    retireMeterAlert(rule, nowMs, going);
  deviceGroups.remove(groupId);
}

/** Delete every rule and group, clearing each announcement once. */
export function standDownAllMeterRules(): void {
  const nowMs = Date.now();
  const announced = meters.all().filter((rule) => rule.reachedAtMs !== undefined);
  const groups = deviceGroups.all();
  meters.clear();
  const retired = new Set<string>();
  for (const rule of announced) {
    const subject = announcementSubject(rule);
    if (retired.has(subject)) continue;
    retired.add(subject);
    retireMeterAlert(
      rule,
      nowMs,
      groups.find((group) => group.groupId === rule.groupId),
    );
  }
  deviceGroups.clear();
}
