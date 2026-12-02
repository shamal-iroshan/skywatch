// The router's connected devices and Wi-Fi config (SSIDs, mesh nodes, saved
// device names), for the Network panel and Settings. Polled only while one of
// those is open.
//
//   LAN poll                  roster every 5 s, config on each return to answering
//   useClientThroughput       per-device series, rates and monthly totals
//   useAccountRouterFallback  roster/config via the account when the LAN is silent

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DishClient,
  type WifiClientJson,
  type WifiNetworkConfigJson,
  type WifiStatusJson,
} from "@core/dishClient";
import type { ClientUsageTotal } from "@core/clientUsage";
import type { TelemetrySample } from "@core/telemetry";
import type { ThroughputRates } from "@core/throughputTracker";
import { setRouterClientName } from "../lib/routerClientUpdate";
import { setMeshNodeName } from "../lib/routerConfigUpdate";
import { subscribeRouterStatus } from "../lib/routerStatusFeed";
import { fetchCloudRouterConfig } from "../lib/starlinkCloud";
import { useAccountRouterFallback, type AccountRosterStatus } from "./useAccountRouterFallback";
import { useClientThroughput } from "./useClientThroughput";

export { CLOUD_CLIENTS_POLL_MS } from "./useAccountRouterFallback";

/** The roster (names, signal, addresses) changes over minutes; rates come from
 *  the recorder instead (useClientThroughput). */
export const CLIENTS_POLL_MS = 5_000;
const REQUEST_TIMEOUT_MS = 4_000;
/** Misses in a row before a router that was answering counts as unreachable.
 *  One miss is usually the proxy stalling, and each can cost a full timeout. */
const MISSES_BEFORE_UNREACHABLE = 2;

export interface RouterNetwork {
  clients: WifiClientJson[];
  wifiConfig: WifiNetworkConfigJson | null;
  /** null while still probing. */
  routerReachable: boolean | null;
  /** Where the roster came from (null before either answered). The account
   *  roster is the same list, but slower and without per-device throughput. */
  clientsSource: "lan" | "cloud" | null;
  /** Start reading the roster through the account until the LAN answers again. */
  readRosterViaAccount: () => void;
  /** The config on screen came from the account because the LAN was silent. */
  wifiConfigViaAccount: boolean;
  accountRosterStatus: AccountRosterStatus;
  /** Why the account read failed, for the user; null unless it did. */
  accountRosterError: string | null;
  /** Whether the recorder answered its last tail (null before the first). */
  historianAnswering: boolean | null;
  /** Rename a device on the router (kept across reconnects). */
  renameClient: (clientId: number, givenName: string) => Promise<void>;
  renameMeshNode: (deviceId: string, displayName: string) => Promise<void>;
  /** Per-device throughput series (down/up in bps). */
  throughputHistory: Map<string, TelemetrySample[]>;
  /** Live per-device rate. */
  rates: Map<string, ThroughputRates>;
  /** The rates when the current roster arrived, for a stable sort order that
   *  doesn't reshuffle on every 1 Hz tick. */
  ratesAtRoster: Map<string, ThroughputRates>;
  /** Per-device monthly usage. */
  totals: Map<string, ClientUsageTotal>;
  /** From the shared routerStatusFeed poll; never poll the router directly here. */
  routerStatus: WifiStatusJson | null;
  /** Re-read the config now (after a change made from this app). */
  refreshConfig: () => void;
}

