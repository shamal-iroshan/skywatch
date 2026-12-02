// Where things go in the sky scene: satellites from look angles, their trails
// and orientation, camera-facing ribbons (trails and the serving beam), and the
// projection back to screen pixels. Pure maths, no WebGL.
//
// Scene axes: x = east, y = up, z = south. Dome dots sit at radius 1.

import { advanceLookAngles, type SatelliteSky } from "../../lib/satellites";
import { cross, normalize, type Vec3 } from "../../lib/vec3";

export type { Vec3 };

/** A scene position in CSS pixels, with `behind` set when it's behind the camera. */
export interface ScreenPoint {
  x: number;
  y: number;
  behind: boolean;
}

/** The constellation shell's base radius (the dome is 1). */
export const SATELLITE_SHELL = 2;

/** Points along each trail, and the time between them. */
export const TRAIL_MAX_POINTS = 12;
const TRAIL_INTERVAL_MS = 550;

/** Sky samples arrive at ~10 Hz; positions are extrapolated at most this far. */
const MAX_EXTRAPOLATION_S = 0.25;

/** Look angles to a scene point. Azimuth and elevation give the true direction;
 *  range only sets how far out along it the craft is drawn (cosmetic). */
export function lookAnglesToWorld(azimuthDeg: number, elevationDeg: number, rangeKm: number): Vec3 {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  const radius = SATELLITE_SHELL * (1.12 + (Math.max(rangeKm, 550) / 550 - 1) * 0.26);
  return [
    Math.cos(el) * Math.sin(az) * radius,
    Math.sin(el) * radius,
    -Math.cos(el) * Math.cos(az) * radius,
  ];
}

/** Seconds since the sample was taken, clamped to [0, MAX_EXTRAPOLATION_S]. */
function sampleAge(sat: SatelliteSky, nowMs: number): number {
  return Math.min(MAX_EXTRAPOLATION_S, Math.max(0, (nowMs - sat.sampledAtMs!) / 1000));
}

/**
 * Where a satellite is drawn now. Its look angles are advanced from the sample
 * to `nowMs` by its velocity: samples come at ~10 Hz and frames at 60, so
 * without this a satellite would hold still for six frames and then jump.
 */
export function satelliteWorldPosition(sat: SatelliteSky, nowMs: number): Vec3 {
  if (sat.topocentric && sat.sampledAtMs !== undefined) {
    const { azimuthDeg, elevationDeg, rangeKm } = advanceLookAngles(
      sat.topocentric,
      sampleAge(sat, nowMs),
    );
    return lookAnglesToWorld(azimuthDeg, elevationDeg, rangeKm);
  }
  return lookAnglesToWorld(sat.azimuthDeg, sat.elevationDeg, sat.rangeKm);
}

/**
 * The trail behind a satellite, oldest point first, ending at `head`. Worked
 * out from the current sample by stepping its velocity backwards, not kept from
 * earlier frames, so a paused render loop never leaves a stale segment.
 */
export function satelliteTrail(sat: SatelliteSky, head: Vec3, nowMs: number): Vec3[] {
  if (!sat.topocentric || sat.sampledAtMs === undefined) return [head];
  const nowDt = sampleAge(sat, nowMs);
  const points: Vec3[] = [];
  for (let k = TRAIL_MAX_POINTS - 1; k >= 1; k--) {
    const dt = nowDt - (k * TRAIL_INTERVAL_MS) / 1000;
    const { azimuthDeg, elevationDeg, rangeKm } = advanceLookAngles(sat.topocentric, dt);
    points.push(lookAnglesToWorld(azimuthDeg, elevationDeg, rangeKm));
  }
  points.push(head);
  return points;
}

/**
 * A satellite's orientation: nadir-pointing, nose along its track, as the
 * hardware flies. The tracker gives the frame in east/north/up, so mapping to
 * scene axes is a relabelling. Until the first velocity arrives there is no
 * attitude, so a stand-in basis (up = away from the dish) keeps it drawable.
 */
export function satelliteBasis(
  sat: SatelliteSky,
  at: Vec3,
): { right: Vec3; up: Vec3; forward: Vec3 } {
  let up: Vec3;
  let forward: Vec3;
  if (sat.attitude) {
    const { radial, alongTrack } = sat.attitude;
    up = [radial[0], radial[2], -radial[1]];
    forward = [alongTrack[0], alongTrack[2], -alongTrack[1]];
  } else {
    up = normalize(at);
    const reference = Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    forward = cross(reference, up);
  }
  forward = normalize(forward);
  return { right: normalize(cross(forward, up)), up, forward };
}

/** The unit vector across a ribbon at `point` running along `direction`, chosen
 *  so the ribbon faces the eye. */
