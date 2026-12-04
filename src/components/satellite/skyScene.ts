// The sky view's WebGL scene: obstruction dome, ground, the user's dish, and the
// live constellation overhead. Framework-free — React owns the canvas element and
// the data, this owns the GL objects and the frame loop.
//
// Passes, sharing one depth buffer so layering is physical rather than painted:
// stars, ground (terrain, dish, compass), satellite trails, satellites, the
// serving beam, then the dome dots last (a dot in front of the dish stays
// visible, one behind it is hidden). Placement maths lives in skyPlacement.ts.

import type { SatelliteSky } from "../../lib/satellites";
import { meshForModel } from "./dishModels";
import { lookAt, multiply, perspective } from "./skyMath";
import {
  LIGHT,
  buildCompass,
  buildCompassLabels,
  buildDish,
  buildDomePoints,
  buildStars,
  buildTerrain,
  type SkySurvey,
} from "./skyGeometry";
import { createPrograms } from "./skyPrograms";
import { createSkyCamera } from "./skyCamera";
import type { SatelliteMesh } from "./satelliteGeometry";
import {
  BEAM_FLOATS_PER_VERTEX,
  SATELLITE_SHELL,
  TRAIL_FLOATS_PER_VERTEX,
  TRAIL_MAX_POINTS,
  satelliteBasis,
  satelliteTrail,
  satelliteWorldPosition,
  toScreen,
  writeBeamVertices,
  writeTrailVertices,
  type ScreenPoint,
  type Vec3,
} from "./skyPlacement";

export type { ScreenPoint };

export interface SkyTracker {
  name: string;
  report: (at: ScreenPoint | null) => void;
}

export interface SkyScene {
  /** Swap the obstruction data or boresight without rebuilding the scene. */
  setSurvey(survey: SkySurvey): void;
  /** Whether the never-observed skirt around the dome's base is drawn. */
  setTrimUnmapped(trim: boolean): void;
  /** Imperative sampler from the satellite feed; null while it is not active. */
  setSampler(sample: (() => SatelliteSky[]) | null): void;
  /** The likely serving satellite, drawn with a beam from the dish. */
  setServing(sky: SatelliteSky | null): void;
  /**
   * Anchors DOM elements to satellites: each entry is reported its subject's
   * screen position every frame, so labels track without a React render per frame.
   */
  setTrackers(trackers: SkyTracker[]): void;
  /** This frame's data for a satellite, so an open card can stay live. */
  getSatellite(name: string): SatelliteSky | null;
  /** Called with the satellite under a click, or null when the sky was empty. */
  setOnPick(pick: ((sky: SatelliteSky | null) => void) | null): void;
  toggleRotation(): boolean;
  /** Whether the camera is rotating, so a fresh scene's button starts honest. */
  isRotating(): boolean;
  /** Show or hide the whole dome; returns the new state. Not persisted — a fresh
   *  scene starts with the dome shown. Only this scene's dome, never the card's. */
  toggleDome(): boolean;
  isDomeVisible(): boolean;
  /** Gently ease the camera's tilt and zoom back to the opening framing. */
  resetView(): void;
  dispose(): void;
}

/**
 * Wing span as a fraction of the dome radius, grown with the shell so apparent
 * size holds. Real ranges spread the shell over 2.2–3.6, and anything larger
 * than this reads as a fleet of airliners rather than a constellation.
 */
const SATELLITE_SIZE = (0.032 * SATELLITE_SHELL) / 22;
const MAX_SATELLITES = 400;

/** Tap radius in CSS pixels for picking a satellite. */
const PICK_RADIUS_PX = 26;
/** How far outside its own radius a dish model that asks for clearance holds
 *  the camera (1.0 grazes the hull). */
const DISH_CLEARANCE = 1.1;

/** "#rrggbb" or "rgb(r, g, b)" → 0–1 components; null if it is neither. */
function parseColor(value: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value.trim());
  if (!rgb) return null;
  const parts = rgb[1]
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 3 || parts.some((p) => !Number.isFinite(p))) return null;
  return [parts[0] / 255, parts[1] / 255, parts[2] / 255];
}

