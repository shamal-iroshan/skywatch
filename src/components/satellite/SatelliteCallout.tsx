// Anchored detail card for a tapped satellite.
//
// The outer div is positioned imperatively by the draw loop every frame (so the
// card tracks its satellite without a React render per frame), which is why the
// ref must land on it and why it starts hidden: `drawDome` is what reveals it,
// after it knows where the satellite actually is on screen.

import { forwardRef } from "react";
import { useTranslation } from "react-i18next";
import type { SatelliteSky } from "../../lib/satellites";
import { Badge } from "../ui/badge";

export interface SelectedSatellite {
  sky: SatelliteSky;
  isServing: boolean;
}

export const SatelliteCallout = forwardRef<
  HTMLDivElement,
  { selected: SelectedSatellite | null; onClose: () => void }
>(function SatelliteCallout({ selected, onClose }, ref) {
  const { t } = useTranslation();
  return (
    <div
      ref={ref}
      // The same flat surface as the bars around the stage, so a tapped
      // satellite's card reads as part of the instrument.
      className='pointer-events-auto absolute z-[6] min-w-[184px] rounded-md border border-hairline bg-surface px-3 pt-[9px] pb-2.5 [box-shadow:var(--shadow-pop)]'
      style={{ display: "none" }}
    >
      {selected && (
        <>
          <div className='-mx-3 mb-2 flex items-center gap-[7px] border-b border-hairline px-3 pb-[7px]'>
            {/* The accent is the view's word for "serving", so the name's own
                colour says which this is — no separate tag needed. */}
            <span
              className='font-mono text-[11.5px] font-semibold tracking-[0.04em] tabular-nums'
              style={{ color: selected.isServing ? "var(--accent)" : "var(--ink)" }}
            >
              {selected.sky.name.replace(/\s*\[DTC\]\s*/, "")}
            </span>
            {/\[DTC\]/.test(selected.sky.name) && <Badge variant='tag'>DTC</Badge>}
            <button
              className='ml-auto cursor-pointer border-0 bg-transparent pl-1 text-[15px] leading-none text-muted-foreground hover:text-foreground'
              aria-label={t("satellite.closeDetails")}
              onClick={onClose}
            >
              ×
            </button>
          </div>
          <div className='grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-[3px] font-mono text-[11px] tabular-nums [&>span:nth-child(odd)]:text-muted-foreground [&>span:nth-child(even)]:text-right'>
            <span>{t("satellite.elevation")}</span>
            <span>{selected.sky.elevationDeg.toFixed(1)}°</span>
            <span>{t("satellite.azimuth")}</span>
            <span>{((selected.sky.azimuthDeg + 360) % 360).toFixed(1)}°</span>
            <span>{t("satellite.altitude")}</span>
            <span>
              {selected.sky.altitudeKm !== undefined
                ? `${selected.sky.altitudeKm.toFixed(0)} km`
                : "—"}
            </span>
            <span>{t("satellite.distance")}</span>
            <span>{selected.sky.rangeKm.toFixed(0)} km</span>
            <span>{t("satellite.speed")}</span>
            <span>
              {selected.sky.speedKmS !== undefined
                ? `${selected.sky.speedKmS.toFixed(1)} km/s`
                : "—"}
            </span>
          </div>
        </>
      )}
    </div>
  );
});
