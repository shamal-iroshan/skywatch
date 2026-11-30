import { describe, expect, test } from "vitest";
import { READOUT_SIZE, compactMbps, renderReadout, textWidth } from "./trayReadout";

describe("compactMbps", () => {
  test("one decimal under 10 Mb/s", () => {
    expect(compactMbps(0)).toBe("0.0");
    expect(compactMbps(4_240_000)).toBe("4.2");
    expect(compactMbps(9_940_000)).toBe("9.9");
  });

  test("whole numbers from 10 to 999 Mb/s", () => {
    expect(compactMbps(9_960_000)).toBe("10");
    expect(compactMbps(42_400_000)).toBe("42");
    expect(compactMbps(420_000_000)).toBe("420");
  });

  test("gigabit rates collapse to a G figure", () => {
    expect(compactMbps(1_200_000_000)).toBe("1G");
  });

  test("a negative or garbage rate reads as zero", () => {
    expect(compactMbps(-5)).toBe("0.0");
  });

  test("every value fits beside the arrow in a 16px icon", () => {
    for (const bps of [0, 4.2e6, 9.94e6, 10e6, 99e6, 420e6, 999e6, 1.2e9, 9.4e9]) {
      expect(4 + textWidth(compactMbps(bps))).toBeLessThanOrEqual(READOUT_SIZE);
    }
  });
});

describe("renderReadout", () => {
  const litPixels = (buffer: Buffer) => {
    let count = 0;
    for (let i = 3; i < buffer.length; i += 4) if (buffer[i] === 0xff) count++;
    return count;
  };

  test("draws a square BGRA bitmap at each scale", () => {
    const one = renderReadout(12e6, 3e6, 1);
    const two = renderReadout(12e6, 3e6, 2);
    expect([one.width, one.height, one.buffer.length]).toEqual([16, 16, 16 * 16 * 4]);
    expect([two.width, two.height, two.buffer.length]).toEqual([32, 32, 32 * 32 * 4]);
    // 2x is the same drawing with every pixel doubled.
    expect(litPixels(two.buffer)).toBe(litPixels(one.buffer) * 4);
  });

  test("the picture changes with the rates", () => {
    const a = renderReadout(12e6, 3e6, 1).buffer;
    const b = renderReadout(48e6, 3e6, 1).buffer;
    expect(a.equals(b)).toBe(false);
  });

  test("download is drawn blue and upload orange", () => {
    const { buffer } = renderReadout(0, 0, 1);
    // Left arm of the ↓ chevron (x=0, y=3) and tip of the ↑ chevron (x=1, y=10).
    const at = (x: number, y: number) =>
      Array.from(buffer.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 4));
    expect(at(0, 3)).toEqual([0xe9, 0xa5, 0x0e, 0xff]);
    expect(at(1, 10)).toEqual([0x16, 0x73, 0xf9, 0xff]);
  });
});
