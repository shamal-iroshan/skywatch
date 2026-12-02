// Per-device data usage, by billing month. Shared logic; the recorder adds
// file persistence (collector/stores/clientTotalsStore.mts).
//
// The router only reports each client's byte counters, and those restart at zero
// on every Wi-Fi reconnect. It keeps no history. So, like nlbwmon or ntopng,
// this reads the counters every poll and adds up the increases, treating a
// counter that went backwards as a restart, not negative traffic.
//
// Devices are keyed by the router's `clientId`, not the MAC: the router masks
// MACs to the vendor prefix, so four lights of one brand share one MAC. A
// factory reset reissues clientIds; then a device is re-matched to its old
// record when its MAC is unique (or its captive-portal hash matches). A
// same-vendor group can't be told apart and starts fresh.
//
// Totals are per month, like Starlink bills. A device rolls into a new month the
// first time it is seen in it, so idle devices keep last month's figure. Devices
// unseen for MONTHS_KEPT months are dropped.
//
// Traffic from before the recorder started, or during an outage, is lost; the
// recorder seeds day one from the per-minute history it already holds.

import { monthIndex, startOfMonth } from "./calendar";
import { VERSION, type MonthTotal, type Snapshot, type TotalState } from "./clientTotalsSnapshot";

export { migrateSnapshot, VERSION, type MonthTotal, type Snapshot } from "./clientTotalsSnapshot";
export type { TotalState } from "./clientTotalsSnapshot";

/** One device's usage as the UI shows it. */
export interface ClientTotal {
  /** Undefined only for a seeded bucket not yet matched to a live device. */
  clientId?: number;
  /** Vendor-masked MAC. */
  macAddress: string;
  name?: string;
  ipAddress?: string;
  /** Bytes this month, across every reconnect. */
  rxBytes: number;
  txBytes: number;
  /** Start of the period these totals cover (local), epoch ms. */
  sinceMs: number;
  lastSeenMs: number;
  /** Finished months, oldest first. */
  months?: MonthTotal[];
}

/** One poll's counter reading for one device. */
export interface CounterReading {
  clientId: number | undefined;
  macAddress: string;
  rxBytes: number;
  txBytes: number;
  atMs: number;
  name: string | undefined;
  /** This poll's live keys, from notePoll(). */
  liveKeys: Set<string>;
  captiveClientId?: string;
  /** The recorder's own traffic since the last reading, when this device is
   *  the machine it runs on. */
  selfTraffic?: { receivedBytes: number; sentBytes: number };
  ipAddress?: string;
}

/** A suggested merge: `fromKey` looks like the same device as `toKey`. Only a
 *  suggestion; nothing is merged unless the user confirms. */
export interface MergeCandidate {
  fromKey: string;
  toKey: string;
  /** Why they were paired. */
  reason: "name";
  /** The shared evidence (the name). */
  detail: string;
  /** Whether merging adds the byte totals (false when they cover different months). */
  foldsBytes: boolean;
  /** What the merged device would show, so the prompt can quote it. */
  resultRxBytes: number;
  resultTxBytes: number;
}

/** A record must be unseen this long to be offered as a merge source: a device
 *  that is still reporting is a different device. */
const MERGE_IDLE_AFTER_MS = 10 * 60_000;

/**
 * A gap between readings longer than this means we weren't watching (restart,
 * sleep), so the next reading starts a new baseline instead of counting traffic
 * we didn't see. Recorders polling less often pass a larger value.
 */
export const DEFAULT_MAX_GAP_MS = 15_000;

/**
 * The fastest link the router serves (2.5 Gb/s) in bytes per ms. A restarted
 * counter is counted whole only up to what the link could carry since the last
 * reading; beyond that it's a stale or reordered reply, already counted.
 */
const MAX_BYTES_PER_MS = 312_500;

/** Finished months kept, and how long an absent device is kept. */
export const MONTHS_KEPT = 6;

/** The map key: clientId when known, else the MAC (never collide: MACs have colons). */
function keyOf(clientId: number | undefined, macAddress: string): string {
  return clientId !== undefined ? String(clientId) : macAddress;
}

/** "These two are different devices" holds either way round. */
function pairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

