// Live alerts for the dish, the router and the app, as the window shows them.
//
// Both devices report alerts as live booleans on get_status, and this reads them
// straight off the devices (dish: the telemetry poll; router: the shared router
// status feed), not through the recorder, so the panel stays truthful even when
// the recorder is down. The recorder supplies the history (useAlertHistory) and
// its own health is shown as an alert.
//
// Announcing: the window plays a chime when it is in front; otherwise a browser
// tab posts the OS notification itself, while in the desktop app the main
// process does (see hostAnnouncesAlerts). Whether an alert notifies at all is
// set by `notify` on its definition in core/alertDefinitions.ts.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import {
  SYSTEM_ALERTS,
  firingSystemAlert,
  sortBySeverity,
  type AlertState,
} from "@core/alertDefinitions";
import type { DishStatusJson } from "@core/dishClient";
import { routerPresence, routerSilenceExpected } from "@core/routerPresence";
import {
  alertTitle,
  createFirstSeenLog,
  dataLimitAlert,
  deviceStatusList,
  historyEntry,
  type AlertHistoryEntry,
} from "../lib/alertPresentation";
import { recorderRunsInHostProcess } from "../lib/apiHost";
import { announceAlert } from "../lib/notifications";
import { subscribeRouterStatus } from "../lib/routerStatusFeed";
import { useAlertHistory } from "./useAlertHistory";
import type { DishConnectionState } from "./useDishTelemetry";
import { useMetersEnforceable, useTrippedMeters } from "./useMeterOverview";

export type { AlertHistoryEntry } from "../lib/alertPresentation";

export interface DeviceAlerts {
  /** Everything firing now, worst first, including app-raised alerts
   *  (unreachable devices, recorder down, data limits). */
  active: AlertState[];
  /** Every check on both devices, clear and firing, in definition order. */
  statusList: AlertState[];
  /** Past episodes from the recorder, newest first (empty when it's down). */
  history: AlertHistoryEntry[];
  /** null while probing; false when the router status poll is failing. */
  routerReachable: boolean | null;
  /** null while probing; false when the recorder isn't answering. */
  historianUp: boolean | null;
  /** False when the dish isn't answering: its checks are last-known values,
   *  not an all-clear. */
  dishReachable: boolean;
  /** "source:key" → when this window first saw it firing. The start time for
   *  alerts with no recorded episode ("seen", not "began"). */
  firstSeen: Map<string, number>;
}

const DISH_UNREACHABLE = firingSystemAlert(SYSTEM_ALERTS.dishUnreachable);
const ROUTER_UNREACHABLE = firingSystemAlert(SYSTEM_ALERTS.routerUnreachable);
const HISTORIAN_DOWN = firingSystemAlert(SYSTEM_ALERTS.historianDown);

const alertId = (alert: AlertState) => `${alert.source}:${alert.key}`;

export function useDeviceAlerts(
  dishStatus: DishStatusJson | null,
  dishConnection: DishConnectionState,
): DeviceAlerts {
  // The telemetry hook keeps the last good status when the dish goes quiet, so
  // the connection state (the same value the top bar reads) decides liveness.
  const dishReachable = dishConnection !== "unreachable";
  const { t, i18n } = useTranslation();
  // A string, so the memo below doesn't rebuild on every new status object.
  const presence = dishReachable ? routerPresence(dishStatus) : null;
  const trippedMeters = useTrippedMeters();
  const metersEnforceable = useMetersEnforceable();
  const { episodes, historianUp } = useAlertHistory();
  const [routerAlerts, setRouterAlerts] = useState<Record<string, boolean> | null>(null);
  const [routerReachable, setRouterReachable] = useState<boolean | null>(null);
  const [firstSeenLog] = useState(createFirstSeenLog);
  const firstSeen = useSyncExternalStore(firstSeenLog.subscribe, firstSeenLog.snapshot);

  // From the app's single shared router status poll. When it fails, the last
  // alerts stand (not "all clear") and `reachable` says they're stale.
  useEffect(
    () =>
      subscribeRouterStatus(({ status, reachable }) => {
        if (status !== null) setRouterAlerts(status.alerts ?? {});
        setRouterReachable(reachable);
      }),
    [],
  );

  // Keyed on the two status fields it reads; the status object is new every poll.
  const dishAlerts = dishStatus?.alerts;
  const ethSpeedMbps = dishStatus?.ethSpeedMbps;
  const statusList = useMemo(
    () => deviceStatusList(dishAlerts, ethSpeedMbps, routerAlerts),
    [dishAlerts, ethSpeedMbps, routerAlerts],
  );

  const active = useMemo<AlertState[]>(() => {
    // A silent device's checks are stale: drop them and raise the silence instead,
    // from the same value the connection indicator uses, so the two always agree.
    const firing = statusList.filter(
      (alert) =>
        alert.active && (alert.source === "dish" ? dishReachable : routerReachable !== false),
    );
    const system = [
      ...(dishReachable ? [] : [DISH_UNREACHABLE]),
      ...(routerReachable === false && !routerSilenceExpected(presence)
        ? [ROUTER_UNREACHABLE]
        : []),
      // Not in the desktop app: there the recorder runs in the process answering,
      // so a failed request is a slow reply, not a stopped recorder.
      ...(historianUp === false && !recorderRunsInHostProcess() ? [HISTORIAN_DOWN] : []),
      ...trippedMeters.map((rule) => dataLimitAlert(rule, metersEnforceable)),
    ];
    return sortBySeverity([...firing, ...system]);
  }, [
    statusList,
    dishReachable,
    routerReachable,
    presence,
    historianUp,
    trippedMeters,
    metersEnforceable,
  ]);

  // Announce alerts opening and clearing. The first run only records a baseline
  // (normally empty, before any data has arrived), so alerts already present at
  // launch are announced once when they first show up.
  const previousActiveRef = useRef<Map<string, AlertState> | null>(null);
  useEffect(() => {
    const current = new Map(active.map((alert) => [alertId(alert), alert]));
    const previous = previousActiveRef.current;
    if (previous !== null) {
      for (const [id, alert] of current) {
        if (alert.notify && !previous.has(id)) {
          announceAlert(
            alert.severity,
            false,
            `alert-${id}`,
            alertTitle(alert.source, false, t),
            t(alert.firing, alert.vars),
          );
        }
      }
      for (const [id, alert] of previous) {
        if (alert.notify && alert.notifyClear !== false && !current.has(id)) {
          // Its own key, so the clear isn't throttled by the onset.
          announceAlert(
            alert.severity,
            true,
            `alert-${id}-cleared`,
            alertTitle(alert.source, true, t),
            t(alert.ok, alert.vars),
          );
        }
      }
    }
    previousActiveRef.current = current;
    firstSeenLog.observe(current.keys());
  }, [active, firstSeenLog, t]);

  const history = useMemo(
    () => episodes.map((episode) => historyEntry(episode, t, i18n)),
    [episodes, t, i18n],
  );

  return { active, statusList, history, routerReachable, historianUp, dishReachable, firstSeen };
}
