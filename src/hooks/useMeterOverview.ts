// Every data-limit rule at once, shared by all components through one poll:
// the per-device marks in the network list, the rules whose limit was just
// reached (for alerts), and whether pausing is possible at all. Polled only
// while something is subscribed.

import { useSyncExternalStore } from "react";
import { announcementSubject } from "@core/dataMeter";
import {
  meterIndicatorForDevice,
  type MeterIndicator,
} from "../components/network/rules/meterIndicator";
import { fetchRules, type MeterRuleView } from "../lib/meterApi";

const REFRESH_MS = 10_000;

let indicators = new Map<string, MeterIndicator>();
let tripped: MeterRuleView[] = [];
let enforceable = false;
const listeners = new Set<() => void>();
let timerId: number | null = null;

/** A device's strongest mark across all the rules naming it. */
function indicatorsByDevice(rules: readonly MeterRuleView[]): Map<string, MeterIndicator> {
  const byDevice = new Map<string, MeterRuleView[]>();
  for (const rule of rules) {
    const held = byDevice.get(rule.clientKey);
    if (held) held.push(rule);
    else byDevice.set(rule.clientKey, [rule]);
  }
  const marks = new Map<string, MeterIndicator>();
  for (const [clientKey, forDevice] of byDevice) {
    const mark = meterIndicatorForDevice(forDevice);
    if (mark !== null) marks.set(clientKey, mark);
  }
  return marks;
}

/** Rules whose limit-reached announcement stands (the recorder's stamp decides
 *  when it retires), one per announcement: a group crosses once. */
function announcingRules(rules: readonly MeterRuleView[]): MeterRuleView[] {
  const seen = new Set<string>();
  return rules.filter((rule) => {
    if (rule.reachedAtMs === undefined) return false;
    const subject = announcementSubject(rule);
    if (seen.has(subject)) return false;
    seen.add(subject);
    return true;
  });
}

const indicatorSignature = (marks: Map<string, MeterIndicator>) =>
  [...marks].map(([key, mark]) => `${key}:${mark}`).join();

const trippedSignature = (rules: readonly MeterRuleView[], canPause: boolean) =>
  rules
    .map(
      (rule) =>
        `${announcementSubject(rule)}:${rule.allocationBytes}:${rule.countdownMs}:${rule.deviceName}:${rule.groupName}:${canPause}`,
    )
    .join();

/** Fetch and publish; listeners are told only when something they show changed. */
async function load(): Promise<void> {
  try {
    const reply = await fetchRules();
    if (listeners.size === 0) return;
    const nextIndicators = indicatorsByDevice(reply.rules);
    const nextTripped = announcingRules(reply.rules);
    const indicatorsMoved = indicatorSignature(nextIndicators) !== indicatorSignature(indicators);
    const trippedMoved =
      trippedSignature(nextTripped, reply.pauseEnforceable) !==
      trippedSignature(tripped, enforceable);
    if (!indicatorsMoved && !trippedMoved) return;
    if (indicatorsMoved) indicators = nextIndicators;
    if (trippedMoved) {
      tripped = nextTripped;
      enforceable = reply.pauseEnforceable;
    }
    for (const listener of listeners) listener();
  } catch {
    // The panels report a silent recorder themselves.
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timerId === null) {
    void load();
    timerId = window.setInterval(() => void load(), REFRESH_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    indicators = new Map();
    tripped = [];
    enforceable = false;
  };
}

/** Fetch now, after a change made outside these hooks (e.g. a group edit). */
export async function refreshMeterIndicators(): Promise<void> {
  await load();
}

/** Whether the recorder can actually pause a device. */
export function useMetersEnforceable(): boolean {
  return useSyncExternalStore(subscribe, () => enforceable);
}

/** Each metered device's mark for the network list. */
export function useMeterIndicators(): Map<string, MeterIndicator> {
  return useSyncExternalStore(subscribe, () => indicators);
}

/** Rules whose limit was just reached, for the alerts. */
export function useTrippedMeters(): MeterRuleView[] {
  return useSyncExternalStore(subscribe, () => tripped);
}
