// The recorder's usage odometer: ClientTotalsCore (core/clientTotals.ts) with
// its snapshot saved to and restored from a JSON file.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { ClientTotalsCore, migrateSnapshot, type ClientTotal } from "../../core/clientTotals.ts";

export type { ClientTotal };

export class ClientTotalsStore extends ClientTotalsCore {
  constructor(private readonly filePath: string) {
    super();
    mkdirSync(dirname(filePath), { recursive: true });
    this.restore();
  }

  private restore(): void {
    if (!existsSync(this.filePath)) return;
    try {
      // Buckets with no clientId are normal here — a device that has not been
      // seen since it was keyed by MAC adopts its clientId on the next poll (see
      // adoptOrCreate).
      const persisted = migrateSnapshot(JSON.parse(readFileSync(this.filePath, "utf8")));
      if (persisted) this.loadSnapshot(persisted);
    } catch {
      // unreadable snapshot: start fresh rather than refuse to boot
    }
  }

  /** Persist so a restart resumes the running totals rather than seeding anew. */
  snapshot(): void {
    try {
      const tempPath = `${this.filePath}.tmp`;
      writeFileSync(tempPath, JSON.stringify(this.toSnapshot()));
      renameSync(tempPath, this.filePath);
    } catch {
      // a failed snapshot costs at most the interval's accumulation on a restart
    }
  }
}