/** Bytes one counter added since the last reading. A counter that went back
 *  restarted, so its whole value is new traffic, up to `ceilingBytes`. */
function advance(counter: number, previous: number, ceilingBytes: number): number {
  if (counter >= previous) return counter - previous;
  return counter <= ceilingBytes ? counter : 0;
}

/** This month's usage (never negative, even with a hand-edited anchor). */
function monthlyRx(state: TotalState): number {
  return Math.max(0, state.lifetimeRx - state.monthAnchorRx);
}

function monthlyTx(state: TotalState): number {
  return Math.max(0, state.lifetimeTx - state.monthAnchorTx);
}

/** A new baseline counts nothing, so no recorder traffic can be charged for it. */
function rebaseSelfTraffic(state: TotalState, rxBytes: number, txBytes: number): void {
  state.selfTrafficDebtRx = 0;
  state.selfTrafficDebtTx = 0;
  state.correctedRx = rxBytes;
  state.correctedTx = txBytes;
}

function newState(
  clientId: number | undefined,
  macAddress: string,
  atMs: number,
  name: string | undefined,
  rxBytes = 0,
  txBytes = 0,
): TotalState {
  return {
    ...(clientId === undefined ? {} : { clientId }),
    macAddress,
    name,
    lifetimeRx: rxBytes,
    lifetimeTx: txBytes,
    monthAnchorRx: 0,
    monthAnchorTx: 0,
    sinceMs: startOfMonth(atMs),
    lastSeenMs: atMs,
    periodMonth: monthIndex(atMs),
    prevRx: 0,
    prevTx: 0,
    lastPollMs: 0,
  };
}

export class ClientTotalsCore {
  private states = new Map<string, TotalState>();
  /** MACs seen on two devices at once. Kept forever, so a same-vendor group is
   *  never re-matched to one device after a router reset. */
  private sharedMacs = new Set<string>();
  /** Merged-away key → the key it now lives under. Kept after the old record is
   *  dropped, since old history rows still need to resolve. */
  private aliases = new Map<string, string>();
  /** Alias sources the user merged by hand (others were inferred). */
  private userMerged = new Set<string>();
  /** Pairs the user said are different devices, by pairKey, holding the keys as
   *  given. Compared after resolving, so the answer survives later merges. */
  private rejectedPairs = new Map<string, [string, string]>();

  constructor(private readonly maxGapMs: number = DEFAULT_MAX_GAP_MS) {}

  // ---- Persistence ----

  /** Replace all state from a snapshot (already passed through migrateSnapshot). */
  loadSnapshot(snapshot: Snapshot): void {
    this.states.clear();
    this.sharedMacs.clear();
    this.aliases.clear();
    this.rejectedPairs.clear();
    this.userMerged.clear();
    for (const state of snapshot.totals)
      this.states.set(keyOf(state.clientId, state.macAddress), state);
    for (const mac of snapshot.sharedMacs) this.sharedMacs.add(mac);
    for (const [from, to] of snapshot.aliases ?? []) this.aliases.set(from, to);
    for (const from of snapshot.userMerged ?? []) this.userMerged.add(from);
    for (const [a, b] of snapshot.rejectedPairs ?? [])
      this.rejectedPairs.set(pairKey(a, b), [a, b]);
  }

  /** All state, enough to resume exactly. */
  toSnapshot(): Snapshot {
    return {
      version: VERSION,
      totals: [...this.states.values()],
      sharedMacs: [...this.sharedMacs],
      aliases: [...this.aliases],
      userMerged: [...this.userMerged],
      rejectedPairs: [...this.rejectedPairs.values()],
    };
  }

  // ---- Counting ----

  /** The key a live reading is stored under. A hand-merged old identity goes to
   *  its survivor; an inferred alias doesn't (the old id reporting again is
   *  evidence the inference was wrong). */
  private liveKey(clientId: number | undefined, macAddress: string): string {
    const raw = keyOf(clientId, macAddress);
    return this.userMerged.has(raw) ? this.resolveKey(raw) : raw;
  }

