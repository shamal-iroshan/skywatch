// Past alert episodes from the recorder (/api/alerts), and whether the recorder
// is answering at all.

import { useEffect, useState } from "react";
import { apiRequest } from "../lib/apiHost";
import type { AlertEpisodeJson } from "../lib/alertPresentation";

const POLL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 4_000;
/** One failed request is a blip (a busy process, a bad reply); two in a row
 *  means the recorder really isn't answering. */
const FAILURES_BEFORE_DOWN = 2;

export function useAlertHistory(): {
  episodes: AlertEpisodeJson[];
  /** null while first probing. */
  historianUp: boolean | null;
} {
  const [episodes, setEpisodes] = useState<AlertEpisodeJson[]>([]);
  const [historianUp, setHistorianUp] = useState<boolean | null>(null);

  useEffect(() => {
    let disposed = false;
    let consecutiveFailures = 0;
    const load = async () => {
      try {
        const response = await apiRequest("/api/alerts", {
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`status ${response.status}`);
        const body = (await response.json()) as { episodes?: AlertEpisodeJson[] };
        if (disposed) return;
        consecutiveFailures = 0;
        setEpisodes(body.episodes ?? []);
        setHistorianUp(true);
      } catch (error) {
        consecutiveFailures += 1;
        // Logged with the reason: a timeout, an error status and a bad body are
        // different faults.
        console.warn(
          `[alerts] /api/alerts failed (${consecutiveFailures} in a row): ${(error as Error).message}`,
        );
        if (!disposed && consecutiveFailures >= FAILURES_BEFORE_DOWN) setHistorianUp(false);
      }
    };
    void load();
    const timerId = window.setInterval(() => void load(), POLL_MS);
    return () => {
      disposed = true;
      window.clearInterval(timerId);
    };
  }, []);

  return { episodes, historianUp };
}
