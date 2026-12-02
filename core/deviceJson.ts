// The JSON shapes of the dish's and router's gRPC replies, as protobuf-es's
// proto3 JSON mapping produces them (uint64 fields arrive as strings), plus a
// few helpers for reading them.

export interface DishDeviceInfoJson {
  id?: string;
  hardwareVersion?: string;
  softwareVersion?: string;
  countryCode?: string;
  bootcount?: number;
}

export interface DishObstructionStatsJson {
  fractionObstructed?: number;
  validS?: number;
  avgProlongedObstructionIntervalS?: number | "NaN" | "Infinity";
  patchesValid?: number;
}

export interface DishAlignmentStatsJson {
  tiltAngleDeg?: number;
  boresightAzimuthDeg?: number;
  boresightElevationDeg?: number;
  desiredBoresightAzimuthDeg?: number;
  desiredBoresightElevationDeg?: number;
  attitudeEstimationState?: string;
  attitudeUncertaintyDeg?: number;
  /** "HAS_ACTUATORS_NO" on electronically-steered kits, "HAS_ACTUATORS_YES" on motorized. */
  hasActuators?: string;
  /** What the motors are doing ("ACTUATOR_STATE_TILT", …). Absent means the zero
   *  value, ACTUATOR_STATE_IDLE — which is why a dish that sends nothing here
   *  still reads "Idle" in the official app. */
  actuatorState?: string;
}

export interface DishGpsStatsJson {
  gpsValid?: boolean;
  gpsSats?: number;
  /** Position/navigation filter state, e.g. "FILTER_CONVERGED". */
  pntFilterConvergenceState?: string;
}

/** The dish's orientation as a unit quaternion (NED → dish frame). */
export interface DishQuaternionJson {
  qScalar?: number;
  qX?: number;
  qY?: number;
  qZ?: number;
}

/** Per-subsystem readiness flags; all true = fully online. */
export interface DishReadyStatesJson {
  scp?: boolean;
  l1l2?: boolean;
  xphy?: boolean;
  aap?: boolean;
  rf?: boolean;
}

export interface DishStatusJson {
  deviceInfo?: DishDeviceInfoJson;
  deviceState?: { uptimeS?: string };
  obstructionStats?: DishObstructionStatsJson;
  alerts?: Record<string, boolean>;
  downlinkThroughputBps?: number;
  uplinkThroughputBps?: number;
  popPingLatencyMs?: number;
  popPingDropRate?: number;
  boresightAzimuthDeg?: number;
  boresightElevationDeg?: number;
  stowRequested?: boolean;
  gpsStats?: DishGpsStatsJson;
  ethSpeedMbps?: number;
  classOfService?: string;
  softwareUpdateState?: string;
  alignmentStats?: DishAlignmentStatsJson;
  connectedRouters?: string[];
  /** Routers the dish is currently talking to, keyed by the same DeviceId the
   *  cloud telemetry uses ("Router-<hex>"), with the dish's own view of when it
   *  last heard from each. The account panel reads this so a mesh node — which
   *  has no LAN address of its own to poll — still gets a live dot rather than
   *  waiting on the cloud's ~2-minute upload cycle. A node that is down is
   *  dropped from the map entirely (verified 2026-07-29: a mesh unit dark for
   *  2.7 days was absent while the controller was listed). */
  downstreamRouters?: Record<string, { role?: string; lastSeen?: string }>;
  dlBandwidthRestrictedReason?: string;
  ulBandwidthRestrictedReason?: string;
  isSnrAboveNoiseFloor?: boolean;
  /** Set when SNR has stayed low long enough to look like weather, not a blip —
   *  the flag behind the dish's own RAIN_SNR_PERSISTENTLY_LOW alert. Absent
   *  (proto3 drops false) means the signal is holding. */
  isSnrPersistentlyLow?: boolean;
  /** Per-subsystem online flags — which stage is up while the dish boots. */
  readyStates?: DishReadyStatesJson;
  /** Seconds until a pending software-update reboot is possible; −1 = none pending. */
  secondsUntilSwupdateRebootPossible?: number;
  /** NAT state, e.g. "NAT_DISABLED" in bypass mode. */
  natFlag?: string;
  /** Dish attitude as a quaternion — more precise than the two boresight angles. */
  ned2dishQuaternion?: DishQuaternionJson;
  /** Motorized ("HAS_ACTUATORS_YES") vs electronically-steered ("HAS_ACTUATORS_NO"). */
  hasActuators?: string;
  /** How the kit is licensed to move: "STATIONARY", "NOMADIC" or "MOBILE".
   *  Absent means STATIONARY — proto3 drops the zero value — which is why a
   *  fixed install never sends it. A MOBILE kit is allowed to aim all the way to
   *  zenith, so the alignment band ceiling depends on this. */
  mobilityClass?: string;
}

