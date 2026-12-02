// Alerts: read both devices' alert flags, let the engine decide what changed,
// write the episodes down and tell any listener (the desktop app shows them as
// notifications even with no window open).

import {
  AlertEngine,
  type AlertObservation,
  type AlertTransition,
} from "../../core/alertEngine.ts";
import { THERMAL_ALERT_KEYS } from "../../core/alertDefinitions.ts";
import {
  BEFORE_WINDOW_MS,
  buildOutageReport,
  isOutageSourceKey,
  type OutageSourceKey,
} from "../../core/postmortem.ts";
import {
  isStarlinkOutage,
  readRouterLatencyMs,
  readRouterPingSuccessPercent,
} from "../../core/telemetry.ts";
import { getDishAlerts } from "../devices/dish.mts";
import { getRouterStatus } from "../devices/router.mts";
import type { AlertEpisode } from "../stores/alertStore.mts";
import { alertStore, energyStore, eventStore, postmortemStore, thermalStore } from "./stores.mts";
import { recentSamples, setRouterPing } from "./telemetry.mts";

/** Seeded with the episodes still open on disk, so a restart doesn't announce
 *  every ongoing alert again. */
const alertEngine = new AlertEngine(
  alertStore
    .all()
    .filter((episode) => episode.endMs === null)
    .map((episode) => ({ source: episode.source, key: episode.key })),
);

type AlertListener = (transitions: AlertTransition[]) => void;
const alertListeners = new Set<AlertListener>();

export function onAlertTransitions(listener: AlertListener): () => void {
  alertListeners.add(listener);
  return () => {
    alertListeners.delete(listener);
  };
}

/** Persist a batch of transitions, then pass them to the listeners. */
export function recordAlertTransitions(transitions: AlertTransition[]): void {
  if (transitions.length === 0) return;
  for (const transition of transitions) {
    const { source, key, atMs, kind, spec } = transition;
    // `close` returns the episode it closed, even one older than the 48 h that
    // `all()` serves.
    let closedEpisode: AlertEpisode | null = null;
    if (kind === "fired")
      alertStore.open(source, key, atMs, {
        label: spec.firing,
        labelVars: spec.vars,
        severity: spec.severity,
      });
    else closedEpisode = alertStore.close(source, key, atMs);
    // Every transition is logged: unattended, the log is the only way to see
    // whether the recorder noticed something.
    console.log(`[historian] alert ${kind}: ${source}:${key}`);

    // The thermal log is the alert log narrowed to the heat keys, driven by the
    // same transitions so the two can never disagree.
    if (source === "dish" && THERMAL_ALERT_KEYS.includes(key)) {
      if (kind === "fired") thermalStore.open(key, atMs);
      else thermalStore.close(key, atMs);
    }

    // Write the outage report now: the 1 s samples it needs age out within hours.
    if (closedEpisode && source === "system" && isOutageSourceKey(key)) {
      writeOutageReport(key, closedEpisode.startMs, atMs);
    }
  }
  for (const listener of alertListeners) listener(transitions);
}

function writeOutageReport(sourceKey: OutageSourceKey, startMs: number, endMs: number): void {
  const beforeStartSec = Math.floor((startMs - BEFORE_WINDOW_MS) / 60_000) * 60;
  const beforeEndSec = Math.floor(startMs / 60_000) * 60;
  const added = postmortemStore.add(
    buildOutageReport({
      source: sourceKey,
      startMs,
      endMs,
      generatedAtMs: Date.now(),
      dishEvents: eventStore.all(),
      samples: recentSamples(),
      minuteBuckets: energyStore.readRange(beforeStartSec, beforeEndSec),
      dishAlerts: alertStore
        .all()
        .filter((episode) => episode.source === "dish")
        .map((episode) => ({
          alertKey: episode.key,
          startMs: episode.startMs,
          endMs: episode.endMs,
        })),
    }),
  );
  if (added) console.log(`[historian] outage report written for ${sourceKey}`);
}

/**
 * Read both devices and record what changed.
 *
 * A device that doesn't answer gives `alerts: null` ("asked, got nothing"): its
 * open episodes stay open and the engine raises the unreachability itself.
 * Each reading is stamped after its call returns. A time taken before an await
 * can be seconds off and once produced overlapping episodes.
 */
export async function pollAlerts(): Promise<void> {
  const observation: AlertObservation = {};
  try {
    const dish = await getDishAlerts();
    observation.dish = { ...dish, atMs: Date.now() };
  } catch {
    observation.dish = { alerts: null, atMs: Date.now() };
  }
  try {
    const router = await getRouterStatus();
    setRouterPing(
      readRouterLatencyMs(router.popPingLatencyMs),
      readRouterPingSuccessPercent(router.popPingDropRate5m),
    );
    observation.router = { alerts: router.alerts ?? {}, atMs: Date.now() };
  } catch {
    setRouterPing(null, null);
    observation.router = { alerts: null, atMs: Date.now() };
  }
  // Satellite-side outages: the dish answers fine while none of its pings come
  // back, so this is judged from the samples recorded by the previous cycle.
  observation.system = {
    alerts: { starlinkOutage: isStarlinkOutage(recentSamples()) },
    atMs: Date.now(),
  };
  recordAlertTransitions(alertEngine.update(observation));
}
