// Full-page sky view: the obstruction dome, this dish, and the live constellation.
//
// Deliberately not a DetailsModal — that centres a card over a blurred backdrop,
// and this wants the whole viewport with nothing behind it, so the scene reads as
// a place rather than a dialog. The dashboard is unmounted while it is open.

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTimeLocale } from "../../hooks/useTimeLocale";
import { Minimize2, Pause, Play } from "lucide-react";
import type {
  DishObstructionMapJson,
  DishObstructionStatsJson,
  DishStatusJson,
} from "@core/dishClient";
import type { SatelliteFeed } from "../../hooks/useSatellites";
import type { ObserverLocation } from "../../lib/satellites";
import { useObstructionSnapshots } from "../../hooks/useObstructionSnapshots";
import { liveSurvey, snapshotSurvey } from "./skySurvey";
import { ObstructionTimeLapse } from "../obstruction/ObstructionTimeLapse";
import { ObstructionKey } from "../obstruction/ObstructionKey";
import { SatelliteCallout } from "./SatelliteCallout";
import { SkyControl } from "./SkyControl";
import { SkySitePanel } from "./SkySitePanel";
import { useSatelliteOverlays, useSatelliteSelection, useSkyScene } from "./useSkyScene";
import { DomeIcon } from "../../assets/icons/DomeIcon";
import { DomeCanopyIcon } from "../../assets/icons/DomeCanopyIcon";
import { ImmersiveIcon } from "../../assets/icons/ImmersiveIcon";
import { useDomeTrim } from "../../hooks/useDomeTrim";
import { setDomeTrimEnabled } from "../../lib/domeTrim";

/** Panels float over the sky rather than covering it: dark enough to hold text,
 *  sheer enough that satellites keep crossing behind them. No blur — the sky
 *  should read clearly through these. */
const glassPanel = "border border-[#2a2a2a] bg-[#0f0f0fe6]";

interface SatelliteViewProps {
  obstructionMap: DishObstructionMapJson | null;
  obstructionStats?: DishObstructionStatsJson;
  status: DishStatusJson | null;
  /** True while the dish isn't answering. The serving beam is the dish's live
   *  link made visible, so we can't claim one — it goes quiet until the dish is
   *  back. The constellation itself is ephemeris-driven and stays live. */
  stale?: boolean;
  satellites: SatelliteFeed;
  observerLocation: ObserverLocation | null;
  onLocationSaved: (location: ObserverLocation) => void;
  onClearLocation: () => void;
  onClose: () => void;
}

