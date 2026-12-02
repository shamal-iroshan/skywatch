// Dish and router event reasons: one stable token per reason, what kind of
// event it is (outage, degraded or info), and its label and tip for display.

import type { TFunction } from "i18next";
import type { TranslationKey } from "./i18n/resources";

// Dish event/outage reasons arrive as raw enums (EVENT_REASON_*, DishOutage
// .Cause). We STORE them raw — the enum is the stable identity used for dedup —
// and translate to a human label only at display (outageEventMeta). Keeping
// display text out of the persisted data is what stops a rename from forking one
// event into duplicate rows, and lets the labels match the official app.

/** Reduce a raw enum — or a label a prior build already humanized and persisted —
 *  to one stable token, so the same event dedupes regardless of which spelling
 *  reached us. */
export function canonicalCause(cause: string): string {
  return cause
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_")
    .replace(/^EVENT_REASON_/, "")
    .replace(/^OUTAGE_/, "")
    .replace(/^UT_ALERT_/, "");
}

/**
 * What actually happened, as opposed to what raised it. Both devices write to
 * one event log and most of what lands there is not an outage: the router logs
 * a failed keepalive ping the same way the dish logs a total loss of service.
 * Banding all of it red told the reader the internet was down while their own
 * throughput chart, directly above, showed traffic still flowing.
 *
 * So the kind is what surfaces read, never the duration or the severity:
 *  - `outage`   — service was down. The only kind that earns a red band.
 *  - `degraded` — a link was impaired while traffic kept flowing (a keepalive
 *                 ping going unanswered, elevated packet loss). Worth logging,
 *                 never worth claiming an outage for.
 *  - `info`     — notable but nothing was wrong (a device changing Wi-Fi band).
 */
export type EventKind = "outage" | "degraded" | "info";

export interface OutageMeta {
  /** Row title. */
  label: string;
  /** Plain-language "what this was", shown in the row's info dot. */
  tip?: string;
  /** What happened, decided here so no surface has to infer it from a token. */
  kind: EventKind;
}

// Canonical token → what the event was. The wording lives in the catalog under
// `events.<TOKEN>.label` / `.tip`, resolved with the caller's t(). Distinct per
// cause (not collapsed): each keeps its own meaning, with the raw dish jargon
// explained in the tip. `tip: false` marks the few that have none.
const OUTAGE_KIND: Record<string, EventKind> = {
  NO_PINGS: "outage",
  NO_DOWNLINK: "outage",
  NO_SATS: "outage",
  NO_SCHEDULE: "outage",
  UNKNOWN: "outage",
  OBSTRUCTED: "outage",
  THERMAL_SHUTDOWN: "outage",
  RAIN_SNR_PERSISTENTLY_LOW: "outage",
  // A prior build persisted this label before we stored raw enums; keep it as an
  // alias so those rows still resolve to the same meaning and dedupe.
  WEAK_SIGNAL_FROM_WEATHER: "outage",
  BOOTING: "outage",
  SKY_SEARCH: "outage",
  ACTUATOR_ACTIVITY: "outage",
  STOWED: "outage",
  SLEEPING: "outage",
  CABLE_TEST: "outage",
  INHIBIT_RF: "outage",
  // Router (wifi_get_history) events. The rest of the EventReason set auto-cleans
  // via prettifyToken ("Router software update", "Router reboot", …); only these
  // need bespoke wording.
  ROUTER_POWER_CYCLE: "info",
  CLIENT_SWITCHING_BAND: "info",
  // prettifyToken renders this one as "Eth no link", which explains nothing.
  ETH_NO_LINK: "outage",
  // The router logs these into the same event log the dish writes outages to,
  // which is why the kind matters more here than anywhere: none of the four
  // below is an outage, and three of them ran for half a minute or more while
  // throughput carried on uninterrupted.
  ROUTER_POP_IPV4_PING_DROP: "degraded",
  ROUTER_POP_IPV6_PING_DROP: "degraded",
  ROUTER_DISH_PING_DROP: "degraded",
  HIGH_DOWNLINK_PACKET_LOSS: "degraded",
  CLIENT_SWITCHING_UPSTREAM_MAC: "info",
  ROUTER_PUBLIC_IPV4_CHANGE: "info",
};

/** Sentence-case an unmapped enum token ("SOME_NEW_THING" → "Some new thing"). */
function prettifyToken(token: string): string {
  const words = token
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\bsnr\b/g, "SNR");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Display metadata for an event's cause. Dish enums (raw, or a legacy humanized
 *  string) map to the catalogue; an already-human label (thermal episodes) passes
 *  through as its own title with no tip. */
export function outageEventMeta(cause: string, t: TFunction): OutageMeta {
  if (!cause) return { label: t("events.unknown"), kind: "info" };
  const token = canonicalCause(cause);
  const kind = OUTAGE_KIND[token];
  if (kind) {
    return {
      label: t(`events.${token}.label` as TranslationKey),
      tip: t(`events.${token}.tip` as TranslationKey),
      kind,
    };
  }
  const bare = cause.replace(/^EVENT_REASON_/, "");
  return {
    label: /^[A-Z0-9_]+$/.test(bare) ? prettifyToken(token) : cause,
    // A token no catalogue knows still has to be given a kind, and the firmware
    // namespaces its own: only OUTAGE_* means service stopped. Everything else
    // defaults to `info` rather than `outage` — an unrecognised token painting a
    // red band across the charts is exactly the bug this kind exists to end, and
    // under-claiming a new event is the cheaper mistake. Add it to the catalogue
    // when one shows up (it will read as a bare prettified token until then).
    kind: /^EVENT_REASON_OUTAGE_|^OUTAGE_/.test(cause) ? "outage" : "info",
  };
}

/** What the event was, for surfaces that treat outages differently from the
 *  link and informational events sharing the same log. */
export function outageEventKind(cause: string): EventKind {
  return (
    knownEventKind(cause) ?? (/^EVENT_REASON_OUTAGE_|^OUTAGE_/.test(cause) ? "outage" : "info")
  );
}

/** The catalogued kind, or undefined for a cause the catalogue does not know:
 *  a new firmware token, or a row titled in plain words (thermal episodes). */
export function knownEventKind(cause: string): EventKind | undefined {
  return OUTAGE_KIND[canonicalCause(cause)];
}

/**
 * Unroll the dish's ring buffer. `current` counts samples written since boot;
 * each array holds the last `arrayLength` samples at one sample per second,
 * where absolute sample counter `c` lives at index `c % arrayLength`. The
 * newest sample is pinned to `nowMs`.
 */
