// The sky scene drawn for real, in Chromium's WebGL: every pass runs (stars,
// ground, trails, satellites, beam, dome) without a GL error, and the frame
// isn't blank. Frames are stepped by hand so the pixels can be read before the
// browser clears the drawing buffer.

import { afterEach, describe, expect, it, vi } from "vitest";
import { dishModelFor } from "../../lib/dishMesh";
import type { SatelliteSky } from "../../lib/satellites";
import { buildSatellite } from "./satelliteGeometry";
import type { SkySurvey } from "./skyGeometry";
import { createSkyScene } from "./skyScene";

const GRID = 12;

function survey(): SkySurvey {
  const kinds = new Uint8Array(GRID * GRID);
  // A mix of every kind, so the dome uses all four colours.
  for (let i = 0; i < kinds.length; i++) kinds[i] = i % 4;
  return {
    gridSize: GRID,
    maxThetaDeg: 80,
    kinds,
    boresightAzimuthDeg: 0,
    boresightElevationDeg: 90,
    dishModel: dishModelFor(null),
  };
}

/** One satellite high in the north, moving east, sampled just now. */
function overhead(): SatelliteSky {
  return {
    name: "STARLINK-TEST",
    azimuthDeg: 0,
    elevationDeg: 60,
    rangeKm: 620,
    topocentric: { position: [0, 300, 520], velocity: [7, 0, 0] },
    sampledAtMs: Date.now(),
  };
}

const frames: FrameRequestCallback[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  frames.length = 0;
  document.body.innerHTML = "";
});

describe("sky scene", () => {
  it("draws every pass without a WebGL error", () => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    const canvas = document.createElement("canvas");
    canvas.style.width = "320px";
    canvas.style.height = "240px";
    document.body.append(canvas);

    const scene = createSkyScene(canvas, survey(), {
      buildSatelliteMesh: () => buildSatellite("distant"),
    });
    expect(scene).not.toBeNull();
    const satellite = overhead();
    scene!.setSampler(() => [satellite]);
    scene!.setServing(satellite);
    const reports: Array<unknown> = [];
    scene!.setTrackers([{ name: satellite.name, report: (at) => reports.push(at) }]);

    const gl = canvas.getContext("webgl")!;
    let pixels = new Uint8Array(0);
    for (let step = 1; step <= 3; step++) {
      frames.shift()!(performance.now() + step * 16);
      pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      expect(gl.getError()).toBe(gl.NO_ERROR);
    }

    // Something other than the black background was drawn.
    let lit = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 0) lit++;
    expect(lit).toBeGreaterThan(100);
    // The tracker heard about the satellite every frame.
    expect(reports).toHaveLength(3);
    expect(scene!.getSatellite(satellite.name)).toBe(satellite);

    scene!.dispose();
  });
});
