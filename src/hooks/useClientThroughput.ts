// Per-device throughput and monthly totals from the recorder: seed the series
// once, then tail the recorder's 1 Hz window. The recorder is the only thing
// that polls the router for rates, so every window shows the same numbers and
// the router sees one poller.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientUsageTotal } from "@core/clientUsage";
import type { TelemetrySample } from "@core/telemetry";
import type { ThroughputRates } from "@core/throughputTracker";
import { apiRequest } from "../lib/apiHost";
import {
  appendClientSamples,
  fetchPersistedClientHistory,
  totalsByKey,
  trimHistory,
  type ClientSampleJson,
} from "../lib/clientThroughputHistory";

const TAIL_POLL_MS = 1_000;
/** Ask for the monthly totals on every Nth tail (they barely move in a second). */
const TOTALS_EVERY_TICKS = 5;
const REQUEST_TIMEOUT_MS = 4_000;

export interface ClientThroughput {
  /** Per-device series (down/up in bps), keyed by usage key. */
  throughputHistory: Map<string, TelemetrySample[]>;
  /** Newest rate per device. */
  rates: Map<string, ThroughputRates>;
  /** Monthly usage per device. */
  totals: Map<string, ClientUsageTotal>;
  /** Whether the recorder answered the last tail; null before the first. */
  historianAnswering: boolean | null;
  /** The rates right now, without re-rendering (for snapshotting). */
  currentRates: () => Map<string, ThroughputRates>;
}

export function useClientThroughput(active: boolean): ClientThroughput {
  const [throughputHistory, setThroughputHistory] = useState<Map<string, TelemetrySample[]>>(
    new Map(),
  );
  const [rates, setRates] = useState<Map<string, ThroughputRates>>(new Map());
  const [totals, setTotals] = useState<Map<string, ClientUsageTotal>>(new Map());
  const [historianAnswering, setHistorianAnswering] = useState<boolean | null>(null);
  const historyRef = useRef<Map<string, TelemetrySample[]>>(new Map());
  const ratesRef = useRef<Map<string, ThroughputRates>>(new Map());
  /** Newest sample merged so far; each tail asks only for newer ones. */
  const lastSampleMsRef = useRef(0);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timerId = 0;
    let inFlight = false;
    let tick = 0;

    const seed = async () => {
      if (historyRef.current.size > 0) return;
      const { history, newestSampleMs } = await fetchPersistedClientHistory();
      if (disposed) return;
      if (history.size > 0) {
        historyRef.current = history;
        setThroughputHistory(new Map(history));
      }
      lastSampleMsRef.current = Math.max(lastSampleMsRef.current, newestSampleMs);
    };

    const tail = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const since = lastSampleMsRef.current;
        const wantTotals = tick++ % TOTALS_EVERY_TICKS === 0;
        const query = `samples=1${wantTotals ? "&totals=1" : ""}${since ? `&since=${since}` : "&hours=6"}`;
        const response = await apiRequest(`/api/clients?${query}`, {
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (disposed) return;
        setHistorianAnswering(response.ok);
        if (!response.ok) return;
        const payload = (await response.json()) as {
          samples?: ClientSampleJson[];
          totals?: ClientUsageTotal[];
        };
        // Totals stay current even when no device moved any data.
        const nextTotals = payload.totals;
        if (nextTotals) setTotals((current) => totalsByKey(current, nextTotals));

        const fresh = payload.samples ?? [];
        if (fresh.length === 0) return;
        const history = historyRef.current;
        const newestMs = appendClientSamples(history, fresh);
        lastSampleMsRef.current = Math.max(lastSampleMsRef.current, newestMs);
        // The newest sample per device is its live rate.
        const nextRates = new Map(ratesRef.current);
        for (const sample of fresh) {
          nextRates.set(sample.key, { downMbps: sample.downMbps, upMbps: sample.upMbps });
        }
        trimHistory(history, Date.now());
        ratesRef.current = nextRates;
        setRates(nextRates);
        setThroughputHistory(new Map(history));
      } catch {
        // Recorder down: the roster still shows, just without series.
        if (!disposed) setHistorianAnswering(false);
      } finally {
        inFlight = false;
      }
    };

    void (async () => {
      await seed();
      if (disposed) return;
      await tail();
      if (!disposed) timerId = window.setInterval(tail, TAIL_POLL_MS);
    })();

    return () => {
      disposed = true;
      window.clearInterval(timerId);
    };
  }, [active]);

  const currentRates = useCallback(() => ratesRef.current, []);

  return { throughputHistory, rates, totals, historianAnswering, currentRates };
}
