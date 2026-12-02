// Per-device traffic from the router. The router keeps no history (it reports a
// byte counter and remembers nothing), so whatever isn't sampled here is lost.
// Polled at 5 Hz to catch each counter step; recorded at 1 Hz.

import { startOfMonth, toEpochSec } from "../../core/calendar.ts";
import { resolveHostIdentity, type HostNetworkIdentity } from "../../core/hostNetworkIdentity.ts";
import { clientIsHost } from "../../core/routerClientUpdate.ts";
import { ThroughputTracker } from "../../core/throughputTracker.ts";
import { usageKey } from "../../core/clientUsage.ts";
import { getRouterClients, type WireClient } from "../devices/router.mts";
import { runMeters, setRouterBlocks } from "../meters/enforcement.mts";
import type { ClientReading } from "../stores/clientStore.mts";
import { takePendingSelfTraffic } from "./selfTraffic.mts";
import { clientStore, clientTotals, clientWindow } from "./stores.mts";

/** Turns the router's cumulative counters into per-second rates. */
const clientThroughput = new ThroughputTracker();

/** Newest rates from the fast poll, waiting to be recorded. */
let latestReadings: ClientReading[] = [];

/** Whether the last poll found this machine on the roster. While false, the
 *  recorder's own polling is counted as that device's usage. */
let hostRowIdentified = false;
let warnedNoHostRow = false;

export function selfDeviceIdentified(): boolean {
  return hostRowIdentified;
}

/**
 * Who this machine is on the roster. Its addresses are enough on the router's
 * LAN; a host that knows its clientId installs a reader that survives a router
 * reset renumbering the roster.
 */
let readHostIdentity: () => HostNetworkIdentity = () => resolveHostIdentity();

export function setHostIdentityReader(reader: () => HostNetworkIdentity): void {
  readHostIdentity = reader;
}

function finiteMbps(value: number | "NaN" | undefined): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Key for the rate tracker: clientId, else IP, else MAC. */
function entryIdOf(client: WireClient): string {
  if (client.clientId !== undefined) return String(client.clientId);
  return client.ipAddress ?? client.macAddress ?? "";
}

type RosterClient = WireClient & { macAddress: string };

/**
 * One reading per roster entry (not per MAC): the router masks MACs to the
 * vendor OUI, so several devices can arrive wearing one MAC.
 */