export function ribbonSide(
  point: readonly number[],
  direction: readonly number[],
  eye: readonly number[],
): Vec3 {
  return normalize(cross(direction, [eye[0] - point[0], eye[1] - point[1], eye[2] - point[2]]));
}

const distance = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const directionFrom = (a: readonly number[], b: readonly number[]): Vec3 =>
  normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);

/** Floats per beam vertex: position (3), across (−1/1), along (0 at dish, 1 at sat). */
export const BEAM_FLOATS_PER_VERTEX = 5;
/** Beam width as a fraction of distance to the camera, so it looks constant. */
const BEAM_APPARENT_WIDTH = 0.02;

/** Fill `out` (6 vertices) with the camera-facing beam from the dish to a satellite. */
export function writeBeamVertices(
  out: Float32Array,
  from: Vec3,
  to: Vec3,
  eye: readonly number[],
): void {
  const side = ribbonSide(from, directionFrom(from, to), eye);
  const corner = (p: Vec3, across: number, index: number, along: number) => {
    const width = distance(eye, p) * BEAM_APPARENT_WIDTH * across;
    const i = index * BEAM_FLOATS_PER_VERTEX;
    out[i] = p[0] + side[0] * width;
    out[i + 1] = p[1] + side[1] * width;
    out[i + 2] = p[2] + side[2] * width;
    out[i + 3] = across;
    out[i + 4] = along;
  };
  corner(from, -1, 0, 0);
  corner(to, -1, 1, 1);
  corner(to, 1, 2, 1);
  corner(from, -1, 3, 0);
  corner(to, 1, 4, 1);
  corner(from, 1, 5, 0);
}

/** Floats per trail vertex: position (3), across (−1/1), glow. */
export const TRAIL_FLOATS_PER_VERTEX = 5;
/** Trail half-width at the head, as a fraction of distance to the camera. */
const TRAIL_HEAD_WIDTH = 0.004;
/** How much wider the trail gets toward its tail. */
const TRAIL_TAIL_FLARE = 0.8;
/** Brightness at the craft; low, so the trail is a hint, not exhaust. */
const TRAIL_HEAD_GLOW = 0.3;

/**
 * Fill `out` with camera-facing ribbons along every trail (two triangles per
 * segment). Width grows toward the tail; glow is strongest at the head and
 * falls off with the square of the distance along. Returns floats written.
 */
export function writeTrailVertices(
  out: Float32Array,
  trails: readonly Vec3[][],
  eye: readonly number[],
): number {
  let v = 0;
  const push = (p: Vec3, side: Vec3, width: number, across: number, glow: number) => {
    out[v++] = p[0] + side[0] * width * across;
    out[v++] = p[1] + side[1] * width * across;
    out[v++] = p[2] + side[2] * width * across;
    out[v++] = across;
    out[v++] = glow;
  };
  for (const trail of trails) {
    const length = trail.length;
    if (length < 2) continue;
    for (let i = 1; i < length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      const direction = directionFrom(a, b);
      const sideA = ribbonSide(a, direction, eye);
      const sideB = ribbonSide(b, direction, eye);
      // 0 at the oldest point, 1 at the head.
      const fa = (i - 1) / (length - 1);
      const fb = i / (length - 1);
      const wa = TRAIL_HEAD_WIDTH * distance(eye, a) * (1 + (1 - fa) * TRAIL_TAIL_FLARE);
      const wb = TRAIL_HEAD_WIDTH * distance(eye, b) * (1 + (1 - fb) * TRAIL_TAIL_FLARE);
      const ga = fa * fa * TRAIL_HEAD_GLOW;
      const gb = fb * fb * TRAIL_HEAD_GLOW;
      push(a, sideA, wa, -1, ga);
      push(b, sideB, wb, -1, gb);
      push(b, sideB, wb, 1, gb);
      push(a, sideA, wa, -1, ga);
      push(b, sideB, wb, 1, gb);
      push(a, sideA, wa, 1, ga);
    }
  }
  return v;
}

/** A scene point in CSS pixels. `mvp` is column-major (element c,r at c*4+r). */
export function toScreen(
  mvp: Float32Array,
  p: readonly number[],
  width: number,
  height: number,
): ScreenPoint {
  const clipX = mvp[0] * p[0] + mvp[4] * p[1] + mvp[8] * p[2] + mvp[12];
  const clipY = mvp[1] * p[0] + mvp[5] * p[1] + mvp[9] * p[2] + mvp[13];
  const clipW = mvp[3] * p[0] + mvp[7] * p[1] + mvp[11] * p[2] + mvp[15];
  if (clipW <= 0) return { x: 0, y: 0, behind: true };
  return {
    x: ((clipX / clipW) * 0.5 + 0.5) * width,
    y: (0.5 - (clipY / clipW) * 0.5) * height,
    behind: false,
  };
}
