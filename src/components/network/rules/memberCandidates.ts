// The devices a rule can cover, for the picker in the rule forms.

import type { TFunction } from "i18next";
import { usageKey, type ClientUsageTotal } from "@core/clientUsage";
import { clientHasCounters, type WifiClientJson } from "@core/dishClient";
import { displayName } from "../networkFormat";

export interface MemberCandidate {
  clientKey: string;
  name: string;
  /** For the device-type icon and vendor line a picker row shows, same as the
   *  Network tab draws them. */
  macAddress: string;
  /** Whether the router is reporting this device right now. A tag on the row and
   *  the band it sorts into, never a condition on being pickable: a rule on an
   *  absent device still rolls its cycle and still releases its pause. */
  active: boolean;
  lastSeenMs: number;
  /** False where the router keeps no byte counters for the device, which on
   *  current firmware is every wired one. Its hours can still be ruled; only an
   *  allowance has nothing to measure. Absent means counted, so a caller that
   *  cannot tell warns about nothing. */
  hasCounters?: boolean;
}

/** Devices in the order a picker holds them still: active first, then by name.
 *  Ordering by traffic or last seen re-sorts the list under the cursor. */
export function orderedCandidates(candidates: readonly MemberCandidate[]): MemberCandidate[] {
  return [...candidates].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (!a.active && a.lastSeenMs !== b.lastSeenMs) return b.lastSeenMs - a.lastSeenMs;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Every device a rule could cover: the recorder's usage records (which know
 * devices that are away) merged with the live roster (which knows devices with
 * nothing counted yet). Keys go through `resolveKey` so a merged device appears
 * once, under its current identity.
 */
export function buildMeterCandidates(
  totals: readonly ClientUsageTotal[],
  liveDevices: readonly WifiClientJson[],
  resolveKey: (key: string) => string,
  t: TFunction,
): MemberCandidate[] {
  const byKey = new Map<string, MemberCandidate>();
  for (const total of totals) {
    const clientKey = resolveKey(usageKey(total.clientId, total.macAddress));
    byKey.set(clientKey, {
      clientKey,
      name: total.name?.trim() || total.macAddress,
      macAddress: total.macAddress,
      active: false,
      lastSeenMs: total.lastSeenMs,
    });
  }
  for (const client of liveDevices) {
    const clientKey = resolveKey(usageKey(client.clientId, client.macAddress));
    const held = byKey.get(clientKey);
    byKey.set(clientKey, {
      clientKey,
      name: displayName(client, t),
      macAddress: client.macAddress ?? held?.macAddress ?? "",
      active: true,
      lastSeenMs: held?.lastSeenMs ?? 0,
      hasCounters: clientHasCounters(client),
    });
  }
  return [...byKey.values()];
}
