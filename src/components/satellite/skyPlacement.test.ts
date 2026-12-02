import { describe, expect, it } from "vitest";
import type { SatelliteSky } from "../../lib/satellites";
import {
  BEAM_FLOATS_PER_VERTEX,
  SATELLITE_SHELL,
  TRAIL_FLOATS_PER_VERTEX,
  lookAnglesToWorld,
  ribbonSide,
  satelliteBasis,
  toScreen,
  writeBeamVertices,
  writeTrailVertices,
  type Vec3,
} from "./skyPlacement";

const close = (actual: number[], expected: number[]) =>
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 6));

describe("lookAnglesToWorld", () => {
  // Scene axes: x = east, y = up, z = south.
  const radius = SATELLITE_SHELL * 1.12; // at the 550 km reference range

  it("puts the zenith straight up", () => {
    close(lookAnglesToWorld(0, 90, 550), [0, radius, 0]);
  });

  it("puts north on the horizon at -z and east at +x", () => {
    close(lookAnglesToWorld(0, 0, 550), [0, 0, -radius]);
    close(lookAnglesToWorld(90, 0, 550), [radius, 0, 0]);
  });

  it("pushes farther satellites out along the same direction", () => {
    const near = lookAnglesToWorld(45, 30, 550);
    const far = lookAnglesToWorld(45, 30, 1100);
    expect(Math.hypot(...far)).toBeGreaterThan(Math.hypot(...near));
    close(
      far.map((v) => v / Math.hypot(...far)),
      near.map((v) => v / Math.hypot(...near)),
    );
  });
});

describe("satelliteBasis", () => {
  it("builds an orthonormal frame without an attitude yet", () => {
    const at: Vec3 = [1, 2, 0.5];
    const { right, up, forward } = satelliteBasis({} as SatelliteSky, at);
    for (const v of [right, up, forward]) expect(Math.hypot(...v)).toBeCloseTo(1, 6);
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    expect(dot(right, up)).toBeCloseTo(0, 6);
    expect(dot(up, forward)).toBeCloseTo(0, 6);
    expect(dot(right, forward)).toBeCloseTo(0, 6);
    // Up points away from the dish.
    close(
      up,
      at.map((v) => v / Math.hypot(...at)),
    );
  });
});

describe("ribbons", () => {
  it("faces the camera: the side vector is perpendicular to the line of sight", () => {
    const point: Vec3 = [0, 1, 0];
    const eye = [3, 1, 0];
    const side = ribbonSide(point, [0, 0, 1], eye);
    expect(side[0] * 3).toBeCloseTo(0, 6);
  });

  it("writes six beam vertices", () => {
    const out = new Float32Array(6 * BEAM_FLOATS_PER_VERTEX).fill(Number.NaN);
    writeBeamVertices(out, [0, 0, 0], [0, 2, 0], [3, 1, 0]);
    expect(out.every(Number.isFinite)).toBe(true);
    // The "along" channel is 0 at the dish and 1 at the satellite.
    const along = [4, 9, 14, 19, 24, 29].map((i) => out[i]);
    expect(along).toEqual([0, 1, 1, 0, 1, 0]);
  });

  it("writes two triangles per trail segment and skips single points", () => {
    const out = new Float32Array(1000);
    const trail: Vec3[] = [
      [0, 1, 0],
      [0.1, 1, 0],
      [0.2, 1, 0],
    ];
    const floats = writeTrailVertices(out, [trail, [[0, 1, 0]]], [0, 0, 5]);
    expect(floats).toBe(2 * 6 * TRAIL_FLOATS_PER_VERTEX);
  });
});

describe("toScreen", () => {
  it("maps the centre of clip space to the centre of the canvas", () => {
    const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(toScreen(identity, [0, 0, 0], 200, 100)).toEqual({ x: 100, y: 50, behind: false });
  });

  it("reports points behind the camera", () => {
    const flip = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1]);
    expect(toScreen(flip, [0, 0, 0], 200, 100).behind).toBe(true);
  });
});
