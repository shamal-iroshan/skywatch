// Legend and stat blocks for the dome. The dashboard card shows the obstruction
// half as a grid; the sky view's dock shows everything as one divided strip.

import { useTranslation } from "react-i18next";
import type { DishObstructionStatsJson } from "@core/dishClient";
import type { SatelliteFeed } from "../../hooks/useSatellites";
import { StatLabel } from "../shared/InfoDot";

export const skyLegendClass = "flex flex-wrap gap-x-4 gap-y-2.5 pt-1";
export const skyStatsClass = "mt-2.5 grid grid-cols-2 gap-x-3.5 gap-y-2";
const legendItem =
  "inline-flex items-center gap-[7px] text-[12.5px] font-medium text-ink-secondary";
const legendCell = "size-[9px] flex-none rounded-full";

function LegendEntry({ color, label }: { color: string; label: string }) {
  return (
    <span className={legendItem}>
      <span className={legendCell} style={{ background: color }} />
      {label}
    </span>
  );
}

/** The obstruction-map key. `withServing` adds the accent entry, which only the
 *  satellite view has anything to key — its craft are recognisable models, so
 *  the only colour worth naming is the one that marks the serving one.
 *  `centred` is for chrome floating over a scene, where a centred row reads as
 *  part of the composition rather than as text stuck to the left edge. */
export function ObstructionKey({
  withServing = false,
  centred = false,
}: {
  withServing?: boolean;
  centred?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className={`${skyLegendClass}${centred ? " justify-center" : ""}`}>
      <span className={legendItem}>
        <span className={legendCell} style={{ background: "var(--sky-unmapped)", opacity: 0.45 }} />
        {t("obstruction.legendUnmapped")}
      </span>
      <LegendEntry color='var(--sky-clear)' label={t("obstruction.legendClear")} />
      <LegendEntry color='var(--sky-partial)' label={t("obstruction.legendPartial")} />
      <LegendEntry color='var(--sky-obstructed)' label={t("obstruction.legendObstructions")} />
      {withServing && <LegendEntry color='var(--accent)' label={t("obstruction.legendServing")} />}
    </div>
  );
}

type StatsVariant = "grid" | "strip";

/** One strip cell: hairline-divided, so the row reads as an instrument readout.
 *  Sized from its content, so a long figure is never the one that gets cut. */
const stripCell = "min-w-[128px] flex-auto border-r border-hairline px-4 py-2.5 last:border-r-0";

function Stat({
  label,
  value,
  tip,
  wide,
  centred,
  accent,
  variant,
}: {
  label: string;
  value: string;
  tip?: string;
  /** Spans both grid columns, or takes a double share of the strip. */
  wide?: boolean;
  centred?: boolean;
  /** Paints the value in the accent: the serving satellite's colour. */
  accent?: boolean;
  variant: StatsVariant;
}) {
  const strip = variant === "strip";
  return (
    <div
      data-slot='sky-stat'
      className={
        strip ? `${stripCell}${wide ? " grow-[2]" : ""}` : centred ? "text-center" : undefined
      }
      style={!strip && wide ? { gridColumn: "1 / -1" } : undefined}
    >
      {tip ? (
        <StatLabel className={strip ? "flex text-[11px]" : "block"} tip={tip}>
          {label}
        </StatLabel>
      ) : (
        <span
          className={`block font-medium text-muted-foreground ${strip ? "text-[11px]" : "text-[11.5px]"}`}
        >
          {label}
        </span>
      )}
      <span
        className={`font-mono font-semibold tabular-nums ${strip ? "block truncate text-[13.5px]" : "text-[14px]"}`}
        style={accent ? { color: "var(--accent)" } : undefined}
      >
        {value}
      </span>
    </div>
  );
}

/** Obstruction figures, plus the satellite feed's own once it is live. */
export function ObstructionStats({
  obstructionStats,
  satellites,
  centred = false,
  variant = "grid",
  obstructedTip,
}: {
  obstructionStats?: DishObstructionStatsJson;
  /** Omitted on the standard card, which shows obstruction figures only. */
  satellites?: SatelliteFeed;
  /** Centres each figure in its column, for chrome floating over a scene. */
  centred?: boolean;
  /** "strip" lays every figure out in one hairline-divided row; with a feed that
   *  isn't live yet its cells hold a dash, so the row never jumps. */
  variant?: StatsVariant;
  /** An explanation for the obstructed figure. */
  obstructedTip?: string;
}) {
  const { t } = useTranslation();
  const fractionObstructed = obstructionStats?.fractionObstructed ?? 0;
  const validHours = (obstructionStats?.validS ?? 0) / 3600;
  const stats = satellites?.stats;
  const feedLive = satellites?.feedState === "active" && stats !== undefined;
  const strip = variant === "strip";
  const showFeed = feedLive || (strip && satellites !== undefined);
  const dash = "—";

  return (
    <div className={strip ? "flex flex-wrap" : skyStatsClass}>
      <Stat
        variant={variant}
        centred={centred}
        label={t("metrics.skyObstructed")}
        value={`${(fractionObstructed * 100).toFixed(2)}%`}
        tip={obstructedTip}
      />
      <Stat
        variant={variant}
        centred={centred}
        label={t("obstruction.observedFor")}
        value={t("obstruction.observedHours", { hours: validHours.toFixed(1) })}
      />
      {showFeed && (
        <>
          <Stat
            variant={variant}
            label={t("obstruction.satellitesOverhead")}
            value={
              feedLive
                ? t("obstruction.overheadValue", {
                    inView: stats.inViewCount,
                    serviceable: stats.serviceableCount,
                  })
                : dash
            }
            tip={t("obstruction.satellitesOverheadTip")}
          />
          <Stat
            variant={variant}
            label={t("obstruction.next30Min")}
            value={
              !feedLive
                ? dash
                : stats.forecastMinServiceable30m === null
                  ? "…"
                  : t("obstruction.serviceableCount", { count: stats.forecastMinServiceable30m })
            }
            tip={t("obstruction.next30MinTip")}
          />
          <Stat
            variant={variant}
            wide
            accent={strip && feedLive && stats.servingCandidate !== null}
            label={t("obstruction.likelyServing")}
            value={
              !feedLive
                ? dash
                : stats.servingCandidate
                  ? t("obstruction.servingValue", {
                      name: stats.servingCandidate.name,
                      elevation: stats.servingCandidate.elevationDeg.toFixed(0),
                      range: stats.servingCandidate.rangeKm.toFixed(0),
                    })
                  : t("obstruction.noneAbove25")
            }
            tip={t("obstruction.likelyServingTip")}
          />
        </>
      )}
    </div>
  );
}