  /** A device's counters minus the recorder's own traffic (for rate measuring).
   *  Undefined until the device has been read once. */
  correctedCounters(
    clientId: number | undefined,
    macAddress: string,
  ): { rxBytes: number; txBytes: number } | undefined {
    const state = this.states.get(this.liveKey(clientId, macAddress));
    if (!state || state.correctedRx === undefined || state.correctedTx === undefined)
      return undefined;
    return { rxBytes: state.correctedRx, txBytes: state.correctedTx };
  }

  /** Whether any record already has this MAC. */
  hasMac(macAddress: string): boolean {
    for (const state of this.states.values()) if (state.macAddress === macAddress) return true;
    return false;
  }

  /**
   * Start a device's month from history the recorder already holds, before its
   * first live reading. Stored under the MAC until the first poll matches it to
   * a clientId. Does nothing (returns false) if any record has this MAC, so it's
   * safe to call at every start.
   */
  seed(macAddress: string, rxBytes: number, txBytes: number, atMs: number, name?: string): boolean {
    if (this.hasMac(macAddress)) return false;
    this.states.set(
      keyOf(undefined, macAddress),
      newState(undefined, macAddress, atMs, name, rxBytes, txBytes),
    );
    return true;
  }

  /**
   * Learn which MACs are shared, and return this poll's live keys. Call once
   * per poll, before observe(), with every live client. A MAC seen on two
   * devices at once is marked shared for good, and any old MAC-keyed record on
   * it (a whole vendor group's traffic) is dropped.
   */
  notePoll(entries: ReadonlyArray<{ clientId?: number; macAddress: string }>): Set<string> {
    const liveKeys = new Set<string>();
    const liveByMac = new Map<string, number>();
    for (const entry of entries) {
      liveKeys.add(keyOf(entry.clientId, entry.macAddress));
      liveByMac.set(entry.macAddress, (liveByMac.get(entry.macAddress) ?? 0) + 1);
    }
    for (const [mac, count] of liveByMac) {
      if (count > 1 && !this.sharedMacs.has(mac)) {
        this.sharedMacs.add(mac);
        this.states.delete(keyOf(undefined, mac));
      }
    }
    return liveKeys;
  }

  /**
   * Add one counter reading to the device's totals. A first sighting, a gap too
   * long to measure across, a re-match, or the first reading of a new month
   * only sets a new baseline and adds nothing.
   */
  observe(reading: CounterReading): void {
    const { clientId, macAddress, rxBytes, txBytes, atMs } = reading;
    const key = this.liveKey(clientId, macAddress);
    const state = this.states.get(key) ?? this.adoptOrCreate(reading, key);
    if (reading.captiveClientId) state.captiveClientId = reading.captiveClientId;

    state.selfTrafficDebtRx =
      (state.selfTrafficDebtRx ?? 0) + (reading.selfTraffic?.receivedBytes ?? 0);
    state.selfTrafficDebtTx =
      (state.selfTrafficDebtTx ?? 0) + (reading.selfTraffic?.sentBytes ?? 0);

    if (monthIndex(atMs) !== state.periodMonth) {
      this.startNewMonth(state, atMs);
      rebaseSelfTraffic(state, rxBytes, txBytes);
    } else if (state.lastPollMs !== 0 && atMs - state.lastPollMs <= this.maxGapMs) {
      this.countIncrease(state, rxBytes, txBytes, atMs);
    } else {
      rebaseSelfTraffic(state, rxBytes, txBytes);
    }
    state.prevRx = rxBytes;
    state.prevTx = txBytes;
    state.lastPollMs = atMs;
    state.lastSeenMs = atMs;
    if (reading.name) state.name = reading.name;
    if (reading.ipAddress) state.ipAddress = reading.ipAddress;
  }

  /** File the month that ended and start the new one. The reading that crosses
   *  the boundary isn't counted (it would have to be split). */
  private startNewMonth(state: TotalState, atMs: number): void {
    const closed = {
      periodMonth: state.periodMonth,
      rxBytes: monthlyRx(state),
      txBytes: monthlyTx(state),
    };
    // Empty months aren't filed, or a long-absent device's real months would
    // be pushed out by blanks.
    if (closed.rxBytes > 0 || closed.txBytes > 0)
      state.months = [...(state.months ?? []), closed].slice(-MONTHS_KEPT);
    state.monthAnchorRx = state.lifetimeRx;
    state.monthAnchorTx = state.lifetimeTx;
    state.periodMonth = monthIndex(atMs);
    state.sinceMs = startOfMonth(atMs);
  }

