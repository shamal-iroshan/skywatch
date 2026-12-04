// What the terminal card's health section says about one device: its checks
// split into problems (worst first) and passes, or why there is nothing current
// to show. Pure, so the wording rules are pinned by a test.

import { sortBySeverity, type AlertSeverity, type AlertState } from "@core/alertDefinitions";
import { routerSilenceExpected, type RouterPresence } from "@core/routerPresence";

export type HealthSource = "dish" | "router";

export type DeviceHealth =
  /** No answer yet: the router feed is still probing. */
  | { source: HealthSource; state: "checking" }
  /** The router is silent by design, so its old flags say nothing. */
  | { source: HealthSource; state: "bypassed" | "absent" }
  /** `stale` = last known flags from a device that stopped answering. */
  | {
      source: HealthSource;
      state: "live" | "stale";
      issues: AlertState[];
      passing: AlertState[];
    };

/**
 * @param reachable null while probing (router only).
 * @param presence what the dish says about the router; null when unknown.
 */
export function deviceHealth(
  statusList: AlertState[],
  source: HealthSource,
  reachable: boolean | null,
  presence: RouterPresence | null = null,
): DeviceHealth {
  if (reachable === null) return { source, state: "checking" };
  if (!reachable && source === "router" && routerSilenceExpected(presence))
    return { source, state: presence === "bypassed" ? "bypassed" : "absent" };
  const checks = statusList.filter((check) => check.source === source);
  return {
    source,
    state: reachable ? "live" : "stale",
    issues: sortBySeverity(checks.filter((check) => check.active)),
    passing: checks.filter((check) => !check.active),
  };
}

/** Firing checks worth acting on. Advisories (heating, roaming, sleeping) are
 *  the dish describing itself, not a fault, so they never count as one. */
export function problemCount(health: DeviceHealth): number {
  if (health.state !== "live" && health.state !== "stale") return 0;
  return health.issues.filter((check) => check.severity !== "advisory").length;
}

/** The colour a device's summary takes: its worst problem, all clear, or
 *  neutral when nothing current is known. */
export function healthTone(
  health: DeviceHealth,
): Exclude<AlertSeverity, "advisory"> | "good" | "unknown" {
  if (health.state !== "live") return "unknown";
  const worst = health.issues[0]?.severity;
  return worst === "critical" || worst === "warning" ? worst : "good";
}
