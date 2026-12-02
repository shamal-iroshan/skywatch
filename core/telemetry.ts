// Decoding the dish's telemetry: its ~15-minute history ring buffer into
// absolute-time samples, its outage and event lists, and the router's ping
// figures. Event classification lives in dishEvents.ts (re-exported here); the
// rolling multi-poll window in telemetryAccumulator.ts.

import type { DishHistoryJson, DishOutageJson, DishEventJson } from "./dishClient";

export * from "./dishEvents";

export interface TelemetrySample {
  timestampMs: number;
  latencyMs: number | null;
  dropRate: number;
  downlinkBps: number;
  uplinkBps: number;
  powerW: number;
  /** The router's own ping to the PoP — a second opinion on the same round trip.
   *  The router keeps no ring buffer for it (its history RPC is
   *  permission-denied), so unlike every other field here this one is not
   *  decoded from a replayable buffer: it is sampled and stamped on, by the
   *  historian for persisted history and by the browser for the live edge.
   *  Null wherever nothing was sampling — never a stale value carried forward. */
  routerLatencyMs: number | null;
  /** Router → PoP ping success (0–100), from get_status's popPingDropRate5m —
   *  the router's own rolling five-minute measure, riding a reply already
   *  fetched. NEVER sourced from get_ping (1009), which reboots the router.
   *  Stamped the same way and for the same reason as routerLatencyMs. */
  routerPingSuccessPercent: number | null;
}

export interface OutageEvent {
  startMs: number;
  durationMs: number;
  cause: string;
  severity: "advisory" | "warning" | "critical";
  /** Which device moved between which Wi-Fi bands, on the router's band-switch
   *  events. Band values are the router's RF_* codes. */
  bandSwitch?: BandSwitch;
}

export interface BandSwitch {
  clientId: number;
  fromBand: string;
  toBand: string;
}

/** Whether two event lists hold the same events in the same order. The dish's
 *  history is decoded afresh on every poll, so a caller keeps its old list when
 *  nothing changed instead of redrawing everything that reads it. */
export function sameOutageEvents(a: readonly OutageEvent[], b: readonly OutageEvent[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    return (
      x.startMs === y.startMs &&
      x.durationMs === y.durationMs &&
      x.cause === y.cause &&
      x.severity === y.severity &&
      x.bandSwitch?.clientId === y.bandSwitch?.clientId &&
      x.bandSwitch?.fromBand === y.bandSwitch?.fromBand &&
      x.bandSwitch?.toBand === y.bandSwitch?.toBand
    );
  });
}

/**
 * The `outages[]` timestamps use the GPS epoch (1980-01-06, no leap seconds);
 * `eventLog` uses the Unix epoch. Offset = Unix seconds at GPS epoch minus
 * the 18 leap seconds accumulated since. Verified against this dish: the same
 * outage appears in both lists exactly this far apart.
 */
const GPS_TO_UNIX_OFFSET_NS = BigInt(315_964_800 - 18) * 1_000_000_000n;

function gpsNsToUnixMs(gpsTimestampNs: string): number {
  return Number((BigInt(gpsTimestampNs) + GPS_TO_UNIX_OFFSET_NS) / 1_000_000n);
}

function unixNsToMs(unixTimestampNs: string): number {
  return Number(BigInt(unixTimestampNs) / 1_000_000n);
}

export function decodeHistoryWindow(
  history: DishHistoryJson,
  nowMs: number,
): { samples: TelemetrySample[]; newestCounter: number } {
  const newestCounter = Number(history.current ?? 0);
  const latencies = history.popPingLatencyMs ?? [];
  const arrayLength = latencies.length;
  if (arrayLength === 0 || newestCounter === 0) return { samples: [], newestCounter };

  const sampleCount = Math.min(newestCounter, arrayLength);
  const samples: TelemetrySample[] = [];
  for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex++) {
    const absoluteCounter = newestCounter - sampleCount + sampleIndex;
    const ringIndex = absoluteCounter % arrayLength;
    const latencyMs = latencies[ringIndex];
    samples.push({
      timestampMs: nowMs - (sampleCount - 1 - sampleIndex) * 1000,
      latencyMs: Number.isFinite(latencyMs) && latencyMs > 0 ? latencyMs : null,
      dropRate: history.popPingDropRate?.[ringIndex] ?? 0,
      downlinkBps: history.downlinkThroughputBps?.[ringIndex] ?? 0,
      uplinkBps: history.uplinkThroughputBps?.[ringIndex] ?? 0,
      powerW: history.powerIn?.[ringIndex] ?? 0,
      routerLatencyMs: null,
      routerPingSuccessPercent: null,
    });
  }
  return { samples, newestCounter };
}

// Per-device history is NOT available from the router, despite appearances.
// wifi_get_client_history (3015) returns a ring buffer shaped exactly like the
// dish's — 900 floats, `current` advancing once a second — but this firmware
// never writes throughput into it: every sample reads 0 on every client,
// including one measured pulling 2.2 Mbps at the time. Its rssi,
// throughput_limited and rx_rate_mbps fields are likewise absent.
//
// So the per-device series can only be built by sampling the instantaneous rate
// in wifi_get_clients, which is what useRouterNetwork does. Re-check with
// scripts/probe-client-history.mts after a firmware update before trying again.