  /** Add the counter increase since the last reading, minus the recorder's own
   *  traffic it still owes. */
  private countIncrease(state: TotalState, rxBytes: number, txBytes: number, atMs: number): void {
    const ceiling = (atMs - state.lastPollMs) * MAX_BYTES_PER_MS;
    const rxAdvance = advance(rxBytes, state.prevRx, ceiling);
    const txAdvance = advance(txBytes, state.prevTx, ceiling);
    const rxSpent = Math.min(state.selfTrafficDebtRx ?? 0, rxAdvance);
    const txSpent = Math.min(state.selfTrafficDebtTx ?? 0, txAdvance);
    state.selfTrafficDebtRx = (state.selfTrafficDebtRx ?? 0) - rxSpent;
    state.selfTrafficDebtTx = (state.selfTrafficDebtTx ?? 0) - txSpent;
    state.lifetimeRx += rxAdvance - rxSpent;
    state.lifetimeTx += txAdvance - txSpent;
    // The corrected counter restarts when the raw one does; otherwise the rate
    // tracker would divide a whole restarted counter by one poll interval.
    state.correctedRx =
      rxBytes < state.prevRx
        ? rxAdvance - rxSpent
        : (state.correctedRx ?? rxBytes) + rxAdvance - rxSpent;
    state.correctedTx =
      txBytes < state.prevTx
        ? txAdvance - txSpent
        : (state.correctedTx ?? txBytes) + txAdvance - txSpent;
  }

  // ---- Identity ----

  /**
   * The record for a clientId not seen before. Re-matched to an old record when
   * (1) exactly one other, non-live record has the same captive-portal hash, or
   * (2) exactly one other record has this MAC, it isn't live, and the MAC was
   * never shared. Otherwise a fresh record.
   */
  private adoptOrCreate(reading: CounterReading, key: string): TotalState {
    const { clientId, macAddress, atMs, name, liveKeys, captiveClientId } = reading;
    const isOrphan = (state: TotalState) => !liveKeys.has(keyOf(state.clientId, state.macAddress));
    const isOther = (state: TotalState) => keyOf(state.clientId, state.macAddress) !== key;

    if (captiveClientId) {
      const holders = [...this.states.values()].filter(
        (state) => state.captiveClientId === captiveClientId && isOther(state),
      );
      if (holders.length === 1 && isOrphan(holders[0]))
        return this.reanchor(holders[0], clientId, macAddress, key);
    }
    if (clientId !== undefined && !this.sharedMacs.has(macAddress)) {
      // Count every record on the MAC, live or not: two orphans plus a live one
      // means "not unique".
      const onMac = [...this.states.values()].filter(
        (state) => state.macAddress === macAddress && isOther(state),
      );
      if (onMac.length === 1 && isOrphan(onMac[0]))
        return this.reanchor(onMac[0], clientId, macAddress, key);
    }
    const fresh = newState(clientId, macAddress, atMs, name);
    this.states.set(key, fresh);
    return fresh;
  }

  /**
   * Move an old record onto the identity the router now reports for the same
   * device, keeping its totals. It takes the new MAC too (the old one won't be
   * seen again). The old key becomes an alias so old history rows still find it,
   * and the next reading starts a new baseline.
   */
  private reanchor(
    orphan: TotalState,
    clientId: number | undefined,
    macAddress: string,
    key: string,
  ): TotalState {
    const previousKey = keyOf(orphan.clientId, orphan.macAddress);
    this.states.delete(previousKey);
    orphan.clientId = clientId;
    orphan.macAddress = macAddress;
    orphan.lastPollMs = 0;
    this.states.set(key, orphan);
    if (previousKey !== key) this.addAlias(previousKey, key);
    return orphan;
  }

  /** Point `from` at `to`, re-pointing older aliases so every key resolves in one hop. */
  private addAlias(from: string, to: string): void {
    for (const [alias, target] of this.aliases) if (target === from) this.aliases.set(alias, to);
    this.aliases.set(from, to);
  }

