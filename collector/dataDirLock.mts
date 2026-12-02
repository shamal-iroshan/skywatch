// Only one recorder may write a data directory: two would duplicate rows and
// overwrite each other's snapshots. A pidfile marks the owner and is reclaimed
// once that process is gone, so a crash doesn't block the next start.

import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { CollectorBusyError } from "./collectorLock.mts";
import { DATA_DIR, EMBEDDED, FILES } from "./config.mts";

// Kept on globalThis because Vite's SSR restart can load this module twice in
// one process, and the second copy must still see the first claim.
const CLAIM_SENTINEL = Symbol.for("skywatch.historian.dataDirClaim");
const claims = globalThis as Record<symbol, unknown>;

/** Embedded, raise so the host decides what to do; standalone, exit. */
function refuseToStart(reason: string, busy = false): never {
  console.error(`[historian] ${reason}`);
  if (EMBEDDED) throw busy ? new CollectorBusyError(reason) : new Error(reason);
  process.exit(1);
}

/** Signal 0 only probes. EPERM means alive but owned by another user. */
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function claimDataDir(): void {
  mkdirSync(DATA_DIR, { recursive: true });
  if (claims[CLAIM_SENTINEL] === DATA_DIR) {
    refuseToStart(
      `this process already owns ${DATA_DIR} — refusing to start a second writer in the same process`,
      true,
    );
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const fd = openSync(FILES.lock, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      claims[CLAIM_SENTINEL] = DATA_DIR;
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const owner = Number(readFileSync(FILES.lock, "utf8").trim());
      if (owner && owner !== process.pid && processAlive(owner)) {
        refuseToStart(
          `another collector (pid ${owner}) already owns ${DATA_DIR} — refusing to start a second writer`,
          true,
        );
      }
      // The owner is gone: remove its lock and try again.
      try {
        unlinkSync(FILES.lock);
      } catch {
        // Someone else reclaimed it first; the next attempt will see that.
      }
    }
  }
  refuseToStart(`could not claim ${DATA_DIR} — refusing to start`);
}

export function releaseDataDir(): void {
  try {
    if (Number(readFileSync(FILES.lock, "utf8").trim()) === process.pid) unlinkSync(FILES.lock);
  } catch {
    // Nothing to release, or the lock isn't ours.
  }
}
