// Reading the router through the Starlink account while the LAN can't reach it
// (a kit in bypass, or a viewer away from home). The router reports to Starlink
// either way, so the account can serve the same roster and Wi-Fi config.
//
// - Config: read automatically, once per stretch of LAN silence (retried until
//   it lands), so the settings that show it aren't left empty.
// - Roster: only once the user asks (readRosterViaAccount). It's slower and has
//   no per-device throughput, and it lasts until the LAN answers again.

import { useCallback, useEffect, useState } from "react";
import type { WifiClientJson, WifiNetworkConfigJson } from "@core/dishClient";
import i18n from "../i18n";
import { subscribeCloudSession } from "../lib/cloudHost";
import {
  CloudNotConnectedError,
  fetchCloudRouterClients,
  fetchCloudRouterConfig,
} from "../lib/starlinkCloud";

/** Account reads are a round trip to starlink.com and back down to the router. */
export const CLOUD_CLIENTS_POLL_MS = 15_000;

export type AccountRosterStatus = "idle" | "loading" | "failed";

interface Options {
  active: boolean;
  /** False when the LAN router isn't answering; the only time this runs. */
  routerReachable: boolean | null;
  onRoster: (clients: WifiClientJson[]) => void;
  onConfig: (config: WifiNetworkConfigJson) => void;
}

export function useAccountRouterFallback({ active, routerReachable, onRoster, onConfig }: Options) {
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [servingRoster, setServingRoster] = useState(false);
  /** Bumped on sign-in/out, so a fallback stopped for lack of a session restarts. */
  const [cloudSession, setCloudSession] = useState(0);

  useEffect(() => subscribeCloudSession(() => setCloudSession((count) => count + 1)), []);

  const lanSilent = active && routerReachable === false;

  // Roster, once asked.
  useEffect(() => {
    if (!lanSilent || !requested) return;
    let disposed = false;
    let inFlight = false;
    let timerId = 0;

    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const roster = await fetchCloudRouterClients();
        if (disposed) return;
        onRoster(roster);
        setServingRoster(true);
        setError(null);
      } catch (failure) {
        if (disposed) return;
        // No session: stop until one is connected (which re-runs this effect).
        if (failure instanceof CloudNotConnectedError) {
          window.clearInterval(timerId);
          setError(i18n.t("errors.connectAccountFirst"));
        } else {
          setError(i18n.t("errors.accountUnreachableCheckInternet"));
        }
      } finally {
        inFlight = false;
      }
    };

    void poll();
    timerId = window.setInterval(() => void poll(), CLOUD_CLIENTS_POLL_MS);
    return () => {
      disposed = true;
      window.clearInterval(timerId);
    };
  }, [lanSilent, requested, cloudSession, onRoster]);

  // Config, automatically.
  useEffect(() => {
    if (!lanSilent) return;
    let disposed = false;
    let timerId = 0;
    const read = async () => {
      const config = await fetchCloudRouterConfig().catch(() => null);
      if (disposed || !config) return;
      onConfig(config);
      window.clearInterval(timerId);
    };
    void read();
    timerId = window.setInterval(() => void read(), CLOUD_CLIENTS_POLL_MS);
    return () => {
      disposed = true;
      window.clearInterval(timerId);
    };
  }, [lanSilent, cloudSession, onConfig]);

  const readRosterViaAccount = useCallback(() => {
    setError(null);
    setRequested(true);
  }, []);

  /** The LAN answered: the account roster is no longer wanted. */
  const lanAnswered = useCallback(() => {
    setRequested(false);
    setError(null);
    setServingRoster(false);
  }, []);

  const status: AccountRosterStatus = !requested
    ? "idle"
    : error
      ? "failed"
      : servingRoster
        ? "idle"
        : "loading";

  return { readRosterViaAccount, lanAnswered, status, error };
}