export function SatelliteView({
  obstructionMap,
  obstructionStats,
  status,
  stale = false,
  satellites,
  observerLocation,
  onLocationSaved,
  onClearLocation,
  onClose,
}: SatelliteViewProps) {
  const { t } = useTranslation();
  const timeLocale = useTimeLocale();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const calloutRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLSpanElement | null>(null);
  // Immersive: only the sky and its buttons, no panels, scrubber or legend.
  const [immersive, setImmersive] = useState(false);
  const trimmed = useDomeTrim();
  const snapshots = useObstructionSnapshots();
  const [scrubIndex, setScrubIndex] = useState<number | null>(null); // null = live

  const live = useMemo(() => liveSurvey(obstructionMap, status), [obstructionMap, status]);
  const viewingHistory = scrubIndex !== null && scrubIndex < snapshots.length;
  const survey = useMemo(
    () =>
      viewingHistory
        ? snapshotSurvey(
            snapshots[scrubIndex],
            obstructionMap?.maxThetaDeg ?? 80,
            status,
            obstructionMap?.mapReferenceFrame,
          )
        : live,
    [
      viewingHistory,
      scrubIndex,
      snapshots,
      obstructionMap?.maxThetaDeg,
      obstructionMap?.mapReferenceFrame,
      status,
      live,
    ],
  );

  const { scene, unsupported, hasSurvey, rotating, setRotating, domeShown, setDomeShown } =
    useSkyScene(canvasRef, survey, trimmed);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // The live constellation and serving beam belong to the live sky: they go
  // quiet while viewing history, and the beam (the dish's live link) while the
  // dish isn't answering.
  const showLive = !viewingHistory && !stale;
  useEffect(() => {
    scene?.setSampler(showLive ? satellites.sampleSky : null);
  }, [scene, showLive, satellites.sampleSky]);
  const servingCandidate = showLive ? satellites.stats.servingCandidate : null;
  useEffect(() => {
    scene?.setServing(servingCandidate);
  }, [scene, servingCandidate]);

  const servingName = stale ? null : (satellites.stats.servingCandidate?.name ?? null);
  const selection = useSatelliteSelection(scene, viewingHistory, servingName);
  const { selected } = selection;
  useSatelliteOverlays(scene, {
    servingName,
    selectedName: selection.selectedName,
    viewingHistory,
    label: labelRef,
    callout: calloutRef,
    ring: ringRef,
  });

  return (
    // Pinned to the dark token set regardless of the app theme: this is a night
    // sky, and the shared components below read --ink / --baseline / --muted-
    // foreground, which would otherwise render dark-on-dark in light mode.
    <div data-theme='dark' className='fixed inset-0 z-50 bg-page text-foreground'>
      <canvas
        ref={canvasRef}
        className='absolute inset-0 h-full w-full touch-none'
        style={{ cursor: "grab" }}
      />

      {/* Wide enough that LocationSetup's two buttons sit on one row. */}
      <div
        className={`pointer-events-none absolute inset-y-0 left-0 flex w-[380px] flex-col gap-4 overflow-y-auto p-6 ${immersive ? "hidden" : ""}`}
      >
        <div className='flex flex-col gap-1.5'>
          <h1 className='m-0 text-[15px] font-semibold'>{t("satellite.title")}</h1>
          <p className='m-0 text-xs leading-relaxed text-ink-secondary'>
            {t("satellite.subtitle")}
          </p>
        </div>

        <SkySitePanel
          className={`pointer-events-auto flex flex-col gap-3.5 rounded-lg px-4 py-3.5 ${glassPanel}`}
          observerLocation={observerLocation}
          obstructionStats={obstructionStats}
          satellites={satellites}
          onLocationSaved={onLocationSaved}
          onClearLocation={onClearLocation}
        />

        {/* Plain advice under the card, not a boxed callout — sits like the
            "Drag to orbit" hint below. Live view only: a scrubbed snapshot is a
            past sky, so its live obstruction reading does not describe it. */}
        {!viewingHistory && hasSurvey && (
          <p className='m-0 text-xs leading-relaxed text-ink-secondary'>
            {(obstructionStats?.fractionObstructed ?? 0) < 0.005
              ? t("satellite.clearViewNote")
              : t("obstruction.obstructedNote")}
          </p>
        )}
      </div>

      {/* Name tag pinned to the serving satellite, positioned imperatively above.
          Amber marks the serving one, matching the legend's key. */}
      <div
        ref={labelRef}
        className='pointer-events-none absolute left-0 top-0 opacity-0'
        style={{ willChange: "transform", color: "var(--chart-warm)" }}
      >
        <span
          className='absolute whitespace-nowrap pl-2.5 font-mono text-[11px] tracking-wide'
          style={{ marginTop: -6 }}
        >
          {servingName?.replace(/\s*\[DTC\]\s*/, "")}
        </span>
      </div>

      {/* Selection marker: only while details are open, and in ink rather than
          amber — amber is the legend's word for "serving", and this ring can
          land on any satellite you tap. Starts hidden for the same reason the
          callout does: the scene reveals it once it knows where it goes. */}
      {selected && (
        <span
          aria-hidden
          ref={ringRef}
          data-slot='satellite-selection-ring'
          className='pointer-events-none absolute left-0 top-0 block rounded-full border'
          style={{
            display: "none",
            width: 13,
            height: 13,
            marginLeft: -6.5,
            marginTop: -6.5,
            // Sheer white: a marker over the sky, not a solid ring drawn on it.
            borderColor: "#ffffff8c",
            willChange: "transform",
          }}
        />
      )}

      <SatelliteCallout ref={calloutRef} selected={selected} onClose={selection.clear} />

      <div className='absolute right-6 top-5 flex items-center gap-2'>
        <SkyControl
          label={immersive ? t("satellite.exitImmersive") : t("satellite.immersive")}
          pressed={immersive}
          onClick={() => setImmersive((on) => !on)}
        >
          <ImmersiveIcon size={14} />
        </SkyControl>
        <SkyControl
          label={domeShown ? t("satellite.hideDome") : t("satellite.showDome")}
          pressed={!domeShown}
          onClick={() => {
            const shown = scene?.toggleDome() ?? true;
            setDomeShown(shown);
            // Nothing to scrub through with the dome gone — fall back to live so
            // no stale "time-lapse" state lingers behind a hidden scrubber.
            if (!shown) setScrubIndex(null);
          }}
        >
          <DomeCanopyIcon off={!domeShown} />
        </SkyControl>
        <SkyControl
          label={trimmed ? t("obstruction.showUnmapped") : t("obstruction.hideUnmapped")}
          pressed={trimmed}
          onClick={() => setDomeTrimEnabled(!trimmed)}
        >
          <DomeIcon skirted={trimmed} />
        </SkyControl>
        <SkyControl
          label={rotating ? t("obstruction.pauseRotation") : t("obstruction.resumeRotation")}
          onClick={() => setRotating(scene?.toggleRotation() ?? false)}
        >
          {rotating ? <Pause size={13} /> : <Play size={13} />}
        </SkyControl>
        <SkyControl label={t("satellite.resetView")} onClick={() => scene?.resetView()}>
          <Minimize2 size={13} />
        </SkyControl>
        <SkyControl label={t("common.close")} onClick={onClose}>
          ✕
        </SkyControl>
      </div>

      {!immersive && domeShown && snapshots.length >= 2 && (
        <div className='absolute bottom-[96px] left-1/2 w-[min(720px,55vw)] min-w-[320px] -translate-x-1/2'>
          {viewingHistory && scrubIndex !== null && (
            <p className='m-0 pb-1 text-center text-[11.5px] font-medium text-muted-foreground'>
              {t("satellite.viewingAsOf", {
                when: new Date(snapshots[scrubIndex].takenAtMs).toLocaleString(timeLocale),
              })}
            </p>
          )}
          <ObstructionTimeLapse
            snapshots={snapshots}
            scrubIndex={scrubIndex}
            stale={stale}
            onScrub={setScrubIndex}
          />
        </div>
      )}

      {/* The key names the dome's colours, so it goes when the dome does. */}
      {!immersive && domeShown && (
        <div className='pointer-events-none absolute bottom-[22px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-1.5 [&>div]:flex-nowrap [&>div]:pt-0'>
          <ObstructionKey withServing />
        </div>
      )}

      <p
        className={`pointer-events-none absolute bottom-[74px] left-1/2 m-0 -translate-x-1/2 text-[11px] text-ink-secondary opacity-80 ${immersive ? "hidden" : ""}`}
      >
        {unsupported
          ? t("satellite.noWebGl")
          : !hasSurvey
            ? t("satellite.waitingForMap")
            : viewingHistory
              ? t("satellite.timeLapse")
              : t("satellite.controlsHint")}
      </p>
    </div>
  );
}
