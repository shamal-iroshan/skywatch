// The recorder ("historian"): polls the dish and router, stores their history in
// the data directory, and serves it over /api.
//
// Standalone (`npm run historian`) it opens an HTTP port and starts polling at
// once. Embedded (HISTORIAN_EMBED=1, used by the Electron app and the dev
// server) it opens no port and waits for the host to call start().
//
// Layout:
//   config.mts         env, file paths, timings, gRPC field numbers
//   devices/           the calls sent to the dish and router
//   recording/         polls that turn replies into stored history
//   meters/            data allowances: checking, pausing, announcing
//   http/              the /api routes
//   stores/            the files on disk

import { createServer } from "node:http";
import { statSync, readFileSync, writeFileSync } from "node:fs";
import {
  CLIENT_COMPACT_EVERY_MS,
  CLIENTS_POLL_MS,
  CLIENTS_RECORD_MS,
  COMPACT_EVERY_MS,
  DISH_URL,
  EMBEDDED,
  FILES,
  LOG_MAX_BYTES,
  OBSTRUCTION_CHECK_MS,
  POLL_MS,
  PORT,
  SNAPSHOT_EVERY_MS,
} from "./config.mts";
import { claimDataDir, releaseDataDir } from "./dataDirLock.mts";
import { handleRequest, isLocalHost } from "./http/api.mts";
import { pollAlerts } from "./recording/alerts.mts";
import { pollClients, recordClients, seedClientTotals } from "./recording/clients.mts";
import { pollObstruction } from "./recording/obstruction.mts";
import {
  clientStore,
  clientTotals,
  clientWindow,
  energyStore,
  latencyStore,
} from "./recording/stores.mts";
import {
  loadSampleSnapshot,
  pollDishHistory,
  recordRecorderGap,
  writeSampleSnapshot,
} from "./recording/telemetry.mts";

// ---- Public API (used by electron/collector.ts, dev/, and the tests) ----
export { handleRequest } from "./http/api.mts";
export { setRouterAddressReader } from "./devices/rpc.mts";
export { onAlertTransitions, recordAlertTransitions } from "./recording/alerts.mts";
export { setHostIdentityReader } from "./recording/clients.mts";
export {
  onThroughput,
  setLiveThroughputEnabled,
  type ThroughputSample,
} from "./recording/liveThroughput.mts";
export { recordSelfTraffic } from "./recording/selfTraffic.mts";
export { setAccountSessionReader, setDevicePauser } from "./meters/host.mts";

/**
 * Wrap a poll so it never overlaps itself: while one run is in flight, the next
 * tick is skipped. A slow device can make a cycle outlast its interval, and two
 * cycles writing the same stores once produced overlapping alert episodes.
 */
function nonOverlapping(run: () => Promise<void>): () => Promise<void> {
  let inFlight = false;
  return async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      await run();
    } finally {
      inFlight = false;
    }
  };
}

/** Keep launchd's stdout/stderr logs under LOG_MAX_BYTES. The process holds
 *  the file open, so copy it aside and truncate in place. */
function rotateLogIfLarge(path: string): void {
  try {
    if (statSync(path).size < LOG_MAX_BYTES) return;
    writeFileSync(`${path}.1`, readFileSync(path));
    writeFileSync(path, "");
  } catch {
    // No log file here (not running under launchd).
  }
}

function every(ms: number, run: () => unknown): void {
  setInterval(() => void run(), ms);
}

function compactMinuteStores(): void {
  const folded = energyStore.compact();
  if (folded > 0)
    console.log(`[historian] folded ${folded} minute(s) from past years into monthly summaries`);
  const latencyFolded = latencyStore.compact();
  if (latencyFolded > 0)
    console.log(
      `[historian] folded ${latencyFolded} latency minute(s) from past years into monthly summaries`,
    );
}

/** Hourly: the per-device log keeps only 6 h, and totals for long-gone devices
 *  are dropped. */
function compactClientStores(): void {
  const dropped = clientStore.compact();
  if (dropped > 0) console.log(`[historian] compacted client log, dropped ${dropped} old row(s)`);
  const totalsDropped = clientTotals.compact(Date.now());
  if (totalsDropped > 0) {
    clientTotals.snapshot();
    console.log(`[historian] dropped ${totalsDropped} stale device total(s)`);
  }
}

// ---- Startup ----

claimDataDir();
process.on("exit", releaseDataDir);

if (!EMBEDDED) {
  createServer((request, response) => {
    // Another hostname pointed at this address would count as same-origin, so
    // only loopback names are served.
    if (!isLocalHost(request.headers.host)) {
      response.statusCode = 403;
      response.end("forbidden");
      return;
    }
    handleRequest(request, response);
  }).listen(PORT, "127.0.0.1", () => {
    console.log(`[historian] API on http://localhost:${PORT}  (dish: ${DISH_URL})`);
    console.log(`[historian] persisting to ${FILES.energy}`);
  });
}

loadSampleSnapshot();
recordRecorderGap();
// A first run starts device totals from history already on disk.
seedClientTotals(Date.now());

const mainCycle = nonOverlapping(async () => {
  await pollAlerts();
  await pollDishHistory();
});
const clientsCycle = nonOverlapping(pollClients);
const obstructionCycle = nonOverlapping(pollObstruction);

/**
 * Begin polling. Embedded hosts call this after installing their device pauser
 * and account reader, so the first poll can enforce an allowance.
 */
export function start(): void {
  void mainCycle();
  every(POLL_MS, mainCycle);
  every(SNAPSHOT_EVERY_MS, writeSampleSnapshot);
  every(SNAPSHOT_EVERY_MS, () => {
    rotateLogIfLarge(FILES.outLog);
    rotateLogIfLarge(FILES.errLog);
  });
  // The router keeps no history, so clients run on their own fast timer.
  void clientsCycle();
  every(CLIENTS_POLL_MS, clientsCycle);
  void obstructionCycle();
  every(OBSTRUCTION_CHECK_MS, obstructionCycle);
  every(CLIENTS_RECORD_MS, recordClients);
  every(SNAPSHOT_EVERY_MS, () => clientWindow.snapshot());
  every(SNAPSHOT_EVERY_MS, () => clientTotals.snapshot());
  every(COMPACT_EVERY_MS, compactMinuteStores);
  every(CLIENT_COMPACT_EVERY_MS, compactClientStores);
}

if (!EMBEDDED) start();

process.on("SIGTERM", () => {
  writeSampleSnapshot();
  clientWindow.snapshot();
  clientTotals.snapshot();
  process.exit(0);
});
