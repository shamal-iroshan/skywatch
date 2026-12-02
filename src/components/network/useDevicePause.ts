// Pausing and unpausing one device from its detail view. The write goes through
// the account, and the router's roster is what confirms it: the button shows
// "Pausing…" until the roster agrees, or gives up after a timeout.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WifiClientJson } from "@core/dishClient";
import { setRouterClientPaused } from "../../lib/routerClientUpdate";
import { pauseSettleTimeoutMs } from "./networkFormat";

export interface DevicePause {
  paused: boolean;
  /** A write was sent and the roster hasn't confirmed it yet. */
  busy: boolean;
  /** What the pending write asked for, for the "Pausing…/Unpausing…" label. */
  pending: boolean | null;
  error: Error | null;
  apply: (paused: boolean) => Promise<void>;
}

export function useDevicePause(
  client: WifiClientJson,
  /** Whether this viewer may pause the device at all. */
  allowed: boolean,
  /** How often the roster is re-read; sets how long to wait for confirmation. */
  rosterRefreshMs: number,
): DevicePause {
  const { t } = useTranslation();
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const paused = client.blocked === true;
  // The roster agreeing ends the pending state. Done during render (not in an
  // effect) so the button never shows one frame of the old label.
  if (pending !== null && paused === pending) setPending(null);
  const busy = pending !== null && paused !== pending;

  useEffect(() => {
    if (pending === null) return;
    const timer = window.setTimeout(() => {
      setPending(null);
      setError(new Error(t("network.routerNotApplied")));
    }, pauseSettleTimeoutMs(rosterRefreshMs));
    return () => window.clearTimeout(timer);
  }, [pending, rosterRefreshMs, t]);

  const apply = async (next: boolean) => {
    if (client.clientId === undefined || busy || !allowed) return;
    setPending(next);
    setError(null);
    try {
      await setRouterClientPaused(client.clientId, next);
    } catch (failure) {
      setPending(null);
      setError(failure as Error);
    }
  };

  return { paused, busy, pending, error, apply };
}
