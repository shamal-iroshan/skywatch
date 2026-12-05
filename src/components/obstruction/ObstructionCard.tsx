// The dashboard's Obstructions card: the dish's view of its own sky, full-bleed.

import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { Callout } from "../ui/callout";
import { Loading } from "../ui/loading";
import type {
  DishObstructionMapJson,
  DishObstructionStatsJson,
  DishStatusJson,
} from "@core/dishClient";
import { ObstructionDome } from "./ObstructionDome";
import { ObstructionKey, ObstructionStats } from "./ObstructionKey";
import { SkyControl } from "../satellite/SkyControl";
import { DomeIcon } from "../../assets/icons/DomeIcon";
import { PauseIcon } from "../../assets/icons/PauseIcon";
import { useDomeTrim } from "../../hooks/useDomeTrim";
import { setDomeTrimEnabled } from "../../lib/domeTrim";
import type { SkyScene } from "../satellite/skyScene";

interface ObstructionCardProps {
  obstructionMap: DishObstructionMapJson | null;
  obstructionStats?: DishObstructionStatsJson;
  /** Live status — drives the dish model and its real orientation. */
  status: DishStatusJson | null;
  onOpenSatelliteView: () => void;
  /** Lets the dashboard stretch the card past square to fill its column. */
  className?: string;
}

export function ObstructionCard({
  obstructionMap,
  obstructionStats,
  status,
  onOpenSatelliteView,
  className,
}: ObstructionCardProps) {
  const { t } = useTranslation();
  const fractionObstructed = obstructionStats?.fractionObstructed ?? 0;
  const trimmed = useDomeTrim();
  // The dome drifts on its own; this holds it still for anyone reading the map
  // rather than watching it. Seeded from the scene so a rebuilt scene's button
  // starts honest.
  const [scene, setScene] = useState<SkyScene | null>(null);
  const [rotating, setRotating] = useState(true);
  const handleScene = useCallback((next: SkyScene | null) => {
    setScene(next);
    if (next) setRotating(next.isRotating());
  }, []);
  return (
    <div
      data-theme='dark'
      className={cn(
        "relative aspect-square min-h-[320px] min-w-0 overflow-hidden rounded-lg border border-hairline bg-page text-foreground",
        className,
      )}
    >
      <ObstructionDome
        obstructionMap={obstructionMap}
        status={status}
        onSceneChange={handleScene}
      />

      {!obstructionMap?.snr && (
        <div className='absolute inset-x-0 top-[36%] flex justify-center'>
          <Loading message={t("obstruction.waiting")} />
        </div>
      )}

      {/* Scrims, not solid bars: the sky keeps going behind the chrome, it just
          darkens enough under the text to stay readable. Each is only as tall as
          the block it sits under — the bottom one ran half the card and reached
          95% black, which put a wash over the whole lower dome, the half the
          unmapped skirt fills. */}
      <div className='pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[color-mix(in_srgb,var(--page)_70%,transparent)] to-transparent' />
      <div className='pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[color-mix(in_srgb,var(--page)_60%,transparent)] to-transparent' />

      <div className='pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 px-4 py-3.5'>
        <span className='text-[14px] font-semibold'>{t("obstruction.title")}</span>
        {/* The chrome layer lets clicks through to the scene behind it, so each
            control has to claim its own. */}
        <div className='flex items-center gap-3'>
          <span className='pointer-events-auto'>
            <SkyControl
              label={rotating ? t("obstruction.pauseRotation") : t("obstruction.resumeRotation")}
              pressed={!rotating}
              onClick={() => scene && setRotating(scene.toggleRotation())}
            >
              <PauseIcon playing={rotating} />
            </SkyControl>
          </span>
          <span className='pointer-events-auto'>
            <SkyControl
              label={trimmed ? t("obstruction.showUnmapped") : t("obstruction.hideUnmapped")}
              pressed={trimmed}
              onClick={() => setDomeTrimEnabled(!trimmed)}
            >
              <DomeIcon skirted={trimmed} />
            </SkyControl>
          </span>
          <button
            className='pointer-events-auto cursor-pointer border-0 bg-transparent p-0 font-sans text-[12.5px] font-medium text-(--accent) transition-[color,opacity] duration-120 hover:opacity-75'
            onClick={onOpenSatelliteView}
          >
            {t("obstruction.liveSatelliteView")}
          </button>
        </div>
      </div>

      <div className='pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-3.5'>
        <ObstructionKey centred />
        <ObstructionStats obstructionStats={obstructionStats} centred />
        {/* Over a live scene the callout takes a near-opaque dark ground, so the
            dots behind it don't read through the text. */}
        <Callout className='mt-3 border-hairline bg-[color-mix(in_srgb,var(--page)_80%,transparent)]'>
          {fractionObstructed < 0.005
            ? t("obstruction.clearViewNote")
            : t("obstruction.obstructedNote")}
        </Callout>
      </div>
    </div>
  );
}
