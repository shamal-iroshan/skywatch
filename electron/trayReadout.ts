// The Windows and Linux throughput readout, drawn into the tray icon itself.
//
// macOS can print text beside a menu-bar icon (Tray.setTitle); Windows and Linux
// can't, and their tray slots are square — and small (GNOME draws them at about
// 16–22 px). So the readout becomes the icon: two rows of digits in a 4×7 pixel
// font that fills the icon's height, download in blue on top and upload in
// orange below, in megabits per second. Colour and position say which is which
// (the same blue/orange as the dashboard); there is no room for arrows at a
// readable size. The tooltip carries "↓ … ↑ …" with units.
//
// Pure: it returns raw BGRA bitmaps (the order nativeImage.createFromBitmap
// expects) and pulls in no Electron, so it can be tested on its own.

/** A pixel glyph seven rows tall (4 wide, the dot 1), one string per row, "#" lit. */
type Glyph = readonly string[];

const GLYPHS: Record<string, Glyph> = {
  "0": [".##.", "#..#", "#..#", "#..#", "#..#", "#..#", ".##."],
  "1": ["..#.", ".##.", "..#.", "..#.", "..#.", "..#.", ".###"],
  "2": [".##.", "#..#", "...#", "..#.", ".#..", "#...", "####"],
  "3": ["###.", "...#", "...#", ".##.", "...#", "...#", "###."],
  "4": ["#..#", "#..#", "#..#", "####", "...#", "...#", "...#"],
  "5": ["####", "#...", "###.", "...#", "...#", "#..#", ".##."],
  "6": [".##.", "#...", "#...", "###.", "#..#", "#..#", ".##."],
  "7": ["####", "...#", "..#.", "..#.", ".#..", ".#..", ".#.."],
  "8": [".##.", "#..#", "#..#", ".##.", "#..#", "#..#", ".##."],
  "9": [".##.", "#..#", "#..#", ".###", "...#", "...#", ".##."],
  G: [".##.", "#...", "#...", "#.##", "#..#", "#..#", ".###"],
  ".": [".", ".", ".", ".", ".", ".", "#"],
};

/** Logical icon size; the bitmap is this times the scale factor. */
export const READOUT_SIZE = 16;
const GLYPH_HEIGHT = 7;
const LETTER_SPACING = 1;
// Two 7px rows with a 2px gap fill the 16px icon top to bottom.
const ROW_TOPS = [0, 9] as const;

// Mid-tone blue and orange: readable on both a dark and a light taskbar. Same hues
// as the app's download/upload series.
const DOWN_RGB = [0x0e, 0xa5, 0xe9] as const;
const UP_RGB = [0xf9, 0x73, 0x16] as const;

/**
 * Megabits per second in at most three glyphs, so a row fits the 16px icon:
 * "0.0"–"9.9", then "10"–"999", then "1G"+ for gigabit links.
 */
export function compactMbps(bitsPerSecond: number): string {
  const mbps = Math.max(0, bitsPerSecond) / 1e6;
  if (mbps < 9.95) return mbps.toFixed(1);
  if (mbps < 999.5) return String(Math.round(mbps));
  return `${Math.round(mbps / 1000)}G`;
}

function glyphWidth(glyph: Glyph): number {
  return glyph[0].length;
}

/** Width in logical pixels of a run of glyphs, spacing included. */
export function textWidth(text: string): number {
  let width = 0;
  for (const char of text) width += glyphWidth(GLYPHS[char]) + LETTER_SPACING;
  return Math.max(0, width - LETTER_SPACING);
}

function paintGlyph(
  pixels: Uint8Array,
  size: number,
  scale: number,
  glyph: Glyph,
  left: number,
  top: number,
  rgb: readonly [number, number, number],
): void {
  for (let row = 0; row < GLYPH_HEIGHT; row++) {
    const line = glyph[row];
    for (let col = 0; col < line.length; col++) {
      if (line[col] !== "#") continue;
      // Each logical pixel becomes a scale×scale block, so 2x stays crisp.
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const x = (left + col) * scale + dx;
          const y = (top + row) * scale + dy;
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          const offset = (y * size + x) * 4;
          pixels[offset] = rgb[2]; // B
          pixels[offset + 1] = rgb[1]; // G
          pixels[offset + 2] = rgb[0]; // R
          pixels[offset + 3] = 0xff; // A
        }
      }
    }
  }
}

/** One row of digits, right-aligned so the figures line up as they change. */
function paintRow(
  pixels: Uint8Array,
  size: number,
  scale: number,
  value: string,
  top: number,
  rgb: readonly [number, number, number],
): void {
  let left = READOUT_SIZE - textWidth(value);
  for (const char of value) {
    const glyph = GLYPHS[char];
    if (!glyph) continue;
    paintGlyph(pixels, size, scale, glyph, left, top, rgb);
    left += glyphWidth(glyph) + LETTER_SPACING;
  }
}

/**
 * The readout as a BGRA bitmap, `READOUT_SIZE * scale` pixels square, transparent
 * everywhere but the two rows.
 */
export function renderReadout(
  downBps: number,
  upBps: number,
  scale: 1 | 2,
): { buffer: Buffer; width: number; height: number } {
  const size = READOUT_SIZE * scale;
  const pixels = new Uint8Array(size * size * 4);
  paintRow(pixels, size, scale, compactMbps(downBps), ROW_TOPS[0], DOWN_RGB);
  paintRow(pixels, size, scale, compactMbps(upBps), ROW_TOPS[1], UP_RGB);
  return { buffer: Buffer.from(pixels), width: size, height: size };
}