  /** The record a key's data lives in now, following merges (at most 32 hops,
   *  which only a hand-edited file could need). */
  resolveKey(clientKey: string): string {
    let key = clientKey;
    for (let hops = 0; hops < 32; hops++) {
      const next = this.aliases.get(key);
      if (next === undefined || next === key) return key;
      key = next;
    }
    return key;
  }

  /**
   * The one device that owns throughput rows recorded under this MAC before
   * per-device keys existed, or undefined. A shared MAC's old rows are a vendor
   * group's summed traffic and belong to nobody.
   */
  resolveLegacyMac(macAddress: string): string | undefined {
    if (this.sharedMacs.has(macAddress)) return undefined;
    const keyed = [...this.states.values()].filter(
      (state) => state.macAddress === macAddress && state.clientId !== undefined,
    );
    return keyed.length === 1 ? keyOf(keyed[0].clientId, keyed[0].macAddress) : undefined;
  }

  /**
   * Fold `fromKey`'s record into `toKey`'s (the identity the router reports now,
   * whose MAC is kept). Bytes are added only when both cover the same month,
   * otherwise last month's bytes would be invented into this one. The next
   * reading starts a new baseline. False if either key is unknown or both are
   * already one record.
   */
  merge(fromKey: string, toKey: string): boolean {
    // A key that holds a record names that record, aliased or not.
    const at = (key: string) => (this.states.has(key) ? key : this.resolveKey(key));
    const from = at(fromKey);
    const to = at(toKey);
    if (from === to) return false;
    const source = this.states.get(from);
    const survivor = this.states.get(to);
    if (!source || !survivor) return false;
    // A merge overrides an earlier "different devices" answer for this pair.
    for (const [name, [a, b]] of this.rejectedPairs)
      if (pairKey(this.resolveKey(a), this.resolveKey(b)) === pairKey(from, to))
        this.rejectedPairs.delete(name);

    survivor.lifetimeRx += source.lifetimeRx;
    survivor.lifetimeTx += source.lifetimeTx;
    if (source.periodMonth === survivor.periodMonth) {
      survivor.monthAnchorRx += source.monthAnchorRx;
      survivor.monthAnchorTx += source.monthAnchorTx;
      survivor.sinceMs = Math.min(survivor.sinceMs, source.sinceMs);
    } else {
      // The source's bytes belong to another month: raise the anchor by all of
      // them so this month reads as before.
      survivor.monthAnchorRx += source.lifetimeRx;
      survivor.monthAnchorTx += source.lifetimeTx;
    }
    const months = mergeMonths(survivor.months, source.months);
    if (months !== undefined) survivor.months = months;
    survivor.lastSeenMs = Math.max(survivor.lastSeenMs, source.lastSeenMs);
    survivor.name ??= source.name;
    survivor.lastPollMs = 0;

    this.states.delete(from);
    this.addAlias(from, to);
    this.userMerged.add(from);
    return true;
  }

  /**
   * Records that look like one device with two identities: an idle record and a
   * newer one with the same user-given name. Unnamed records are never paired.
   * Several matches are all offered; only the user can say which is right, and a
   * wrong merge can't be undone.
   */
  mergeCandidates(nowMs: number, idleAfterMs: number = MERGE_IDLE_AFTER_MS): MergeCandidate[] {
    const named = [...this.states.entries()].filter(([, state]) => !!state.name?.trim());
    const sameName = (a: TotalState, b: TotalState) =>
      a.name!.trim().toLowerCase() === b.name!.trim().toLowerCase();
    const candidates: MergeCandidate[] = [];
    for (const [fromKey, source] of named) {
      if (nowMs - source.lastSeenMs <= idleAfterMs) continue;
      for (const [toKey, target] of named) {
        if (toKey === fromKey || target.lastSeenMs <= source.lastSeenMs) continue;
        if (!sameName(source, target) || this.isRejected(fromKey, toKey)) continue;
        const foldsBytes = source.periodMonth === target.periodMonth;
        candidates.push({
          fromKey,
          toKey,
          reason: "name",
          detail: target.name!.trim(),
          foldsBytes,
          resultRxBytes: monthlyRx(target) + (foldsBytes ? monthlyRx(source) : 0),
          resultTxBytes: monthlyTx(target) + (foldsBytes ? monthlyTx(source) : 0),
        });
      }
    }
    return candidates;
  }