/** Decode an EventLog's UXEvent entries. Shared by the dish's dish_get_history
 *  and the router's wifi_get_history — both carry the same UXEvent shape
 *  (Unix-epoch timestamps, an EventReason `reason`, an EventSeverity). Cause is
 *  stored raw; humanized only at display via outageEventMeta. */
function decodeEventLog(events: DishEventJson[]): OutageEvent[] {
  return events.map((event) => {
    const decoded: OutageEvent = {
      startMs: unixNsToMs(event.startTimestampNs ?? "0"),
      durationMs: Number(BigInt(event.durationNs ?? "0") / 1_000_000n),
      cause: event.reason ?? "",
      severity:
        event.severity === "EVENT_SEVERITY_CRITICAL"
          ? "critical"
          : event.severity === "EVENT_SEVERITY_WARNING"
            ? "warning"
            : "advisory",
    };
    const bandSwitch = decodeBandSwitch(event.clientSwitchingBandMetadata);
    if (bandSwitch) decoded.bandSwitch = bandSwitch;
    return decoded;
  });
}

function decodeBandSwitch(
  metadata: DishEventJson["clientSwitchingBandMetadata"],
): BandSwitch | undefined {
  if (metadata?.clientId === undefined || !metadata.fromBand || !metadata.toBand) return undefined;
  return { clientId: metadata.clientId, fromBand: metadata.fromBand, toBand: metadata.toBand };
}

export function decodeOutageEvents(history: DishHistoryJson): OutageEvent[] {
  const eventLogEntries = history.eventLog?.events ?? [];
  if (eventLogEntries.length > 0) return decodeEventLog(eventLogEntries);
  return (history.outages ?? []).map((outage: DishOutageJson) => ({
    startMs: gpsNsToUnixMs(outage.startTimestampNs ?? "0"),
    durationMs: Number(BigInt(outage.durationNs ?? "0") / 1_000_000n),
    cause: outage.cause ?? "",
    severity: "warning",
  }));
}

/** Router informational events from wifi_get_history's event log (Router powered
 *  on, device band-switching, reboots, software updates, …). Takes the loosely
 *  typed decoded JSON the historian hands over. */
export function decodeWifiHistoryEvents(wifiHistory: {
  eventLog?: { events?: unknown[] };
}): OutageEvent[] {
  return decodeEventLog((wifiHistory.eventLog?.events ?? []) as DishEventJson[]);
}

/** Readings the router reports live, which no ring buffer can replay. */
export interface RouterReadings {
  latencyMs?: number | null;
  pingSuccessPercent?: number | null;
}

/**
 * A latency reading only if it is one. proto3 omits a zero and toJson renders
 * NaN as the string "NaN"; neither is a measurement. One guard shared by every
 * consumer of `popPingLatencyMs` — the historian and the browser must agree on
 * what counts as a reading, or the persisted series and the live edge diverge.
 */
/**
 * How many consecutive fully-dropping samples make an outage rather than a blip.
 *
 * The dish reports one sample a second and a single dropped second is ordinary —
 * a satellite handover does it. Eight in a row is the link being down, and at the
 * dish's own cadence that is eight seconds, fast enough to be worth interrupting
 * someone for and slow enough not to fire on a handover.
 */
export const OUTAGE_SAMPLE_RUN = 8;

/**
 * Whether the Starlink side is down right now: the dish is answering us, and
 * every recent sample says none of its pings to the point of presence came back.
 *
 * Shared so the recorder and a browser tab call the same thing an outage. Two
 * implementations of "how many dropped seconds is an outage" is how the tray and
 * the panel end up disagreeing about whether the link is down.
 */
export function isStarlinkOutage(samples: readonly { dropRate: number }[]): boolean {
  const recent = samples.slice(-OUTAGE_SAMPLE_RUN);
  if (recent.length < OUTAGE_SAMPLE_RUN) return false;
  return recent.every((sample) => sample.dropRate >= 1);
}

export function readRouterLatencyMs(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Router ping success (0–100) from get_status's `popPingDropRate5m`. Call it
 * only with a reply in hand: absent IS the proto3 zero — no drops, 100% — and
 * only an answering router can assert that. (An unreachable router is the
 * caller's null, not this function's.) toJson renders NaN as a string, and a
 * rate outside 0–1 is not a rate; neither becomes a percentage.
 */
export function readRouterPingSuccessPercent(dropRate5M: number | undefined): number | null {
  if (dropRate5M === undefined) return 100;
  return typeof dropRate5M === "number" &&
    Number.isFinite(dropRate5M) &&
    dropRate5M >= 0 &&
    dropRate5M <= 1
    ? (1 - dropRate5M) * 100
    : null;
}

/** One radio's Wi-Fi temperature and the airtime it is allowed. `temp2` is the
 *  only populated sensor on current firmware; `dutyCycle` falls as the chip is
 *  cooled, so a rising temp beside a falling duty cycle is heat throttling. */
export interface RadioStatReading {
  band: string;
  tempC: number;
  dutyCycle: number;
}
