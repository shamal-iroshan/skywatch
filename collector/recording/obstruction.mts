// Hourly obstruction-map snapshot for the time-lapse. The map only changes as the
// dish builds up sky coverage, so one reading an hour is enough; the store's
// `isDue` stops a restart from taking an extra one.

import { getObstructionMap } from "../devices/dish.mts";
import { packCells } from "../stores/obstructionStore.mts";
import { obstructionStore } from "./stores.mts";

export async function pollObstruction(): Promise<void> {
  const now = Date.now();
  if (!obstructionStore.isDue(now)) return;
  try {
    const map = await getObstructionMap();
    if (!map?.snr?.length || !map.numRows || map.numRows !== map.numCols) return;
    const snapshots = obstructionStore.record({
      takenAtMs: now,
      gridSize: map.numRows,
      packedCells: packCells(map.snr),
      maxThetaDeg: map.maxThetaDeg,
    });
    console.log(`[historian] obstruction snapshot recorded (${snapshots.length} kept)`);
  } catch (error) {
    console.warn(`[historian] obstruction snapshot failed: ${(error as Error).message}`);
  }
}
