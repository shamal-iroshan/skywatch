// A once-a-second throughput feed for the macOS menu-bar readout while no window
// is open. Off until the host turns it on, and the host only does so when no
// window is polling the same figure, so the dish is never asked twice a second.

import { LIVE_THROUGHPUT_POLL_MS } from "../config.mts";
import { getDishThroughput } from "../devices/dish.mts";

export interface ThroughputSample {
  downBps: number;
  upBps: number;
  /** When it was read, so the readout can tell stale from idle. */
  atMs: number;
}

type ThroughputListener = (sample: ThroughputSample) => void;
const listeners = new Set<ThroughputListener>();
let timer: ReturnType<typeof setInterval> | null = null;

export function onThroughput(listener: ThroughputListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A failed read publishes nothing; the readout ages the last value out itself. */
async function pollOnce(): Promise<void> {
  let rates: { downBps: number; upBps: number } | null;
  try {
    rates = await getDishThroughput();
  } catch {
    return;
  }
  if (!rates) return;
  const sample: ThroughputSample = { ...rates, atMs: Date.now() };
  for (const listener of listeners) listener(sample);
}

/** Start or stop the feed. Safe to call every tick with the same value. */
export function setLiveThroughputEnabled(enabled: boolean): void {
  if (enabled === (timer !== null)) return;
  if (enabled) {
    void pollOnce();
    timer = setInterval(() => void pollOnce(), LIVE_THROUGHPUT_POLL_MS);
  } else if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}