export interface DishOutageJson {
  cause?: string;
  startTimestampNs?: string;
  durationNs?: string;
  didSwitch?: boolean;
}

export interface DishEventJson {
  severity?: string;
  reason?: string;
  startTimestampNs?: string;
  durationNs?: string;
  /** Only on the router's CLIENT_SWITCHING_BAND events. */
  clientSwitchingBandMetadata?: { clientId?: number; fromBand?: string; toBand?: string };
}

export interface DishHistoryJson {
  current?: string | number;
  popPingDropRate?: number[];
  popPingLatencyMs?: number[];
  downlinkThroughputBps?: number[];
  uplinkThroughputBps?: number[];
  powerIn?: number[];
  outages?: DishOutageJson[];
  eventLog?: { events?: DishEventJson[] };
}

export interface DishLocationJson {
  lla?: { lat?: number; lon?: number; alt?: number };
  source?: string;
}

/** How the obstruction grid is oriented. FRAME_EARTH is north-up; FRAME_UT
 *  is dish-relative (bottom-center is the boresight azimuth). Mini kits on
 *  roam typically report FRAME_UT; a Standard on a fixed site reports FRAME_EARTH. */
export type ObstructionMapReferenceFrame = "FRAME_UNKNOWN" | "FRAME_EARTH" | "FRAME_UT";

export interface DishObstructionMapJson {
  numRows?: number;
  numCols?: number;
  snr?: number[];
  maxThetaDeg?: number;
  mapReferenceFrame?: ObstructionMapReferenceFrame;
}

// ---------- config / diagnostics shapes ----------

export type SnowMeltMode = "AUTO" | "ALWAYS_ON" | "ALWAYS_OFF";

/** Writable dish knobs (proto3 JSON field names). Every set is partial: only
    the fields present are applied, via their matching apply_* flags. */
export interface DishConfigJson {
  snowMeltMode?: SnowMeltMode;
  locationRequestMode?: "NONE" | "LOCAL";
  levelDishMode?: "TILT_LIKE_NORMAL" | "FORCE_LEVEL";
  powerSaveStartMinutes?: number;
  powerSaveDurationMinutes?: number;
  powerSaveMode?: boolean;
  swupdateRebootHour?: number;
  swupdateThreeDayDeferralEnabled?: boolean;
}

/** config field → its apply_* flag (both sides proto3 JSON names). Exported so
 *  a cloud-authenticated write can build the identical payload — current
 *  firmware refuses this config write over the LAN. */
export const CONFIG_APPLY_FLAG: Record<keyof DishConfigJson, string> = {
  snowMeltMode: "applySnowMeltMode",
  locationRequestMode: "applyLocationRequestMode",
  levelDishMode: "applyLevelDishMode",
  powerSaveStartMinutes: "applyPowerSaveStartMinutes",
  powerSaveDurationMinutes: "applyPowerSaveDurationMinutes",
  powerSaveMode: "applyPowerSaveMode",
  swupdateRebootHour: "applySwupdateRebootHour",
  swupdateThreeDayDeferralEnabled: "applySwupdateThreeDayDeferralEnabled",
};

export interface DishDiagnosticsJson {
  id?: string;
  hardwareVersion?: string;
  softwareVersion?: string;
  alerts?: Record<string, unknown>;
  disablementCode?: string;
  hardwareSelfTest?: string;
  alignmentStats?: DishAlignmentStatsJson;
}

