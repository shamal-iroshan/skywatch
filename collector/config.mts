// Recorder settings: where it reads and writes, how often it polls, and which
// gRPC request fields it sends. Everything comes from env so the Electron app and
// the tests can point it elsewhere; they set the env before importing the recorder.

import { join, resolve } from "node:path";

/** "1" when a host (Electron, the dev server) runs the recorder in its own
 *  process: no HTTP port, no auto-start, errors raised instead of exiting. */
export const EMBEDDED = process.env.HISTORIAN_EMBED === "1";

export const DISH_URL =
  process.env.DISH_URL ?? "http://192.168.100.1:9201/SpaceX.API.Device.Device/Handle";
/** The router's gRPC path. Its address is resolved per call (see devices/rpc). */
export const ROUTER_PATH = "/SpaceX.API.Device.Device/Handle";
/** Pins the router to one URL with no fallback: for stand-ins and scripts/. */
export const ROUTER_URL_OVERRIDE = process.env.ROUTER_URL ?? null;

export const PORT = Number(process.env.HISTORIAN_PORT ?? 8088);

// ---- Files ----
export const DATA_DIR = process.env.HISTORIAN_DATA_DIR ?? resolve("collector/data");
export const PROTOSET_PATH = process.env.HISTORIAN_PROTOSET ?? resolve("public/dish.protoset");

const dataFile = (name: string) => join(DATA_DIR, name);
export const FILES = {
  energy: dataFile("energy.ndjson"),
  latency: dataFile("latency.ndjson"),
  samplesSnapshot: dataFile("samples.json"),
  thermal: dataFile("thermal.ndjson"),
  events: dataFile("events.ndjson"),
  clients: dataFile("clients.ndjson"),
  clientSamples: dataFile("client-samples.json"),
  clientTotals: dataFile("client-totals.json"),
  meters: dataFile("meters.json"),
  deviceGroups: dataFile("device-groups.json"),
  alerts: dataFile("alerts.ndjson"),
  postmortems: dataFile("postmortems.ndjson"),
  obstruction: dataFile("obstruction.ndjson"),
  lock: dataFile("historian.lock"),
  outLog: dataFile("historian.out.log"),
  errLog: dataFile("historian.err.log"),
};

// ---- Timing ----
/** Main cycle: alerts, dish history, router event log. */
export const POLL_MS = 5_000;
/**
 * Router client roster. Faster than the router's ~1005 ms counter refresh so
 * every step is caught as an edge (see core/throughputTracker.ts). If the router
 * ever reboots under it (SOFTWARE_WATCHDOG), 500 ms still catches every edge.
 * The reboots seen so far were caused by get_ping, not this poll.
 */
export const CLIENTS_POLL_MS = 200;
/** How often the client rates are written. Polling and recording are separate,
 *  so the 5 Hz poll doesn't store each per-second figure five times. */
export const CLIENTS_RECORD_MS = 1_000;
/** Same as useRadioTemps' refresh; nobody asks more often. */
export const RADIO_CACHE_TTL_MS = 15_000;
/** Obstruction is checked this often; the store keeps the real call hourly. */
export const OBSTRUCTION_CHECK_MS = 300_000;
export const LIVE_THROUGHPUT_POLL_MS = 1_000;
export const SNAPSHOT_EVERY_MS = 60_000;
export const COMPACT_EVERY_MS = 24 * 3_600_000;
export const CLIENT_COMPACT_EVERY_MS = 3_600_000;
/** How much of the 1 s sample stream is kept for the charts and the snapshot. */
export const SAMPLE_WINDOW_MS = 6 * 3_600_000;
/** Retry an unanswered pause/release write after this long. */
export const PAUSE_RETRY_MS = 60_000;
/** Cap for the launchd stdout/stderr logs. */
export const LOG_MAX_BYTES = 1_048_576;

/**
 * Deadline for one device call. A powered-off dish doesn't refuse the
 * connection, it goes silent until the OS gives up (~75 s). Outages are derived
 * from how long calls take to fail, so an unbounded call would invent outages.
 */
export const REQUEST_TIMEOUT_MS = 4_000;
/** The obstruction map is a 900+ float grid and slower to build. */
export const OBSTRUCTION_TIMEOUT_MS = 10_000;

// ---- gRPC request field numbers (SpaceX.API.Device.Request oneof) ----
// Never add get_ping (1009): polling it rebooted the router (see README).
export const FIELD = {
  getHistory: 1007,
  getStatus: 1004,
  getRadioStats: 1036,
  getObstructionMap: 2008,
  wifiGetClients: 3002,
} as const;
