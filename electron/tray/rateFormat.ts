// Rate formatting for the macOS menu-bar title and the Windows floating widget.
// Pure functions, so they can be tested without Electron.

/**
 * Compact bitrate for the menu bar: "1.2Mb/s", "340Kb/s", "2.0Gb/s". Input is
 * bits per second. Same thresholds as src/lib/format.ts; "b/s" because, unlike
 * the dashboard tiles, the menu bar has no label saying it's a rate.
 */
export function formatMenuBarRate(bitsPerSecond: number): string {
  if (bitsPerSecond >= 1e9) return `${(bitsPerSecond / 1e9).toFixed(1)}Gb/s`;
  if (bitsPerSecond >= 1e6) return `${(bitsPerSecond / 1e6).toFixed(1)}Mb/s`;
  return `${Math.round(bitsPerSecond / 1e3)}Kb/s`;
}

/** The same rate with a space before the unit ("1.2 Mb/s"), where there's room. */
export function formatSpacedRate(bitsPerSecond: number): string {
  return formatMenuBarRate(bitsPerSecond).replace(/(?=[KMG]b\/s$)/, " ");
}