  /**
   * Remember that two records are different devices, so the pair isn't offered
   * again. Both must exist and be distinct records; returns false otherwise.
   */
  rejectMerge(aKey: string, bKey: string): boolean {
    const a = this.resolveKey(aKey);
    const b = this.resolveKey(bKey);
    if (a === b) return false;
    if (!this.states.has(a) || !this.states.has(b)) return false;
    this.rejectedPairs.set(pairKey(a, b), [a, b]);
    return true;
  }

  private isRejected(aKey: string, bKey: string): boolean {
    const wanted = pairKey(this.resolveKey(aKey), this.resolveKey(bKey));
    for (const [a, b] of this.rejectedPairs.values())
      if (pairKey(this.resolveKey(a), this.resolveKey(b)) === wanted) return true;
    return false;
  }

  // ---- Editing ----

  /** Zero a device's monthly figure but keep it listed. The next reading is a
   *  normal increase, not a jump. Returns whether the device exists. */
  reset(clientKey: string, atMs: number): boolean {
    const state = this.states.get(clientKey);
    if (!state) return false;
    state.monthAnchorRx = state.lifetimeRx;
    state.monthAnchorTx = state.lifetimeTx;
    state.sinceMs = atMs;
    return true;
  }

  /** Delete a device's record. A device still online gets a fresh one next poll. */
  remove(clientKey: string): boolean {
    return this.states.delete(clientKey);
  }

  clear(): void {
    this.states.clear();
  }

  /** Drop devices unseen for MONTHS_KEPT months. Returns how many. */
  compact(nowMs: number): number {
    const cutoff = startOfMonth(nowMs, MONTHS_KEPT);
    let dropped = 0;
    for (const [key, state] of this.states) {
      if (state.lastSeenMs < cutoff) {
        this.states.delete(key);
        dropped++;
      }
    }
    return dropped;
  }

  // ---- Reading ----

  /** Every device's lifetime counter, for allowance rules that measure from
   *  their own anchors. Keys are store keys; resolve older ids first. */
  lifetimes(): { clientKey: string; lifetimeRx: number; lifetimeTx: number }[] {
    return [...this.states].map(([clientKey, state]) => ({
      clientKey,
      lifetimeRx: state.lifetimeRx,
      lifetimeTx: state.lifetimeTx,
    }));
  }

  /** Every old identity with the record it resolves to, in one lookup. */
  resolvedAliases(): [string, string][] {
    return [...this.aliases.keys()].map((from) => [from, this.resolveKey(from)]);
  }

  /** One device's totals (by key), or all of them, most recently seen first. */
  totals(clientKey?: string): ClientTotal[] {
    const publicView = (state: TotalState): ClientTotal => ({
      clientId: state.clientId,
      macAddress: state.macAddress,
      name: state.name,
      ipAddress: state.ipAddress,
      rxBytes: monthlyRx(state),
      txBytes: monthlyTx(state),
      sinceMs: state.sinceMs,
      lastSeenMs: state.lastSeenMs,
      months: state.months,
    });
    if (clientKey) {
      const state = this.states.get(clientKey);
      return state ? [publicView(state)] : [];
    }
    return [...this.states.values()].sort((a, b) => b.lastSeenMs - a.lastSeenMs).map(publicView);
  }
}

/** One device's past under two identities: the same month in both is added up. */
function mergeMonths(
  survivor: MonthTotal[] | undefined,
  source: MonthTotal[] | undefined,
): MonthTotal[] | undefined {
  // Undefined when neither has any, so the record is left as it was.
  const byMonth = new Map<number, MonthTotal>();
  for (const month of [...(survivor ?? []), ...(source ?? [])]) {
    const held = byMonth.get(month.periodMonth);
    if (held) {
      held.rxBytes += month.rxBytes;
      held.txBytes += month.txBytes;
    } else byMonth.set(month.periodMonth, { ...month });
  }
  if (byMonth.size === 0) return undefined;
  return [...byMonth.values()].sort((a, b) => a.periodMonth - b.periodMonth).slice(-MONTHS_KEPT);
}
