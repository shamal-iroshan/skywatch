// "Today" at a glance, since local midnight: data used, outages, latency and
// energy. Data, latency and energy come from the recorder's own summaries (no new
// dish polling); outages from the same rows as the events log.

import { memo, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRightIcon } from "lucide-react";
import type { OutageEvent } from "@core/telemetry";
import type { OutageReport } from "@core/postmortem";
import { gradeColorVar } from "@core/latencySummary";
import { useDataUsage } from "../../hooks/useDataUsage";
import { useEnergyHistory } from "../../hooks/useEnergyHistory";
import { useLatencyHistory } from "../../hooks/useLatencyHistory";
import { useNow } from "../../hooks/useNow";
import { formatEventDuration, formatGigabytes } from "../../lib/format";
import { startOfLocalDayMs, summarizeToday } from "./todaySummary";

function Cell({
  label,
  value,
  unit,
  caption,
  tone,
  onOpen,
}: {
  label: string;
  value: string;
  unit?: string;
  caption: ReactNode;
  tone?: "critical";
  onOpen?: () => void;
}) {
  const body = (
    <>
      <span className='flex items-center justify-between gap-2 text-[12px] text-ink-muted'>
        {label}
        {onOpen && <ChevronRightIcon aria-hidden className='size-3.5' />}
      </span>
      <span className='mt-1 flex items-baseline gap-1'>
        <span
          className={`text-[22px] leading-none font-semibold tabular-nums ${tone === "critical" ? "text-status-critical" : "text-ink"}`}
        >
          {value}
        </span>
        {unit && <span className='text-[12px] text-ink-muted'>{unit}</span>}
      </span>
      <span className='mt-1.5 truncate text-[11.5px] text-ink-muted'>{caption}</span>
    </>
  );
  const cell = "flex min-w-0 flex-col px-4 py-3 text-left";
  return onOpen ? (
    <button
      type='button'
      onClick={onOpen}
      className={`${cell} cursor-pointer transition-colors hover:bg-fill-subtle`}
    >
      {body}
    </button>
  ) : (
    <div className={cell}>{body}</div>
  );
}

export const TodayCard = memo(function TodayCard({
  outageEvents,
  reports,
  onOpenDataUsage,
  onOpenLatency,
}: {
  outageEvents: OutageEvent[];
  reports: OutageReport[];
  onOpenDataUsage?: () => void;
  onOpenLatency?: () => void;
}) {
  const { t } = useTranslation();
  // Durations show seconds, but the day's totals don't need a per-second redraw.
  const nowMs = useNow(15_000);
  const usage = useDataUsage("today", true);
  const energy = useEnergyHistory("today", true);
  const latency = useLatencyHistory("today", true);
  const today = useMemo(
    () => summarizeToday(outageEvents, reports, nowMs),
    [outageEvents, reports, nowMs],
  );

  const recorderOff = t("today.recorderOff");
  const usageData = usage.data;
  const total = usageData ? formatGigabytes(usageData.totalDownGB + usageData.totalUpGB) : null;
  const down = usageData ? formatGigabytes(usageData.totalDownGB) : null;
  const up = usageData ? formatGigabytes(usageData.totalUpGB) : null;

  const hoursSoFar = Math.max((nowMs - startOfLocalDayMs(nowMs)) / 3_600_000, 1 / 60);
  const kWh = energy.data?.totalKWh ?? null;

  // The dish's typical (median) ping today, with the day's grade and dropped pings.
  const pings = latency.data && latency.data.dish.count > 0 ? latency.data : null;
  const typicalMs = pings?.dish.p50 ?? null;
  const dropped = pings?.dish.dropPct ?? null;

  return (
    <section
      data-slot='today-card'
      aria-label={t("today.title")}
      className='flex min-w-0 items-stretch overflow-hidden rounded-lg border border-hairline bg-card max-[1080px]:flex-col'
    >
      <div className='flex flex-none flex-col justify-center px-4 py-3 max-[1080px]:pb-0'>
        <span className='text-[14px] font-semibold text-ink'>{t("today.title")}</span>
        <span className='text-[12px] text-ink-muted'>{t("today.sinceMidnight")}</span>
      </div>
      <div className='grid flex-1 grid-cols-4 divide-x divide-hairline max-[1080px]:grid-cols-2 max-[1080px]:divide-x-0'>
        <Cell
          label={t("today.dataUsed")}
          value={total ? total.value : "–"}
          unit={total?.unit}
          caption={
            down && up
              ? t("today.dataSplit", {
                  down: `${down.value} ${down.unit}`,
                  up: `${up.value} ${up.unit}`,
                })
              : recorderOff
          }
          onOpen={onOpenDataUsage}
        />
        <Cell
          label={t("today.outages")}
          value={String(today.outages)}
          tone={today.outages > 0 ? "critical" : undefined}
          caption={
            today.outages > 0
              ? t("today.longest", { duration: formatEventDuration(today.longestMs, t) })
              : t("today.noOutages")
          }
        />
        <Cell
          label={t("today.latency")}
          value={typicalMs === null ? "–" : typicalMs.toFixed(0)}
          unit={typicalMs === null ? undefined : "ms"}
          caption={
            pings ? (
              <>
                {t("today.grade")}{" "}
                <span
                  className='font-semibold'
                  style={{ color: `var(${gradeColorVar(pings.grade)})` }}
                >
                  {pings.grade}
                </span>
                {dropped !== null && ` · ${t("today.dropped", { percent: dropped.toFixed(1) })}`}
              </>
            ) : latency.data ? (
              t("today.noPings")
            ) : (
              recorderOff
            )
          }
          onOpen={onOpenLatency}
        />
        <Cell
          label={t("today.energy")}
          value={kWh === null ? "–" : kWh.toFixed(2)}
          unit={kWh === null ? undefined : "kWh"}
          caption={
            kWh === null
              ? recorderOff
              : t("today.averageDraw", { watts: ((kWh * 1000) / hoursSoFar).toFixed(0) })
          }
        />
      </div>
    </section>
  );
});