/**
 * The scene palette, read from the tokens as they resolve ON THE CANVAS rather
 * than on the document. The sky view pins itself to the dark set with a
 * `data-theme` on its own wrapper, so the document still carries whatever theme
 * the app is in — reading there would paint a light-mode dome onto a night sky.
 */
function scenePalette(canvas: HTMLCanvasElement) {
  const style = getComputedStyle(canvas);
  const read = (name: string, fallback: [number, number, number]) =>
    parseColor(style.getPropertyValue(name)) ?? fallback;
  return {
    unmapped: read("--sky-unmapped", [0.486, 0.486, 0.486]),
    clear: read("--sky-clear", [1, 1, 1]),
    partial: read("--sky-partial", [0.431, 0.059, 0.059]),
    obstructed: read("--sky-obstructed", [0.961, 0.118, 0.118]),
    // Clear colour and fog: the page itself, so the sky and the chrome around
    // it are one surface.
    backdrop: read("--page", [0.043, 0.055, 0.075]),
    // The beam and the north mark: the app's accent.
    accent: read("--accent", [0.176, 0.831, 0.749]),
    trail: read("--ink-secondary", [0.604, 0.647, 0.706]),
    compass: read("--ink-muted", [0.4, 0.443, 0.498]),
  };
}

export interface SkySceneOptions {
  /** Builds the craft model. Omitted, the scene carries no satellite machinery
   *  at all — no mesh, no instance buffers, no trail or beam passes — which is
   *  what the dashboard card wants: the same dome, none of the constellation. */
  buildSatelliteMesh?: () => SatelliteMesh;
  /** The starfield behind the dome. */
  stars?: boolean;
  /** Fixed framing, and whether the wheel may change it. */
  distance?: number;
  zoomable?: boolean;
  /** Draws the dish above true size — see buildDish. */
  dishScale?: number;
  /** Drops the never-observed skirt around the dome's base — see buildDomePoints. */
  trimUnmapped?: boolean;
}

