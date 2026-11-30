// Which picture an event row carries, so outages, obstructions, weather and the
// router's housekeeping read apart at a glance. The colour still comes from the
// event's kind (outage / degraded / info); the icon says what kind of thing it was.

import {
  ActivityIcon,
  ArrowLeftRightIcon,
  CableIcon,
  CloudRainIcon,
  GlobeIcon,
  InfoIcon,
  PowerIcon,
  SatelliteDishIcon,
  ThermometerIcon,
  TreePineIcon,
  WifiOffIcon,
  type LucideIcon,
} from "lucide-react";
import { canonicalCause, type EventKind } from "@core/telemetry";

const ICON_BY_CAUSE: Record<string, LucideIcon> = {
  NO_PINGS: WifiOffIcon,
  NO_DOWNLINK: WifiOffIcon,
  UNKNOWN: WifiOffIcon,
  OBSTRUCTED: TreePineIcon,
  RAIN_SNR_PERSISTENTLY_LOW: CloudRainIcon,
  WEAK_SIGNAL_FROM_WEATHER: CloudRainIcon,
  THERMAL_SHUTDOWN: ThermometerIcon,
  NO_SATS: SatelliteDishIcon,
  NO_SCHEDULE: SatelliteDishIcon,
  SKY_SEARCH: SatelliteDishIcon,
  ACTUATOR_ACTIVITY: SatelliteDishIcon,
  STOWED: SatelliteDishIcon,
  INHIBIT_RF: SatelliteDishIcon,
  BOOTING: PowerIcon,
  SLEEPING: PowerIcon,
  ROUTER_POWER_CYCLE: PowerIcon,
  ETH_NO_LINK: CableIcon,
  CABLE_TEST: CableIcon,
  ROUTER_POP_IPV4_PING_DROP: ActivityIcon,
  ROUTER_POP_IPV6_PING_DROP: ActivityIcon,
  ROUTER_DISH_PING_DROP: ActivityIcon,
  HIGH_DOWNLINK_PACKET_LOSS: ActivityIcon,
  CLIENT_SWITCHING_BAND: ArrowLeftRightIcon,
  CLIENT_SWITCHING_UPSTREAM_MAC: ArrowLeftRightIcon,
  ROUTER_PUBLIC_IPV4_CHANGE: GlobeIcon,
};

const ICON_BY_KIND: Record<EventKind, LucideIcon> = {
  outage: WifiOffIcon,
  degraded: ActivityIcon,
  info: InfoIcon,
};

/** The icon for an event's cause, falling back to one for its kind. Thermal
 *  episodes arrive titled in plain words rather than as a firmware token. */
export function eventIcon(cause: string, kind: EventKind): LucideIcon {
  const byCause = cause ? ICON_BY_CAUSE[canonicalCause(cause)] : undefined;
  if (byCause) return byCause;
  if (/thermal|heat/i.test(cause)) return ThermometerIcon;
  return ICON_BY_KIND[kind];
}
