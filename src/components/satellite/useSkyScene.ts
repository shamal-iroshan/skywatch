// React wiring for the WebGL sky scene: build it once a survey exists, keep it
// in step with the data, and pin DOM overlays to satellites.

import { useEffect, useRef, useState, type RefObject } from "react";
import { domeTrimEnabled } from "../../lib/domeTrim";
import type { SelectedSatellite } from "./SatelliteCallout";
import { buildSatellite } from "./satelliteGeometry";
import type { SkySurvey } from "./skyGeometry";
import { createSkyScene, type ScreenPoint, type SkyScene, type SkyTracker } from "./skyScene";

/**
 * The scene for a canvas. Held in state (not a ref) so the effects that push
 * data into it re-run when it is built, which can be well after the view
 * opens (it waits for the dish's obstruction map).
 */
export function useSkyScene(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  survey: SkySurvey | null,
  trimUnmapped: boolean,
) {
  const [scene, setScene] = useState<SkyScene | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  // Seeded from the scene, so the buttons show its real state.
  const [rotating, setRotating] = useState(false);
  const [domeShown, setDomeShown] = useState(true);

  // Built once, when a survey first exists: the survey object is new on every
  // status poll, so depending on it would rebuild the scene every second.
  const surveyRef = useRef(survey);
  useEffect(() => {
    surveyRef.current = survey;
  }, [survey]);
  const hasSurvey = survey !== null;

  useEffect(() => {
    const canvas = canvasRef.current;
    const first = surveyRef.current;
    if (!canvas || !first) return;
    const built = createSkyScene(canvas, first, {
      buildSatelliteMesh: () => buildSatellite("distant"),
      trimUnmapped: domeTrimEnabled(),
    });
    if (!built) {
      setUnsupported(true);
      return;
    }
    setScene(built);
    setRotating(built.isRotating());
    setDomeShown(built.isDomeVisible());
    return () => {
      built.dispose();
      setScene(null);
    };
  }, [canvasRef, hasSurvey]);

  useEffect(() => {
    if (survey) scene?.setSurvey(survey);
  }, [scene, survey]);

  useEffect(() => {
    scene?.setTrimUnmapped(trimUnmapped);
  }, [scene, trimUnmapped]);

  return { scene, unsupported, hasSurvey, rotating, setRotating, domeShown, setDomeShown };
}

/** Show a node at a screen point (via `place`), or hide it when off-screen. */
function follow(
  node: HTMLElement | null,
  at: ScreenPoint | null,
  place: (node: HTMLElement, at: ScreenPoint) => void,
  hide: (node: HTMLElement) => void,
): void {
  if (!node) return;
  if (!at || at.behind) hide(node);
  else place(node, at);
}

/**
 * Pin DOM elements to satellites: the serving one's name tag, and the selected
 * one's ring and info card. The scene reports positions every frame and they
 * are written straight to the nodes (React state can't keep up with 60 fps).
 * While viewing history there is no live constellation, so nothing is pinned.
 */
export function useSatelliteOverlays(
  scene: SkyScene | null,
  options: {
    servingName: string | null;
    selectedName: string | null;
    viewingHistory: boolean;
    label: RefObject<HTMLElement | null>;
    callout: RefObject<HTMLElement | null>;
    ring: RefObject<HTMLElement | null>;
  },
) {
  const { servingName, selectedName, viewingHistory, label, callout, ring } = options;
  useEffect(() => {
    if (!scene) return;
    // Dropping a tracker reports null, which hides its node.
    if (viewingHistory) {
      scene.setTrackers([]);
      return;
    }
    const trackers: SkyTracker[] = [];
    if (servingName) {
      trackers.push({
        name: servingName,
        report: (at) =>
          follow(
            label.current,
            at,
            (node, point) => {
              node.style.opacity = "1";
              node.style.transform = `translate(${point.x}px, ${point.y}px)`;
            },
            (node) => {
              node.style.opacity = "0";
            },
          ),
      });
    }
    if (selectedName) {
      trackers.push({
        name: selectedName,
        report: (at) => {
          follow(
            callout.current,
            at,
            (node, point) => {
              node.style.display = "block";
              node.style.left = `${point.x + 14}px`;
              node.style.top = `${point.y - 10}px`;
            },
            (node) => {
              node.style.display = "none";
            },
          );
          // Centred on the satellite, unlike the card beside it.
          follow(
            ring.current,
            at,
            (node, point) => {
              node.style.display = "block";
              node.style.transform = `translate(${point.x}px, ${point.y}px)`;
            },
            (node) => {
              node.style.display = "none";
            },
          );
        },
      });
    }
    scene.setTrackers(trackers);
    return () => scene.setTrackers([]);
  }, [scene, servingName, selectedName, viewingHistory, label, callout, ring]);
}

/**
 * The tapped satellite. Its card refreshes every second and closes once the
 * satellite leaves the view. Tapping is off while viewing history.
 */
export function useSatelliteSelection(
  scene: SkyScene | null,
  viewingHistory: boolean,
  servingName: string | null,
) {
  const [selected, setSelected] = useState<SelectedSatellite | null>(null);

  useEffect(() => {
    if (!scene) return;
    scene.setOnPick(
      viewingHistory
        ? null
        : (sky) => setSelected(sky ? { sky, isServing: sky.name === servingName } : null),
    );
    return () => scene.setOnPick(null);
  }, [scene, viewingHistory, servingName]);

  const selectedName = selected?.sky.name ?? null;
  useEffect(() => {
    if (!selectedName || !scene) return;
    const timer = window.setInterval(() => {
      const sky = scene.getSatellite(selectedName) ?? null;
      setSelected(sky ? { sky, isServing: sky.name === servingName } : null);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [scene, selectedName, servingName]);

  return { selected, selectedName, clear: () => setSelected(null) };
}
