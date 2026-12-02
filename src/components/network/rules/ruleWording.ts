// How rules read back: cycles, time spans, sizes. Shared by every rule screen so
// a figure is never worded two ways.

import type { TFunction } from "i18next";
import { formatDuration, splitDuration, type MeterCycle } from "@core/dataMeter";

export { formatDuration, splitDuration };

export const GB = 1_000_000_000;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;

/** The day of the month the account's billing cycle turns over, or null with no
 *  account. Read as a local date. */
export function billingDayOf(cycles: { startDate: string }[] | undefined): number | null {
  const newest = cycles?.[cycles.length - 1];
  if (!newest?.startDate) return null;
  const day = new Date(newest.startDate).getDate();
  return Number.isFinite(day) && day >= 1 ? day : null;
}

export function cycleOptions(t: TFunction): { label: string; value: MeterCycle["kind"] }[] {
  return [
    { label: t("rules.cycleDaily"), value: "daily" },
    { label: t("rules.cycleWeekly"), value: "weekly" },
    { label: t("rules.cycleMonthly"), value: "monthly" },
    { label: t("rules.cycleBilling"), value: "billing" },
    { label: t("rules.cycleOnce"), value: "once" },
  ];
}

export function cycleLabel(cycle: MeterCycle, t: TFunction): string {
  switch (cycle.kind) {
    case "daily":
      return t("rules.cycleDaily");
    case "weekly":
      return t("rules.cycleWeekly");
    case "monthly":
      return t("rules.cycleMonthly");
    case "custom":
      return t("rules.cycleCustom", { count: cycle.days });
    case "billing":
      return t("rules.cycleBilling");
    case "once":
      return t("rules.cycleOnce");
  }
}

/** The seven weekday names, Sunday first (matching the stored weekday numbers). */
export function weekdayNames(locale: string, format: "long" | "short"): string[] {
  // 7 January 2024 was a Sunday.
  return Array.from({ length: 7 }, (_, offset) =>
    new Date(2024, 0, 7 + offset).toLocaleDateString(locale, { weekday: format }),
  );
}

/**
 * How long until a cycle ends: "within the hour", "in 3 hours", "tomorrow",
 * "in 5 days". `verb` picks the "ends …" or "resets …" wording. Null for a
 * cycle that never ends.
 */
function cycleEndsWording(
  endMs: number,
  nowMs: number,
  t: TFunction,
  verb: "ends" | "resets",
): string | null {
  if (!Number.isFinite(endMs)) return null;
  const hours = Math.max(0, Math.round((endMs - nowMs) / HOUR_MS));
  const days = Math.round(hours / 24);
  if (verb === "ends") {
    if (hours < 1) return t("rules.endsWithinHour");
    if (hours < 24) return t("rules.endsInHours", { count: hours });
    return days === 1 ? t("rules.endsTomorrow") : t("rules.endsInDays", { count: days });
  }
  if (hours < 1) return t("rules.resetsWithinHour");
  if (hours < 24) return t("rules.resetsInHours", { count: hours });
  return days === 1 ? t("rules.resetsTomorrow") : t("rules.resetsInDays", { count: days });
}

/** "in 5 days" / "tomorrow" — when a cycle ends. */
export function endsIn(endMs: number, nowMs: number, t: TFunction): string | null {
  return cycleEndsWording(endMs, nowMs, t, "ends");
}

/** The same span, worded for a cycle that resets. */
export function resetsIn(endMs: number, nowMs: number, t: TFunction): string | null {
  return cycleEndsWording(endMs, nowMs, t, "resets");
}

/** "under a minute" / "12 minutes" / "3 hours" / "2 days" until `endMs`. */
export function timeLeft(endMs: number, nowMs: number, t: TFunction): string | null {
  if (!Number.isFinite(endMs)) return null;
  const minutes = Math.max(0, Math.round((endMs - nowMs) / MINUTE_MS));
  if (minutes < 1) return t("rules.underAMinute");
  if (minutes < 60) return t("time.minutesSpan", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("time.hoursSpan", { count: hours });
  return t("time.daysSpan", { count: Math.round(hours / 24) });
}

/** The clock time a countdown running from now would end at. */
export function endsAtLabel(remainingMs: number, nowMs: number, locale: string): string {
  return new Date(nowMs + remainingMs).toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** GB as the field shows it: one decimal, none when it's whole. */
export function gigabytes(bytes: number): string {
  return (bytes / GB).toFixed(1).replace(/\.0$/, "");
}

/** The figure in the middle of the usage ring: MB under 1 GB, else GB. */
export function ringReading(bytes: number, t: TFunction): { value: string; unit: string } {
  const megabytes = Math.round(bytes / 1e6);
  if (megabytes < 1000) return { value: String(megabytes), unit: t("rules.ringMbUsed") };
  return { value: gigabytes(bytes), unit: t("rules.ringGbUsed") };
}

/** The schedule's next change: "Opens in 2 hours" etc. (label, then value). */
export function scheduleTurnLabel(
  rule: { windowBlocked?: boolean },
  dormant: boolean,
  t: TFunction,
): string {
  if (dormant) return t("rules.resumesInLabel");
  return rule.windowBlocked ? t("rules.opensInLabel") : t("rules.closesInLabel");
}

/** What the schedule means right now: not scheduled today, paused, or online. */
export function scheduleNowLabel(
  rule: { windowBlocked?: boolean },
  dormant: boolean,
  t: TFunction,
): string {
  if (dormant) return t("rules.notScheduled");
  return rule.windowBlocked ? t("rules.paused") : t("rules.online");
}