async function readClients(): Promise<ClientReading[]> {
  const clients = (await getRouterClients()).filter(
    (client): client is RosterClient =>
      !!client.macAddress && (!client.role || client.role === "CLIENT"),
  );
  const nowMs = Date.now();
  const hostIdentity = readHostIdentity();
  let hostCharged = false;
  let hostRowFound = false;

  // Lets the odometer learn which OUIs are shared before it folds any counter.
  const totalsLiveKeys = clientTotals.notePoll(
    clients.map((client) => ({ clientId: client.clientId, macAddress: client.macAddress })),
  );
  setRouterBlocks(
    new Map(
      clients.map((client) => [
        clientTotals.resolveKey(usageKey(client.clientId, client.macAddress)),
        client.blocked === true,
      ]),
    ),
  );

  const readings: ClientReading[] = [];
  const liveEntryKeys: string[] = [];
  for (const client of clients) {
    const entryKey = `${client.macAddress}|${entryIdOf(client)}`;
    liveEntryKeys.push(entryKey);

    // The router sometimes sends a client with no stats. That is "no reading",
    // not zero bytes: zero would look like a counter reset and a dropout.
    const rxBytes = client.rxStats?.bytes;
    const txBytes = client.txStats?.bytes;
    const counters =
      rxBytes === undefined || txBytes === undefined
        ? undefined
        : { rxBytes: Number(rxBytes), txBytes: Number(txBytes) };

    const isHost = clientIsHost(client, hostIdentity);
    if (isHost) hostRowFound = true;
    if (isHost && counters !== undefined) hostCharged = true;

    // Folded at the fast poll so a reconnect's counter reset is caught at once.
    if (counters) {
      clientTotals.observe({
        clientId: client.clientId,
        macAddress: client.macAddress,
        rxBytes: counters.rxBytes,
        txBytes: counters.txBytes,
        atMs: nowMs,
        name: client.givenName ?? client.name,
        liveKeys: totalsLiveKeys,
        captiveClientId: client.captiveClientId,
        selfTraffic: isHost ? takePendingSelfTraffic() : undefined,
        ipAddress: client.ipAddress,
      });
    }

    // Fallback when no counter delta is available yet. The 15 s average, not
    // 1 m: upload has no 1 m field, and the two should match.
    const rateCounters = counters
      ? (clientTotals.correctedCounters(client.clientId, client.macAddress) ?? counters)
      : undefined;
    const rates = clientThroughput.rates(entryKey, rateCounters, nowMs, {
      downMbps: finiteMbps(client.rxStats?.throughputMbpsLast15sAvg) ?? 0,
      upMbps: finiteMbps(client.txStats?.throughputMbpsLast15sAvg) ?? 0,
    });

    readings.push({
      // usageKey is what the odometer and the browser join on.
      key: usageKey(client.clientId, client.macAddress),
      macAddress: client.macAddress,
      name: client.givenName ?? client.name,
      downMbps: rates.downMbps,
      upMbps: rates.upMbps,
      rxBytes: counters?.rxBytes ?? 0,
      txBytes: counters?.txBytes ?? 0,
    });
  }

  // No row to charge our own traffic to: drop it rather than bill the next one.
  if (!hostCharged) takePendingSelfTraffic();
  // An empty roster is a failed poll, not a missing machine.
  if (clients.length > 0) {
    if (!hostRowFound && !warnedNoHostRow) {
      warnedNoHostRow = true;
      console.warn(
        "[historian] no roster entry matches this machine, so its own polling is counted as that " +
          "device's usage. Set HOST_LAN_IP to this machine's address on the Starlink network.",
      );
    }
    hostRowIdentified = hostRowFound;
  }
  clientThroughput.retain(liveEntryKeys);
  return readings;
}

/** The 200 ms poll. Allowances are checked even when the router is silent. */
export async function pollClients(): Promise<void> {
  try {
    const readings = await readClients();
    if (readings.length > 0) latestReadings = readings;
  } catch {
    // Router unreachable or bypassed: keep the last readings.
  }
  runMeters();
}

/**
 * Write the newest rates to the 1 s window and the per-minute log. Between two
 * counter steps the last interval's rate is held, so a tick can repeat or skip
 * an interval now and then, but never records a wrong value.
 */
export function recordClients(): void {
  if (latestReadings.length === 0) return;
  const now = Date.now();
  clientWindow.ingest(latestReadings, now);
  clientStore.ingest(latestReadings, now);
}

/**
 * On a first run, start each device's monthly total from the per-minute history
 * already on disk instead of zero. Does nothing for devices that already have a
 * total, so a restart doesn't count anything twice.
 */
export function seedClientTotals(nowMs: number): void {
  const monthStartSec = toEpochSec(startOfMonth(nowMs));
  const perMac = new Map<string, { rx: number; tx: number; lastMs: number; name?: string }>();
  for (const row of clientStore.history(6)) {
    if (row.minute < monthStartSec) continue;
    const agg = perMac.get(row.macAddress) ?? { rx: 0, tx: 0, lastMs: 0, name: row.name };
    // Mean Mb/s over a minute × 60 s ÷ 8 = bytes.
    agg.rx += (row.downMbps * 1_000_000 * 60) / 8;
    agg.tx += (row.upMbps * 1_000_000 * 60) / 8;
    agg.lastMs = Math.max(agg.lastMs, row.minute * 1_000);
    if (row.name) agg.name = row.name;
    perMac.set(row.macAddress, agg);
  }
  let seeded = 0;
  for (const [mac, agg] of perMac) {
    // Stamped with when the device was last seen, not now, or every offline
    // device would show as active.
    if (clientTotals.seed(mac, Math.round(agg.rx), Math.round(agg.tx), agg.lastMs, agg.name))
      seeded++;
  }
  if (seeded > 0) console.log(`[historian] seeded ${seeded} device total(s) from recorded history`);
}
