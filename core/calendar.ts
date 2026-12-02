// Local-time calendar boundaries (system timezone). Built with Date's own
// arithmetic rather than fixed millisecond steps, so daylight-saving days of 23
// or 25 hours still land on midnight.

export const DAY_MS = 86_400_000;

/** Local midnight of the day `atMs` falls in, or `daysBack` days earlier. */
export function startOfDay(atMs: number, daysBack = 0): number {
  const date = new Date(atMs);
  date.setHours(0, 0, 0, 0);
  if (daysBack !== 0) date.setDate(date.getDate() - daysBack);
  return date.getTime();
}

/** Local midnight on the 1st of the month `atMs` falls in, or `monthsBack` earlier. */
export function startOfMonth(atMs: number, monthsBack = 0): number {
  const date = new Date(atMs);
  date.setHours(0, 0, 0, 0);
  date.setDate(1);
  if (monthsBack !== 0) date.setMonth(date.getMonth() - monthsBack);
  return date.getTime();
}

/** Local midnight on 1 January of the year `atMs` falls in. */
export function startOfYear(atMs: number): number {
  const date = new Date(atMs);
  date.setHours(0, 0, 0, 0);
  date.setMonth(0, 1);
  return date.getTime();
}

/**
 * Local midnight on `day` of the month `atMs` falls in (shifted by
 * `monthOffset`). A day past the month's end lands on its last day, so
 * "the 31st" still exists in June.
 */
export function dayOfMonth(atMs: number, day: number, monthOffset = 0): number {
  const date = new Date(atMs);
  date.setHours(0, 0, 0, 0);
  date.setDate(1);
  date.setMonth(date.getMonth() + monthOffset);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return date.getTime();
}

/** The local month as one number, `year * 12 + month`. */
export function monthIndex(atMs: number): number {
  const date = new Date(atMs);
  return date.getFullYear() * 12 + date.getMonth();
}

/** Epoch milliseconds to whole epoch seconds. */
export function toEpochSec(ms: number): number {
  return Math.floor(ms / 1000);
}