export interface WifiBasicServiceSetJson {
  bssid?: string;
  ssid?: string;
  band?: string;
  ifaceName?: string;
}

export interface WifiLanNetworkJson {
  ipv4?: string;
  domain?: string;
  basicServiceSets?: WifiBasicServiceSetJson[];
}

/** A mesh node the router has been paired with, keyed in `meshConfigs` by the
 *  node's `deviceId` (same "Router-<hex>" namespace the client list reports).
 *  Entries persist across disconnects, so this is the roster of *known* nodes —
 *  whether one is currently up is decided by the live client list. */
export interface WifiMeshNodeJson {
  displayName?: string;
  auth?: string;
  hardwareVersion?: string;
  lastConnected?: string;
}

export interface WifiNetworkConfigJson {
  countryCode?: string;
  /** The DNS servers the router forwards to. Absent means Starlink's own — proto3
   *  omits an empty repeated field, so absent and empty are the same answer. */
  nameservers?: string[];
  /** True when this kit is not permitted to set custom DNS at all. */
  customDnsDisabled?: boolean;
  networks?: WifiLanNetworkJson[];
  meshConfigs?: Record<string, WifiMeshNodeJson>;
  clientConfigs?: WifiClientConfigJson[];
  boot?: { evenSideSoftwareVersion?: string; oddSideSoftwareVersion?: string; lastReason?: string };
  [key: string]: unknown;
}

export interface WifiBlockRangeJson {
  startMinutes?: number;
  endMinutes?: number;
}

export interface WifiWeeklyBlockScheduleJson {
  blockRanges?: WifiBlockRangeJson[];
  groupId?: string;
}

export interface WifiClientConfigJson {
  clientId?: number;
  macAddress?: string;
  givenName?: string;
  weeklyBlockSchedules?: WifiWeeklyBlockScheduleJson[];
  groupId?: string;
  [key: string]: unknown;
}

export interface WifiClientStatsJson {
  bytes?: string;
  rateMbps?: number;
  bandwidth?: number;
  nss?: number;
  mcs?: number;
  /** proto3 JSON encodes a NaN double as the *string* "NaN" — the router does
   *  this on quiet clients — so these are never safely arithmetic. Read them
   *  through throughputMbps(). */
  throughputMbpsLast1mAvg?: number | "NaN";
  throughputMbpsLast15sAvg?: number | "NaN";
}

/** A reading only if it is really a number: rejects undefined and the "NaN" string. */
export function finiteMbps(value: number | "NaN" | undefined): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * Point-in-time rate for one direction, the fallback when the exact byte-delta
 * rate is unavailable. The 15s average is preferred over the 1-minute one: the
 * shorter window sits closer to the current rate, and txStats carries no 1m field
 * at all — preferring 1m would smooth download over 60s while upload rode a 15s
 * window on the same chart. The 1m average is only a further fallback, and the
 * "NaN" string the router emits on quiet clients is rejected either way.
 */
export function throughputMbps(stats: WifiClientStatsJson | undefined): number {
  return (
    finiteMbps(stats?.throughputMbpsLast15sAvg) ?? finiteMbps(stats?.throughputMbpsLast1mAvg) ?? 0
  );
}

