// Pure helpers for showing alerts: what each device's checks say, how a past
// episode is labelled, and how an announcement is titled.

import type { i18n as I18n, TFunction } from "i18next";
import {
  DISH_ALERTS,
  ROUTER_ALERTS,
  SPEC_BY_SOURCE_KEY,
  resolveAlerts,
  type AlertSeverity,
  type AlertSource,
  type AlertState,
} from "@core/alertDefinitions";
import { CONNECT_ACCOUNT_ADVICE, dataLimitAlertSpec } from "@core/dataMeterAlert";
import type { DishStatusJson } from "@core/dishClient";
import type { TranslationKey } from "@core/i18n/resources";
import type { MeterRuleView } from "./meterApi";

/** An episode as the recorder serves it on /api/alerts. */
export interface AlertEpisodeJson {
  source: AlertSource;
  key: string;
  startMs: number;
  endMs: number | null;
  /** A catalog key, or (older rows) the English sentence. Absent when the
   *  wording comes from a definition. */
  label?: string;
  labelVars?: Record<string, string | number>;
  severity?: AlertSeverity;
}

export interface AlertHistoryEntry {
  source: AlertSource;
  key: string;
  startMs: number;
  endMs: number | null;
  /** In the user's language; a humanised key for alerts we don't know. */
  label: string;
  severity: AlertState["severity"];
}

/**
 * Every check on both devices, clear and firing, in definition order.
 *
 * The dish keeps `noEthernetLink` set long after a link flap (seen 40+ minutes
 * while the same reply showed a 1000 Mbps link), so a negotiated speed wins
 * over the flag. A really dead link makes the dish unreachable instead, which
 * raises its own alert.
 */
export function deviceStatusList(
  dishAlerts: DishStatusJson["alerts"] | undefined,
  ethSpeedMbps: number | undefined,
  routerAlerts: Record<string, boolean> | null,
): AlertState[] {
  const ethLinkUp = (ethSpeedMbps ?? 0) > 0;
  const dish = resolveAlerts(DISH_ALERTS, dishAlerts, "dish").map((alert) =>
    alert.key === "noEthernetLink" && alert.active && ethLinkUp
      ? { ...alert, active: false }
      : alert,
  );
  return [...dish, ...resolveAlerts(ROUTER_ALERTS, routerAlerts ?? undefined, "router")];
}

/** The "data limit reached" alert for a rule. */
export function dataLimitAlert(rule: MeterRuleView, pauseEnforceable: boolean): AlertState {
  return {
    ...dataLimitAlertSpec(rule, rule.deviceName, {
      advice: rule.autoPause && !pauseEnforceable ? CONNECT_ACCOUNT_ADVICE : undefined,
      groupName: rule.groupName,
    }),
    source: "system",
    active: true,
  };
}

/** "dishWaterDetected" → "dish water detected". */
function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
}

/**
 * A past episode as the history list shows it. Worded from the definition when
 * there is one (so it reads the same as the live alert, in this language);
 * otherwise from the stored label (data limits name their device; old rows
 * stored English); otherwise from the key.
 */
export function historyEntry(
  episode: AlertEpisodeJson,
  t: TFunction,
  i18n: I18n,
): AlertHistoryEntry {
  const spec = SPEC_BY_SOURCE_KEY.get(`${episode.source}:${episode.key}`);
  const label = spec
    ? t(spec.firing, spec.vars)
    : episode.label
      ? i18n.exists(episode.label)
        ? t(episode.label as TranslationKey, episode.labelVars)
        : episode.label
      : humanizeKey(episode.key);
  return {
    source: episode.source,
    key: episode.key,
    startMs: episode.startMs,
    endMs: episode.endMs,
    label,
    severity: episode.severity ?? spec?.severity ?? "advisory",
  };
}

/** "Dish alert" / "Router alert cleared", etc. */
export function alertTitle(source: AlertSource, cleared: boolean, t: TFunction): string {
  const device =
    source === "dish"
      ? t("alerts.deviceDish")
      : source === "router"
        ? t("alerts.deviceRouter")
        : t("alerts.deviceApp");
  return cleared ? t("alerts.clearedTitle", { device }) : t("alerts.firingTitle", { device });
}

/**
 * When each alert was first seen firing in this window. Written from an effect
 * and read with useSyncExternalStore: a stamp records a moment, and a render
 * (which can run twice) is not one.
 */
export function createFirstSeenLog() {
  let seen = new Map<string, number>();
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Same map until something changes, so readers don't re-render every poll. */
    snapshot: (): Map<string, number> => seen,
    /** Stamp newly firing ids and forget cleared ones (a recurrence is timed
     *  from its new start). */
    observe(activeIds: Iterable<string>): void {
      const current = new Set(activeIds);
      const next = new Map(seen);
      let changed = false;
      const seenAt = Date.now();
      for (const id of current)
        if (!next.has(id)) {
          next.set(id, seenAt);
          changed = true;
        }
      for (const id of seen.keys())
        if (!current.has(id)) {
          next.delete(id);
          changed = true;
        }
      if (!changed) return;
      seen = next;
      for (const listener of listeners) listener();
    },
  };
}
