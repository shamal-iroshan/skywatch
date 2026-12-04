// Full-page sky view: the obstruction dome, this dish, and the live constellation.
//
// Deliberately not a DetailsModal — that centres a card over a blurred backdrop,
// and this wants the whole viewport with nothing behind it, so the scene reads as
// a place rather than a dialog. The dashboard is unmounted while it is open.
//
// Laid out as an instrument: a solid top bar, the sky in a stage, a solid dock
// of figures beneath. Nothing floats over the sky but what is pinned to a
// satellite (its tag, the selection ring and the tapped satellite's card).

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTimeLocale } from "../../hooks/useTimeLocale";
import { Minimize2, Pause, Play, X } from "lucide-react";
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
import { Loading } from "../ui/loading";
import { SatelliteCallout } from "./SatelliteCallout";
import { SkyControl } from "./SkyControl";
import { SkyDock } from "./SkyDock";
import { SkyFeedNotice } from "./SkyFeedNotice";
import { SkySiteButton } from "./SkySiteButton";
import { SkyStatusChip, SkyTopBar } from "./SkyTopBar";
import { skyViewState } from "./skyStatus";
import { useSatelliteOverlays, useSatelliteSelection, useSkyScene } from "./useSkyScene";
import { DomeIcon } from "../../assets/icons/DomeIcon";
import { DomeCanopyIcon } from "../../assets/icons/DomeCanopyIcon";
import { ImmersiveIcon } from "../../assets/icons/ImmersiveIcon";
import { useDomeTrim } from "../../hooks/useDomeTrim";
import { setDomeTrimEnabled } from "../../lib/domeTrim";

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
  // Immersive: only the sky and its buttons, no bars.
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

  const view = skyViewState({
    viewingHistory,
    stale,
    unsupported,
    hasSurvey,
    fractionObstructed: obstructionStats?.fractionObstructed ?? 0,
  });
  const snapshotAt =
    viewingHistory && scrubIndex !== null ? new Date(snapshots[scrubIndex].takenAtMs) : null;

  // One set of controls, shown in the top bar or, in immersive, over the stage.
  const controls = (
    <>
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
    </>
  );
  const close = (
    <SkyControl label={t("common.close")} onClick={onClose}>
      <X size={14} />
    </SkyControl>
  );

  return (
    // Pinned to the dark token set regardless of the app theme: this is a night
    // sky, and the shared components below read --ink / --baseline / --muted-
    // foreground, which would otherwise render dark-on-dark in light mode.
    <div data-theme='dark' className='fixed inset-0 z-50 flex flex-col bg-page text-foreground'>
      {!immersive && (
        <SkyTopBar
          status={
            <SkyStatusChip
              kind={view.status}
              time={snapshotAt?.toLocaleTimeString(timeLocale, {
                hour: "2-digit",
                minute: "2-digit",
              })}
              fullTime={snapshotAt?.toLocaleString(timeLocale)}
            />
          }
          site={
            <SkySiteButton
              observerLocation={observerLocation}
              onLocationSaved={onLocationSaved}
              onClearLocation={onClearLocation}
            />
          }
          controls={controls}
          close={close}
        />
      )}

      {/* The stage. Everything pinned to a satellite lives in here, because the
          scene reports positions relative to the canvas. */}
      <div className='relative min-h-0 flex-1 overflow-hidden'>
        <canvas
          ref={canvasRef}
          className='absolute inset-0 h-full w-full touch-none'
          style={{ cursor: "grab" }}
        />

        {!immersive && <SkyFeedNotice satellites={satellites} />}

        {view.stageMessage && (
          <div className='pointer-events-none absolute inset-0 flex items-center justify-center'>
            {view.stageMessage === "satellite.waitingForMap" ? (
              <Loading message={t(view.stageMessage)} />
            ) : (
              <p className='m-0 text-[13px] text-ink-secondary'>{t(view.stageMessage)}</p>
            )}
          </div>
        )}

        {/* Name tag pinned to the serving satellite, positioned imperatively above.
            The accent marks the serving one, matching the beam and the legend. */}
        <div
          ref={labelRef}
          className='pointer-events-none absolute left-0 top-0 opacity-0'
          style={{ willChange: "transform", color: "var(--accent)" }}
        >
          <span
            className='absolute whitespace-nowrap pl-2.5 font-mono text-[11px] tracking-wide'
            style={{ marginTop: -6 }}
          >
            {servingName?.replace(/\s*\[DTC\]\s*/, "")}
          </span>
        </div>

        {/* Selection marker: only while details are open, and in ink rather than
            the accent — the accent is the legend's word for "serving", and this
            ring can land on any satellite you tap. Starts hidden for the same
            reason the callout does: the scene reveals it once it knows where it
            goes. */}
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
              // Sheer ink: a marker over the sky, not a solid ring drawn on it.
              borderColor: "color-mix(in srgb, var(--ink) 55%, transparent)",
              willChange: "transform",
            }}
          />
        )}

        <SatelliteCallout ref={calloutRef} selected={selected} onClose={selection.clear} />

        {immersive && (
          <div className='absolute right-4 top-4 flex items-center gap-1.5'>
            {controls}
            {close}
          </div>
        )}
      </div>

      {!immersive && (
        <SkyDock
          obstructionStats={obstructionStats}
          satellites={satellites}
          obstructedTip={view.obstructionNoteKey ? t(view.obstructionNoteKey) : undefined}
          timeLapse={
            domeShown && snapshots.length >= 2 ? (
              <ObstructionTimeLapse
                snapshots={snapshots}
                scrubIndex={scrubIndex}
                stale={stale}
                onScrub={setScrubIndex}
              />
            ) : null
          }
          showKey={domeShown}
          hint={t(view.hintKey)}
        />
      )}
    </div>
  );
}
