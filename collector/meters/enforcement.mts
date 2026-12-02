// Checking allowances and pausing devices. Runs on every client poll (200 ms),
// so the cheap checks come before anything that asks the host.

import { collapseGroupAnnouncements } from "../../core/dataMeter.ts";
import { blocksLanded, pausesOwed, releasedByHand, releasesOwed } from "../../core/devicePause.ts";
import { PAUSE_RETRY_MS } from "../config.mts";
import { clientTotals, deviceGroups, meters } from "../recording/stores.mts";
import { meterDeviceName, recordMeterAnnouncement, retireProjectedOut } from "./announcements.mts";
import { accountSignedIn, getDevicePauser } from "./host.mts";

/** Whether the router says each device is blocked, as of the last client poll.
 *  A device it didn't list is absent ("not known"), not false. */
let blockedByClientKey: ReadonlyMap<string, boolean> = new Map();

export function setRouterBlocks(blocked: ReadonlyMap<string, boolean>): void {
  blockedByClientKey = blocked;
}

/**
 * Check every rule against the counters the last poll folded in. Runs even when
 * the router didn't answer: cycles roll over on the clock, so a rule for an
 * absent device still lets go when its month ends.
 */
export function runMeters(): void {
  const lifetimes = clientTotals.lifetimes();
  const resolver = { resolveKey: (key: string) => clientTotals.resolveKey(key) };
  const groupsBefore = deviceGroups.all();
  meters.resolve(resolver);
  deviceGroups.resolve(resolver);
  retireProjectedOut(meters.project(deviceGroups.all(), lifetimes, Date.now()), groupsBefore);
  // Until a block is known to have landed, "not blocked" can't be told apart
  // from "the roster hasn't caught up yet", so note landings first.
  for (const clientKey of blocksLanded(meters.pauses(), blockedByClientKey))
    meters.noteBlockLanded(clientKey, Date.now());
  // Someone unblocked the device by hand. Recorded as an override, or the next
  // poll would pause it straight back.
  for (const clientKey of releasedByHand(meters.pauses(), blockedByClientKey))
    meters.noteReleasedByHand(clientKey, Date.now());
  const transitions = meters.observe(lifetimes, Date.now());
  for (const transition of collapseGroupAnnouncements(transitions))
    recordMeterAnnouncement(transition);
  settleDeviceBlocks();
}

/**
 * Make the router match the rules: a device some rule holds is blocked, one no
 * rule holds is free. Because it compares state instead of reacting to events,
 * every way a rule can end (rolled over, edited, deleted, group emptied) is
 * settled here.
 */
function settleDeviceBlocks(): void {
  const nowMs = Date.now();
  const rules = meters.all();
  // An override lasts only while the rules behind it still hold.
  meters.settleOverrides();
  const owedPause = pausesOwed(rules, meters.pauses(), nowMs, PAUSE_RETRY_MS);
  const owedRelease = releasesOwed(rules, meters.pauses(), nowMs, PAUSE_RETRY_MS);
  if (owedPause.length === 0 && owedRelease.length === 0) return;

  // Reading the account session decrypts a keychain file, so only now.
  if (!accountSignedIn()) {
    const reason = "No Starlink account connected";
    for (const clientKey of owedPause) {
      meters.noteAttempt(clientKey, "pause", nowMs);
      meters.notePauseState(clientKey, "failed", nowMs, reason);
    }
    // A device left blocked stays recorded as held, so it is freed later.
    for (const clientKey of owedRelease) {
      meters.noteAttempt(clientKey, "release", nowMs);
      meters.notePauseState(clientKey, "applied", nowMs, reason);
    }
    return;
  }
  for (const clientKey of owedPause) {
    meters.notePauseState(clientKey, "pending", nowMs);
    void sendMeterPause(clientKey, true, nowMs);
  }
  for (const clientKey of owedRelease) void sendMeterPause(clientKey, false, nowMs);
}

async function sendMeterPause(clientKey: string, blocking: boolean, atMs: number): Promise<void> {
  const pauser = getDevicePauser();
  const clientId = Number(clientKey);
  if (!pauser || !Number.isInteger(clientId)) {
    const reason = pauser
      ? "this device has no router id to pause by"
      : "this host cannot pause a device";
    if (blocking) meters.notePauseState(clientKey, "failed", atMs, reason);
    return;
  }
  const name = meterDeviceName(clientKey);
  // Stamped before the write: this runs every 200 ms and would otherwise send
  // the same write again on every tick until the first one returned.
  meters.noteAttempt(clientKey, blocking ? "pause" : "release", Date.now());
  try {
    await pauser(clientId, blocking);
    meters.notePauseState(clientKey, blocking ? "applied" : "none", Date.now());
    console.log(`[historian] ${blocking ? "paused" : "released"} ${name}`);
  } catch (error) {
    const reason = (error as Error).message;
    console.warn(`[historian] meter pause for ${name}: ${reason}`);
    // A failed release leaves the device blocked, so it stays "applied".
    meters.notePauseState(clientKey, blocking ? "failed" : "applied", Date.now(), reason);
  }
}
