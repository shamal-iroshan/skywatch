// The saved form of the per-device usage odometer (ClientTotalsCore), and the
// upgrade from older saved versions.

/** A finished month, as `year * 12 + month` (local), and its usage. */
export interface MonthTotal {
  periodMonth: number;
  rxBytes: number;
  txBytes: number;
}

/** Everything kept for one device. */
export interface TotalState {
  /** The router's per-device id. Undefined only for a bucket seeded from old
   *  history that hasn't been matched to a live device yet. */
  clientId?: number;
  /** Vendor-masked MAC: evidence for re-matching, never the key. */
  macAddress: string;
  name?: string;
  /** Last IP the router reported, to show an unnamed device the way the
   *  network list does. */
  ipAddress?: string;
  /** The router's per-client hash. Survives MAC rotation and id reissue, so it
   *  helps re-match a device. Absent on older buckets. */
  captiveClientId?: string;
  /** All bytes ever counted, across reconnects, months and resets. Only grows. */
  lifetimeRx: number;
  lifetimeTx: number;
  /** The counter when this month's figure started. The month's usage is
   *  `lifetime - anchor`, so starting over just moves the anchor. */
  monthAnchorRx: number;
  monthAnchorTx: number;
  /** Start of the period the monthly figure covers (local), epoch ms. */
  sinceMs: number;
  /** Last time the device was seen, epoch ms. */
  lastSeenMs: number;
  /** The month the figure belongs to, `year * 12 + month` (local). */
  periodMonth: number;
  /** Finished months, oldest first. */
  months?: MonthTotal[];
  /** Last raw counter values, to measure the next reading against. */
  prevRx: number;
  prevTx: number;
  /** When the counter was last read. 0 makes the next reading a fresh baseline. */
  lastPollMs: number;
  /** The recorder's own traffic, still to be taken off this device's counter.
   *  Kept as a debt because the router only updates the counter about once a
   *  second while the recorder polls five times. */
  selfTrafficDebtRx?: number;
  selfTrafficDebtTx?: number;
  /** The raw counter minus the recorder's traffic, for rate measuring. */
  correctedRx?: number;
  correctedTx?: number;
}

export const VERSION = 4;

export interface Snapshot {
  version: typeof VERSION;
  totals: TotalState[];
  /** MACs (OUIs) ever seen on two devices at once, so a same-vendor group is
   *  never re-matched to a single device after a router reset. */
  sharedMacs: string[];
  /** Merged-away key → the key it was folded into. */
  aliases?: [string, string][];
  /** Alias sources the user merged by hand (others were inferred). */
  userMerged?: string[];
  /** Pairs the user said are different devices, so they aren't offered again. */
  rejectedPairs?: [string, string][];
}

/** Version 3 stored the month's bytes directly instead of a lifetime counter. */
interface SnapshotV3 {
  version: 3;
  totals: (Omit<TotalState, "lifetimeRx" | "lifetimeTx" | "monthAnchorRx" | "monthAnchorTx"> & {
    rxBytes: number;
    txBytes: number;
  })[];
  sharedMacs: string[];
  aliases?: [string, string][];
  rejectedPairs?: [string, string][];
}

/**
 * A stored snapshot in the current shape, or null when it isn't one. Every
 * recorder restores through this: misreading a shape raises nothing, it just
 * shows every device as having used nothing. A v3 month figure becomes the
 * opening lifetime with a zero anchor, so it reads the same as before.
 */
export function migrateSnapshot(raw: unknown): Snapshot | null {
  const stored = raw as (Partial<Snapshot> & Partial<SnapshotV3>) | null | undefined;
  if (!stored || !Array.isArray(stored.totals)) return null;
  if (stored.version === VERSION) return stored as Snapshot;
  if (stored.version !== 3) return null;
  const legacy = stored as SnapshotV3;
  return {
    version: VERSION,
    sharedMacs: legacy.sharedMacs,
    aliases: legacy.aliases,
    rejectedPairs: legacy.rejectedPairs,
    totals: legacy.totals.map(({ rxBytes, txBytes, ...rest }) => ({
      ...rest,
      lifetimeRx: rxBytes,
      lifetimeTx: txBytes,
      monthAnchorRx: 0,
      monthAnchorTx: 0,
    })),
  };
}