export interface WifiClientJson {
  name?: string;
  givenName?: string;
  macAddress?: string;
  ipAddress?: string;
  ipv6Addresses?: string[];
  signalStrength?: number;
  snr?: number;
  iface?: string;
  ifaceName?: string;
  channelWidth?: number;
  role?: string;
  deviceId?: string;
  upstreamMacAddress?: string;
  hopsFromController?: number;
  /** Router's estimate of the link back to the controller, per direction. On a
   *  mesh node this is the backhaul everything it relays has to fit through —
   *  measured at ~320/1000 Mbps on 5 GHz and ~216/187 after it fell to 2.4 GHz.
   *  Absent on the controller itself, which has no upstream radio link. */
  estRxRateMbpsFromController?: number;
  estTxRateMbpsFromController?: number;
  associatedTimeS?: number;
  secondsUntilDhcpLeaseExpires?: number;
  dhcpLeaseActive?: boolean;
  /** Router's internal id for this client — the number the app prints under the
   *  device name. Reissued whenever the MAC changes, which on a phone or laptop
   *  using a private Wi-Fi address includes an ordinary rotation. */
  clientId?: number;
  /** Per-client 32-byte hex the router derives from something it does not expose:
   *  devices behind one vendor-masked MAC each get a distinct value, so it is not
   *  a hash of the address we are given. Whether it survives a MAC rotation is
   *  unproven — recorded so a rotation answers it, and safe to trust on a match
   *  either way, since a match can at worst mean the same full MAC. */
  captiveClientId?: string;
  /** Seconds since the client last passed traffic. Omitted (proto3 drops zeros)
   *  while data is flowing, so `undefined` means "active right now". */
  noDataIdleS?: number;
  /** True while the device is paused (its internet blocked). A manual pause is a
   *  whole-week `_permanent` block schedule in its clientConfig; the router
   *  surfaces the live effect here. Set from the app (LAN writes are denied), but
   *  readable locally — see wifiConfig.clientConfigs[].weeklyBlockSchedules. */
  blocked?: boolean;
  /** Cumulative per-client totals, in megabytes despite the name.
   *
   *  Not interchangeable with rxStats.bytes / txStats.bytes: these appear to
   *  count WAN-attributed traffic only, where the byte counters count everything
   *  crossing the radio. They diverge by large factors in either direction, so
   *  a device's totals are read from the byte counters. On a client whose
   *  traffic is nearly all WAN — a downstream router — the two agree, which
   *  makes the difference easy to miss.
   *
   *  A wired client has empty rxStats/txStats and only these, which is why its
   *  usage reads blank rather than a different quantity under the same label.
   *
   *  Guard anything built on them: a client has been seen reporting ~3.7e9. */
  uploadMb?: number;
  downloadMb?: number;
  rxStats?: WifiClientStatsJson;
  txStats?: WifiClientStatsJson;
  /** Sent as `true` where the router counts the client and omitted where it does
   *  not, so absent means no. The only thing telling a device that has moved no
   *  bytes yet from a wired one, which carries empty stats blocks and no flag. */
  rxStatsValid?: boolean;
  txStatsValid?: boolean;
}

/** Whether the router keeps byte counters for this client at all. False for a
 *  wired one, whose usage therefore cannot be metered on this firmware. */
export function clientHasCounters(client: WifiClientJson): boolean {
  return (
    client.rxStatsValid === true ||
    client.txStatsValid === true ||
    client.rxStats?.bytes !== undefined ||
    client.txStats?.bytes !== undefined
  );
}

/** The router's own get_status. Its alerts are a different set from the dish's. */
export interface WifiStatusJson {
  deviceInfo?: DishDeviceInfoJson;
  deviceState?: { uptimeS?: string };
  alerts?: Record<string, boolean>;
  pingLatencyMs?: number;
  dishPingLatencyMs?: number;
  popPingLatencyMs?: number;
  /** Share of the router's own pings to the PoP lost over a rolling five
   *  minutes, 0–1, computed by the router. The safe source for router ping
   *  success: it rides the get_status reply already polled everywhere, unlike
   *  get_ping (1009), which rebooted the router every time it was polled
   *  (2026-07-20, three trials at three cadences). Absent means the proto3
   *  zero — no drops — not "unsupported": this firmware sends the field.
   *  NOTE the lowercase trailing `m`: the LAN reply spells it `5m`, unlike the
   *  app's cloud debug dump (`5M`) — verified by probe on this firmware. */
  popPingDropRate5m?: number;
  ipv4WanAddress?: string;
}

/** The router's per-radio Wi-Fi stats — the only real temperatures on this LAN.
 *  Only `temp2` is populated on current firmware; `temp` is absent. */
export interface RadioStatsJson {
  radioStats?: Array<{
    band?: string;
    thermalStatus?: { temp?: number; temp2?: number; dutyCycle?: number };
  }>;
}