export function createSkyScene(
  canvas: HTMLCanvasElement,
  initialSurvey: SkySurvey,
  {
    buildSatelliteMesh,
    stars = true,
    distance,
    zoomable = true,
    dishScale = 1,
    trimUnmapped: initialTrim = false,
  }: SkySceneOptions = {},
): SkyScene | null {
  const context = canvas.getContext("webgl", { antialias: true }) as WebGLRenderingContext | null;
  if (!context) return null;
  // Bind to a non-nullable local: the frame loop and callbacks below close over
  // it, and narrowing does not survive into those.
  const gl = context;
  const instancing = gl.getExtension("ANGLE_instanced_arrays");

  const programs = createPrograms(gl);

  /** Attribute and uniform locations, looked up once (not every frame). */
  function locate<A extends string, U extends string>(
    program: WebGLProgram,
    attributes: readonly A[],
    uniforms: readonly U[],
  ) {
    return {
      program,
      attribute: Object.fromEntries(
        attributes.map((name) => [name, gl.getAttribLocation(program, name)]),
      ) as Record<A, number>,
      uniform: Object.fromEntries(
        uniforms.map((name) => [name, gl.getUniformLocation(program, name)]),
      ) as Record<U, WebGLUniformLocation | null>,
    };
  }
  const dotPass = locate(
    programs.dot,
    ["aData"],
    ["uMvp", "uPointScale", "uUnmapped", "uClear", "uPartial", "uObstructed", "uFog"],
  );
  const starPass = locate(programs.star, ["aStar"], ["uMvp"]);
  const meshPass = locate(programs.mesh, ["aPos", "aColor"], ["uMvp", "uFog"]);
  const satPass = locate(
    programs.sat,
    ["aPos", "aNormal", "aColor", "iOffset", "iRight", "iUp", "iForward"],
    ["uMvp", "uScale", "uFog", "uLight"],
  );
  const beamPass = locate(programs.beam, ["aPos", "aAcross", "aAlong"], ["uMvp", "uColor"]);
  const trailPass = locate(programs.trail, ["aPos", "aAcross", "aGlow"], ["uMvp", "uColor"]);

  const buffer = (data: Float32Array, usage: number = gl.STATIC_DRAW) => {
    const b = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    return b;
  };

  /** Point a float attribute at part of the bound buffer (stride/offset in bytes). */
  const attribute = (location: number, size: number, stride: number, offset: number) => {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
  };

  const palette = scenePalette(canvas);
  const fog = palette.backdrop;
  let survey = initialSurvey;
  let trimUnmapped = initialTrim;
  let domeData = buildDomePoints(survey, trimUnmapped);
  let domeVisible = true;
  let dish = buildDish(meshForModel(survey.dishModel), survey, dishScale);
  let dishData = dish.data;
  const starData = stars ? buildStars() : null;
  const terrainData = buildTerrain();
  const compassData = buildCompass(palette.compass);
  const labelData = buildCompassLabels({ north: palette.accent, other: palette.compass });

  const domeBuffer = buffer(domeData, gl.DYNAMIC_DRAW);
  const starBuffer = starData ? buffer(starData) : null;
  const terrainBuffer = buffer(terrainData);
  const compassBuffer = buffer(compassData);
  const labelBuffer = buffer(labelData);
  const dishBuffer = buffer(dishData, gl.DYNAMIC_DRAW);

  // Only scenes that draw satellites get the craft mesh and per-instance
  // buffers; `satellites` being null is what every satellite pass checks.
  const satellites = buildSatelliteMesh
    ? (() => {
        const mesh = buildSatelliteMesh();
        const instanceBuffer = () => buffer(new Float32Array(MAX_SATELLITES * 3), gl.DYNAMIC_DRAW);
        return {
          mesh,
          pos: buffer(mesh.positions),
          normal: buffer(mesh.normals),
          color: buffer(mesh.colors),
          offset: instanceBuffer(),
          right: instanceBuffer(),
          up: instanceBuffer(),
          forward: instanceBuffer(),
        };
      })()
    : null;
  const offsets = new Float32Array(MAX_SATELLITES * 3);
  const rights = new Float32Array(MAX_SATELLITES * 3);
  const ups = new Float32Array(MAX_SATELLITES * 3);
  const forwards = new Float32Array(MAX_SATELLITES * 3);
  let satelliteCount = 0;
  /** The serving satellite; its position is re-read every frame, not stored. */
  let servingName: string | null = null;
  let beamTarget: Vec3 | null = null;
  /** This frame's drawn satellites, positions and trails (for picking, labels
   *  and the trail pass). Rebuilt every frame from the live sample. */
  let frameSky: SatelliteSky[] = [];
  let framePositions: Vec3[] = [];
  let frameTrails: Vec3[][] = [];
  /** Last frame's view-projection, so a click is picked against what's drawn. */
  let lastMvp = new Float32Array(16);
  let trackers: SkyTracker[] = [];
  let onPick: ((sky: SatelliteSky | null) => void) | null = null;
  let sampleSatellites: (() => SatelliteSky[]) | null = null;

  const beamVerts = new Float32Array(6 * BEAM_FLOATS_PER_VERTEX);
  const beamBuffer = buffer(beamVerts, gl.DYNAMIC_DRAW);
  // Sized for every possible trail segment, so the buffer never reallocates.
  const trailVerts = new Float32Array(
    MAX_SATELLITES * (TRAIL_MAX_POINTS - 1) * 6 * TRAIL_FLOATS_PER_VERTEX,
  );
  const trailBuffer = buffer(trailVerts, gl.DYNAMIC_DRAW);

  const screenOf = (mvp: Float32Array, p: readonly number[]) =>
    toScreen(mvp, p, canvas.clientWidth, canvas.clientHeight);

  /** The nearest satellite to a click, within PICK_RADIUS_PX. */
  function pickAt(clientX: number, clientY: number): SatelliteSky | null {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: SatelliteSky | null = null;
    let bestDistance = PICK_RADIUS_PX;
    for (let i = 0; i < frameSky.length; i++) {
      const at = screenOf(lastMvp, framePositions[i]);
      if (at.behind) continue;
      const distance = Math.hypot(at.x - x, at.y - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = frameSky[i];
      }
    }
    return best;
  }

  /** Additive, depth-write-off drawing: light that glows over the sky. */
  function drawGlow(count: number) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, count);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  function drawBeam(mvp: Float32Array, eye: number[]) {
    if (!beamTarget) return;
    writeBeamVertices(beamVerts, dish.origin as Vec3, beamTarget, eye);
    gl.bindBuffer(gl.ARRAY_BUFFER, beamBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, beamVerts);
    gl.useProgram(beamPass.program);
    gl.uniformMatrix4fv(beamPass.uniform.uMvp, false, mvp);
    gl.uniform3f(beamPass.uniform.uColor, ...palette.accent);
    const stride = BEAM_FLOATS_PER_VERTEX * 4;
    attribute(beamPass.attribute.aPos, 3, stride, 0);
    attribute(beamPass.attribute.aAcross, 1, stride, 12);
    attribute(beamPass.attribute.aAlong, 1, stride, 16);
    drawGlow(6);
  }

  /** Faint camera-facing wakes behind each satellite, rebuilt every frame. */
  function drawTrails(mvp: Float32Array, eye: number[]) {
    if (frameTrails.length === 0) return;
    const floats = writeTrailVertices(trailVerts, frameTrails, eye);
    if (floats === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, trailBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, trailVerts.subarray(0, floats));
    gl.useProgram(trailPass.program);
    gl.uniformMatrix4fv(trailPass.uniform.uMvp, false, mvp);
    gl.uniform3f(trailPass.uniform.uColor, ...palette.trail);
    const stride = TRAIL_FLOATS_PER_VERTEX * 4;
    attribute(trailPass.attribute.aPos, 3, stride, 0);
    attribute(trailPass.attribute.aAcross, 1, stride, 12);
    attribute(trailPass.attribute.aGlow, 1, stride, 16);
    drawGlow(floats / TRAIL_FLOATS_PER_VERTEX);
  }

  /** Place this frame's satellites (position, orientation, trail) and upload
   *  their instance data. */
  function refreshSatellites() {
    if (!satellites || !sampleSatellites) {
      satelliteCount = 0;
      beamTarget = null;
      frameTrails = [];
      return;
    }
    const sky = sampleSatellites();
    const floorDeg = 90 - survey.maxThetaDeg;
    const nowMs = Date.now();
    beamTarget = null;
    frameSky = [];
    framePositions = [];
    frameTrails = [];
    let n = 0;
    for (const sat of sky) {
      if (n >= MAX_SATELLITES) break;
      if (sat.elevationDeg < floorDeg) continue; // below the dome's coverage
      const at = satelliteWorldPosition(sat, nowMs);
      frameTrails.push(satelliteTrail(sat, at, nowMs));
      // From this frame's sample, so the beam moves smoothly with the craft.
      if (servingName !== null && sat.name === servingName) beamTarget = at;
      frameSky.push(sat);
      framePositions.push(at);
      const { right, up, forward } = satelliteBasis(sat, at);
      offsets.set(at, n * 3);
      rights.set(right, n * 3);
      ups.set(up, n * 3);
      forwards.set(forward, n * 3);
      n++;
    }
    satelliteCount = n;
    for (const [target, data] of [
      [satellites.offset, offsets],
      [satellites.right, rights],
      [satellites.up, ups],
      [satellites.forward, forwards],
    ] as Array<[WebGLBuffer, Float32Array]>) {
      gl.bindBuffer(gl.ARRAY_BUFFER, target);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    }
  }

  // The camera handles orbit, zoom and inertia; taps are resolved here, where
  // this frame's satellites and matrix live. No satellites, no tap handler.
  const camera = createSkyCamera(canvas, {
    distance,
    zoomable,
    onTap: satellites
      ? (clientX, clientY) => {
          if (onPick) onPick(pickAt(clientX, clientY));
        }
      : undefined,
  });

  // Models that report a radius keep the camera outside their hull.
  const holdCameraClear = () => camera.setMinDistance(dish.radius * DISH_CLEARANCE);
  holdCameraClear();

  const resize = () => {
    const dpr = Math.min(devicePixelRatio, 2);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
  };
  // The canvas follows its container, not the window: the sky view's stage
  // grows and shrinks as its bars come and go, with no window resize at all.
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(fog[0], fog[1], fog[2], 1);

  /** Draw an interleaved position+colour mesh with the mesh program. */
  const drawMesh = (target: WebGLBuffer, count: number) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, target);
    attribute(meshPass.attribute.aPos, 3, 24, 0);
    attribute(meshPass.attribute.aColor, 3, 24, 12);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  };

  function drawStars(mvp: Float32Array) {
    if (!starBuffer || !starData) return;
    gl.depthMask(false);
    gl.useProgram(starPass.program);
    gl.uniformMatrix4fv(starPass.uniform.uMvp, false, mvp);
    gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
    attribute(starPass.attribute.aStar, 4, 16, 0);
    gl.drawArrays(gl.POINTS, 0, starData.length / 4);
    gl.depthMask(true);
  }

  function drawGround(mvp: Float32Array) {
    gl.useProgram(meshPass.program);
    gl.uniformMatrix4fv(meshPass.uniform.uMvp, false, mvp);
    gl.uniform3f(meshPass.uniform.uFog, ...fog);
    drawMesh(terrainBuffer, terrainData.length / 6);
    drawMesh(dishBuffer, dishData.length / 6);
    drawMesh(compassBuffer, compassData.length / 6);
    drawMesh(labelBuffer, labelData.length / 6);
  }

  function drawSatellites(mvp: Float32Array) {
    if (!satellites || !instancing || satelliteCount === 0) return;
    gl.useProgram(satPass.program);
    gl.uniformMatrix4fv(satPass.uniform.uMvp, false, mvp);
    gl.uniform1f(satPass.uniform.uScale, SATELLITE_SIZE);
    gl.uniform3f(satPass.uniform.uFog, ...fog);
    gl.uniform3f(satPass.uniform.uLight, LIGHT[0], LIGHT[1], LIGHT[2]);
    const bind = (location: number, target: WebGLBuffer, divisor: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, target);
      attribute(location, 3, 0, 0);
      instancing.vertexAttribDivisorANGLE(location, divisor);
      return location;
    };
    const { attribute: at } = satPass;
    const locations = [
      bind(at.aPos, satellites.pos, 0),
      bind(at.aNormal, satellites.normal, 0),
      bind(at.aColor, satellites.color, 0),
      bind(at.iOffset, satellites.offset, 1),
      bind(at.iRight, satellites.right, 1),
      bind(at.iUp, satellites.up, 1),
      bind(at.iForward, satellites.forward, 1),
    ];
    instancing.drawArraysInstancedANGLE(
      gl.TRIANGLES,
      0,
      satellites.mesh.triangleCount * 3,
      satelliteCount,
    );
    // Reset the divisors, or the next pass inherits them.
    for (const location of locations) instancing.vertexAttribDivisorANGLE(location, 0);
  }

  function drawDome(mvp: Float32Array) {
    gl.useProgram(dotPass.program);
    const { uniform } = dotPass;
    gl.uniformMatrix4fv(uniform.uMvp, false, mvp);
    gl.uniform1f(uniform.uPointScale, canvas.height * 0.0075);
    gl.uniform3f(uniform.uUnmapped, ...palette.unmapped);
    gl.uniform3f(uniform.uClear, ...palette.clear);
    gl.uniform3f(uniform.uPartial, ...palette.partial);
    gl.uniform3f(uniform.uObstructed, ...palette.obstructed);
    gl.uniform3f(uniform.uFog, ...fog);
    gl.bindBuffer(gl.ARRAY_BUFFER, domeBuffer);
    attribute(dotPass.attribute.aData, 4, 16, 0);
    if (domeVisible) gl.drawArrays(gl.POINTS, 0, domeData.length / 4);
  }

  let frameHandle = 0;
  let previous = performance.now();
  function frame(now: number) {
    const dt = Math.min(0.05, (now - previous) / 1000);
    previous = now;
    refreshSatellites();

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const { eye, target } = camera.view(now, dt);
    const mvp = multiply(
      // Near plane as far out as the closest zoom allows (a tiny near plane
      // wrecks depth precision); far reaches the stars at radius 40.
      perspective(0.9, canvas.width / Math.max(1, canvas.height), 0.12, 90),
      lookAt(eye, target, [0, 1, 0]),
    );

    drawStars(mvp);
    drawGround(mvp);
    // Wakes first, so the craft and beam sit crisply on top of them.
    drawTrails(mvp, eye);
    drawSatellites(mvp);
    drawBeam(mvp, eye);

    // DOM labels get their position through a callback: React state can't run
    // at frame rate.
    lastMvp = mvp;
    for (const tracker of trackers) {
      const index = frameSky.findIndex((sky) => sky.name === tracker.name);
      tracker.report(index < 0 ? null : screenOf(mvp, framePositions[index]));
    }

    // Last, so a dot in front of the dish stays visible and one behind it is hidden.
    drawDome(mvp);

    frameHandle = requestAnimationFrame(frame);
  }
  frameHandle = requestAnimationFrame(frame);

  return {
    setSurvey(next) {
      survey = next;
      domeData = buildDomePoints(next, trimUnmapped);
      dish = buildDish(meshForModel(next.dishModel), next, dishScale);
      dishData = dish.data;
      holdCameraClear();
      gl.bindBuffer(gl.ARRAY_BUFFER, domeBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, domeData, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, dishBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, dishData, gl.DYNAMIC_DRAW);
    },
    setTrimUnmapped(trim) {
      if (trim === trimUnmapped) return;
      trimUnmapped = trim;
      // The dome buffer is rebuilt on every status poll anyway, so re-cutting it
      // here costs no more than the frame that was already coming.
      domeData = buildDomePoints(survey, trimUnmapped);
      gl.bindBuffer(gl.ARRAY_BUFFER, domeBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, domeData, gl.DYNAMIC_DRAW);
    },
    setSampler(sample) {
      sampleSatellites = sample;
    },
    setServing(sky) {
      servingName = sky?.name ?? null;
      if (!sky) beamTarget = null;
    },
    setTrackers(next) {
      // A dropped tracker gets one last null — the same signal the draw loop
      // sends when a satellite cannot be placed, which every consumer already
      // hides on. Without it a tracker simply goes silent and whatever it last
      // wrote to the DOM stays on screen, because React will not reset an
      // inline style it did not itself change. Matched by name, not identity:
      // the report closures are rebuilt on every effect run, so comparing
      // identity would hide trackers that are actually still live.
      for (const previous of trackers) {
        if (!next.some((tracker) => tracker.name === previous.name)) previous.report(null);
      }
      trackers = next;
    },
    getSatellite(name) {
      return frameSky.find((s) => s.name === name) ?? null;
    },
    setOnPick(pick) {
      onPick = pick;
    },
    toggleRotation() {
      return camera.toggleRotation();
    },
    isRotating() {
      return camera.isRotating();
    },
    toggleDome() {
      domeVisible = !domeVisible;
      return domeVisible;
    },
    isDomeVisible() {
      return domeVisible;
    },
    resetView() {
      camera.resetView();
    },
    dispose() {
      cancelAnimationFrame(frameHandle);
      camera.dispose();
      resizeObserver.disconnect();
    },
  };
}