export function useRouterNetwork(active: boolean): RouterNetwork {
  const [clients, setClients] = useState<WifiClientJson[]>([]);
  const [wifiConfig, setWifiConfig] = useState<WifiNetworkConfigJson | null>(null);
  const [wifiConfigViaAccount, setWifiConfigViaAccount] = useState(false);
  const [routerReachable, setRouterReachable] = useState<boolean | null>(null);
  const [clientsSource, setClientsSource] = useState<"lan" | "cloud" | null>(null);
  const [ratesAtRoster, setRatesAtRoster] = useState<Map<string, ThroughputRates>>(new Map());
  const [routerStatus, setRouterStatus] = useState<WifiStatusJson | null>(null);
  const clientRef = useRef<Promise<DishClient> | null>(null);
  /** Set while the LAN poll runs, so refreshConfig can ask it to re-read. */
  const readConfigRef = useRef<() => void>(() => {});

  const throughput = useClientThroughput(active);
  const { currentRates } = throughput;

  const onAccountRoster = useCallback((roster: WifiClientJson[]) => {
    setClients(roster);
    setClientsSource("cloud");
  }, []);
  const onAccountConfig = useCallback((config: WifiNetworkConfigJson) => {
    setWifiConfig(config);
    setWifiConfigViaAccount(true);
  }, []);
  const account = useAccountRouterFallback({
    active,
    routerReachable,
    onRoster: onAccountRoster,
    onConfig: onAccountConfig,
  });
  const { lanAnswered } = account;

  // LAN roster and config.
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timerId = 0;
    let inFlight = false;
    let misses = 0;
    let everAnswered = false;
    // The config is read when the router starts answering again, not on every
    // poll: the router has rebooted under extra load, and a kit returning from
    // silence may have a new subnet, SSIDs or bypass state.
    let answering = false;

    void (async () => {
      let router: DishClient;
      try {
        clientRef.current ??= DishClient.load("router");
        router = await clientRef.current;
      } catch {
        if (!disposed) setRouterReachable(false);
        return;
      }

      const readConfig = () => {
        router
          .getWifiConfig(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
          .then((config) => {
            if (disposed) return;
            setWifiConfig(config);
            setWifiConfigViaAccount(false);
          })
          .catch(() => {});
      };
      readConfigRef.current = readConfig;

      // Never overlapping: a silent router must not pile up hung requests.
      const poll = async () => {
        if (inFlight) return;
        inFlight = true;
        try {
          const roster = await router.getWifiClients(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
          if (disposed) return;
          setClients(roster);
          setClientsSource("lan");
          lanAnswered();
          setRatesAtRoster(currentRates());
          setRouterReachable(true);
          everAnswered = true;
          misses = 0;
          if (!answering) {
            answering = true;
            readConfig();
          }
        } catch {
          if (disposed) return;
          misses += 1;
          // A router that never answered is reported at once; one that was
          // answering gets a second chance.
          if (!everAnswered || misses >= MISSES_BEFORE_UNREACHABLE) {
            setRouterReachable(false);
            answering = false;
          }
        } finally {
          inFlight = false;
        }
      };

      await poll();
      if (!disposed) timerId = window.setInterval(poll, CLIENTS_POLL_MS);
    })();

    return () => {
      disposed = true;
      readConfigRef.current = () => {};
      window.clearInterval(timerId);
    };
  }, [active, lanAnswered, currentRates]);

  useEffect(() => {
    if (!active) return;
    return subscribeRouterStatus((snapshot) => setRouterStatus(snapshot.status));
  }, [active]);

  const renameClient = useCallback(async (clientId: number, givenName: string) => {
    // Through the account: current firmware refuses LAN writes (see LOCAL-API.md).
    await setRouterClientName(clientId, givenName);
    // Show it now; the next poll confirms.
    setClients((current) =>
      current.map((client) => (client.clientId === clientId ? { ...client, givenName } : client)),
    );
  }, []);

  const renameMeshNode = useCallback(async (deviceId: string, displayName: string) => {
    await setMeshNodeName(deviceId, displayName);
    // The config is only re-read after a silence, so patch the name in now.
    setWifiConfig((current) =>
      current
        ? {
            ...current,
            meshConfigs: {
              ...current.meshConfigs,
              [deviceId]: { ...current.meshConfigs?.[deviceId], displayName },
            },
          }
        : current,
    );
  }, []);

  const refreshConfig = useCallback(() => {
    // Re-read from whichever source is serving the roster now.
    if (clientsSource === "cloud") {
      void fetchCloudRouterConfig()
        .then((config) => config && setWifiConfig(config))
        .catch(() => {});
      return;
    }
    readConfigRef.current();
  }, [clientsSource]);

  return {
    clients,
    wifiConfig,
    routerReachable,
    clientsSource,
    historianAnswering: throughput.historianAnswering,
    readRosterViaAccount: account.readRosterViaAccount,
    accountRosterStatus: account.status,
    accountRosterError: account.error,
    wifiConfigViaAccount,
    renameClient,
    renameMeshNode,
    throughputHistory: throughput.throughputHistory,
    rates: throughput.rates,
    ratesAtRoster,
    totals: throughput.totals,
    routerStatus,
    refreshConfig,
  };
}
