// Which firing alert, if any, means the weather is hurting the connection.

import type { AlertState } from "@core/alertDefinitions";
import type { DeviceAlerts } from "../../hooks/useDeviceAlerts";

/** Dish checks that mean the weather is hurting the connection. */
const WEATHER_ALERT_KEYS = new Set(["lowerSignalThanPredicted"]);

/** The firing weather alert, or null. A dish that isn't answering reports last
 *  known values, which must not be shown as current weather. */
export function activeWeatherAlert(alerts: DeviceAlerts): AlertState | null {
  if (!alerts.dishReachable) return null;
  return (
    alerts.active.find(
      (alert) => alert.source === "dish" && alert.active && WEATHER_ALERT_KEYS.has(alert.key),
    ) ?? null
  );
}
