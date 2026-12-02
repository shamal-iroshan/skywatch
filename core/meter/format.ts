// How allowances and timers are written in alerts and on the rule cards. Shared
// so an alert and the card that raised it word things the same way.

/** "12.5 GB" / "1.20 TB". */
export function formatAllowance(bytes: number): string {
  return bytes >= 1e12 ? `${(bytes / 1e12).toFixed(2)} TB` : `${(bytes / 1e9).toFixed(1)} GB`;
}

export function splitDuration(totalMs: number): { hours: number; minutes: number } {
  const whole = Math.max(0, Math.round(totalMs / 60_000));
  return { hours: Math.floor(whole / 60), minutes: whole % 60 };
}

/** "1h 20m" / "45m" / "2h". */
export function formatDuration(totalMs: number): string {
  const { hours, minutes } = splitDuration(totalMs);
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}
