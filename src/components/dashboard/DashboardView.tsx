// The main dashboard. Left: the Live tiles and the obstruction dome. Right: the
// throughput, latency and power charts and the events log. The dish's own facts
// run full width underneath. Shows the "searching for dish" screen until the
// dish has been reached at least once.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DishStatusJson, DishObstructionMapJson } from "@core/dishClient";
import { readRouterLatencyMs, type OutageEvent, type TelemetrySample } from "@core/telemetry";
import type { OutageReport } from "@core/postmortem";
import type { DishConnectionState } from "../../hooks/useDishTelemetry";
import type { DeviceAlerts } from "../../hooks/useDeviceAlerts";
import type { LiveSparklines } from "../../hooks/useLiveReadings";
import { gradeColorVar } from "@core/latencySummary";
import { StatTile, type StatTileProps as StatTileConfig } from "./StatTile";
import { LatencyDetailPanel } from "./LatencyDetailPanel";
import { useLatencyHistory } from "../../hooks/useLatencyHistory";
import { TelemetryChart, type ChartSeries } from "../shared/TelemetryChart";
import { ObstructionCard } from "../obstruction/ObstructionCard";
import { OutageLog } from "../alerts/OutageLog";
import { SearchingHero } from "./SearchingHero";
import { TodayCard } from "./TodayCard";
import { DishTerminalCard } from "./DishTerminalCard";
import { SegmentedControl } from "../ui/segmented-control";
import { SectionCard } from "../ui/section-card";
import {
  throughputSeries,
  latencySeries,
  powerSeries,
  buildStatDetails,
} from "../../lib/statDetails";
import { DetailsModal } from "../ui/details-modal";
import { StatDetailPanel } from "./StatDetailPanel";
import { formatThroughputLabel, formatThroughputTick } from "../../lib/format";

const CHART_TIME_RANGES: { label: string; minutes: number }[] = [
  { label: "15M", minutes: 15 },
  { label: "1H", minutes: 60 },
  { label: "6H", minutes: 360 },
];

const CHART_TIME_RANGE_FILTER_OPTIONS = CHART_TIME_RANGES.map((range) => ({
  label: range.label,
  value: String(range.minutes),
}));

const legendItem = "inline-flex items-center gap-1.5 text-[11.5px] text-ink-secondary";

interface DashboardViewProps {
  status: DishStatusJson | null;
  connectionState: DishConnectionState;
  /** Debounced offline flag from the telemetry hook — the terminal card's stale
   *  badge keys off this, not the raw connectionState, so a blip doesn't flash it. */
  stale: boolean;
  obstructionMap: DishObstructionMapJson | null;
  /** Feeds the terminal card's health checks. */
  deviceAlerts: DeviceAlerts;
  liveDownlink: { value: string; unit: string };
  liveUplink: { value: string; unit: string };
  sparklines: LiveSparklines;
  livePowerW: number;
  recentPingSuccessPercent: number;
  windowMinutes: number;
  onWindowMinutesChange: (minutes: number) => void;
  chartSamples: TelemetrySample[];
  powerChartSamples: TelemetrySample[];
  powerWindowEndMs: number;
  averagePowerW: number;
  outageEvents: OutageEvent[];
  thermalEvents: OutageEvent[];
  reports: OutageReport[];
  samples: TelemetrySample[];
  onOpenSatelliteView: () => void;
  onExpandTerminal: () => void;
  /** Opens the network panel on one device, from an event that names it. */
  onOpenDevice: (entryKey: string) => void;
  /** Opens the data usage panel, from the Today card's data figure. */
  onOpenDataUsage?: () => void;
}

export function DashboardView({
  status,
  connectionState,
  stale,
  obstructionMap,
  deviceAlerts,
  liveDownlink,
  liveUplink,
  sparklines,
  livePowerW,
  recentPingSuccessPercent,
  windowMinutes,
  onWindowMinutesChange,
  chartSamples,
  powerChartSamples,
  powerWindowEndMs,
  averagePowerW,
  outageEvents,
  thermalEvents,
  reports,
  samples,
  onOpenSatelliteView,
  onExpandTerminal,
  onOpenDevice,
  onOpenDataUsage,
}: DashboardViewProps) {
  const { t } = useTranslation();
  const [openDetailId, setOpenDetailId] = useState<string | null>(null);
  const latencyQuality = useLatencyHistory("1h", true);
  // Memoised on `t` so each chart keeps one series array per language and its
  // bucket-binning memo is not invalidated every render.
  const chartSeries = useMemo(
    () => ({
      throughput: throughputSeries(t),
      latency: latencySeries(t),
      power: powerSeries(t),
    }),
    [t],
  );
  const statDetails = useMemo(
    () =>
      buildStatDetails({
        status,
        currentPowerW: livePowerW,
        powerWindowEndMs,
        recentPingSuccessPercent,
        outageEvents,
        t,
      }),
    [status, livePowerW, powerWindowEndMs, recentPingSuccessPercent, outageEvents, t],
  );
  // One list for as long as the events hold still, so the log can skip the
  // dashboard's every-second redraw.
  const logEvents = useMemo(
    () => [...outageEvents, ...thermalEvents],
    [outageEvents, thermalEvents],
  );

  const openDetail = openDetailId ? statDetails[openDetailId] : null;
  const detailModal = openDetail && (
    <DetailsModal
      title={openDetail.modalTitle ?? openDetail.label}
      onClose={() => setOpenDetailId(null)}
    >
      {openDetailId === "latency" ? (
        <LatencyDetailPanel detail={openDetail} samples={samples} />
      ) : (
        <StatDetailPanel detail={openDetail} samples={samples} />
      )}
    </DetailsModal>
  );

  if (connectionState === "unreachable" && status === null && samples.length === 0) {
    return (
      <>
        {detailModal}
        <SearchingHero />
      </>
    );
  }

  // popPingLatencyMs carries the same non-measurement sentinels (proto3's
  // omitted zero, an occasional negative) that readRouterLatencyMs already
  // filters for the router's own reading — the tile must reject them too.
  const liveLatencyMs = readRouterLatencyMs(status?.popPingLatencyMs);

  const statTiles: StatTileConfig[] = [
    {
      label: t("metrics.download"),
      value: liveDownlink.value,
      unit: liveDownlink.unit,
      caption: t("metrics.currentTraffic"),
      sparkValues: sparklines.downlink,
      sparkColorVar: "--series-down",
      onOpenDetail: () => setOpenDetailId("download"),
    },
    {
      label: t("metrics.upload"),
      value: liveUplink.value,
      unit: liveUplink.unit,
      caption: t("metrics.currentTraffic"),
      sparkValues: sparklines.uplink,
      sparkColorVar: "--series-up",
      onOpenDetail: () => setOpenDetailId("upload"),
    },
    {
      label: t("metrics.latency"),
      value: (liveLatencyMs ?? 0).toFixed(0),
      unit: "ms",
      caption:
        !latencyQuality.unavailable && latencyQuality.data ? (
          <LatencyQualityCaption
            score={latencyQuality.data.score}
            grade={latencyQuality.data.grade}
          />
        ) : (
          t("metrics.popPingLive")
        ),
      sparkValues: sparklines.latency,
      onOpenDetail: () => setOpenDetailId("latency"),
    },
    {
      label: t("metrics.powerDraw"),
      value: livePowerW.toFixed(0),
      unit: "W",
      caption: t("metrics.currentDraw"),
      sparkValues: sparklines.power,
      onOpenDetail: () => setOpenDetailId("power"),
    },
    {
      label: t("metrics.pingSuccess"),
      value: recentPingSuccessPercent.toFixed(1),
      unit: "%",
      caption: t("metrics.lastMinute"),
      sparkValues: sparklines.pingSuccess,
      onOpenDetail: () => setOpenDetailId("pingSuccess"),
    },
    {
      label: t("metrics.skyObstructed"),
      value: ((status?.obstructionStats?.fractionObstructed ?? 0) * 100).toFixed(2),
      unit: "%",
      caption: status?.obstructionStats?.patchesValid
        ? t("metrics.patchesMapped", { count: status.obstructionStats.patchesValid })
        : t("metrics.allTimeView"),
    },
  ];

  return (
    <main className='mx-auto flex max-w-[1400px] flex-col gap-4 px-6 pt-5 pb-16 animate-[rise_300ms_ease_both]'>
      <TodayCard
        outageEvents={outageEvents}
        reports={reports}
        onOpenDataUsage={onOpenDataUsage}
        onOpenLatency={() => setOpenDetailId("latency")}
      />
      <section className='grid grid-cols-12 gap-4 max-[1080px]:flex max-[1080px]:flex-col'>
        {/* Left column: the live figures and the sky */}
        <div className='col-span-4 flex min-w-0 flex-col gap-4'>
          <SectionCard title={t("metrics.live")} className='flex-1'>
            <div className='flex flex-col divide-y divide-hairline'>
              {statTiles.slice(0, 2).map((tile) => (
                <StatTile key={tile.label} size='lg' {...tile} />
              ))}
            </div>
            <div className='mt-3 grid grid-cols-2 gap-2'>
              {statTiles.slice(2).map((tile) => (
                <StatTile key={tile.label} size='sm' {...tile} />
              ))}
            </div>
          </SectionCard>

          <ObstructionCard
            obstructionMap={obstructionMap}
            obstructionStats={status?.obstructionStats}
            status={status}
            onOpenSatelliteView={onOpenSatelliteView}
          />
        </div>

        {/* Right column: the charts */}
        <div className='col-span-8 flex min-w-0 flex-col gap-4'>
          <ThroughputCard
            samples={chartSamples}
            series={chartSeries.throughput}
            windowMinutes={windowMinutes}
            onWindowMinutesChange={onWindowMinutesChange}
            outageEvents={outageEvents}
          />

          <div className='grid grid-cols-2 gap-4 max-[1080px]:grid-cols-1'>
            <SectionCard title={t("metrics.latency")} meta={t("metrics.latencyMeta")}>
              <TelemetryChart
                samples={chartSamples}
                series={chartSeries.latency}
                windowMinutes={windowMinutes}
                formatValue={(value) => `${value.toFixed(0)} ms`}
                outageEvents={outageEvents}
                height={180}
              />
            </SectionCard>

            <SectionCard
              title={t("metrics.powerDraw")}
              meta={t("metrics.powerMeta", {
                value: ((averagePowerW * 24) / 1000).toFixed(2),
              })}
            >
              <TelemetryChart
                samples={powerChartSamples}
                series={chartSeries.power}
                windowMinutes={windowMinutes}
                formatValue={(value) => `${value.toFixed(0)} W`}
                windowEndMs={powerWindowEndMs}
                height={180}
              />
            </SectionCard>
          </div>

          {/* What happened, filling whatever the Live column leaves */}
          <OutageLog outageEvents={logEvents} reports={reports} onOpenDevice={onOpenDevice} />
        </div>
      </section>

      {/* The terminal's own facts, full width */}
      <section className='flex flex-col'>
        {status ? (
          <DishTerminalCard
            status={status}
            health={deviceAlerts}
            stale={stale}
            onExpand={onExpandTerminal}
          />
        ) : (
          <SectionCard
            title={t("navigation.dishTerminal")}
            meta={
              connectionState === "unreachable"
                ? t("metrics.dishNotAnswering")
                : t("metrics.waitingForDish")
            }
          />
        )}
      </section>
      {detailModal}
    </main>
  );
}

/** "Quality: 92, grade A" under the latency tile. */
function LatencyQualityCaption({ score, grade }: { score: number; grade: string }) {
  const { t } = useTranslation();
  return (
    <span className='whitespace-nowrap'>
      {t("metrics.quality")}:{" "}
      <span className='text-[13px] font-semibold text-foreground'>{score}</span>,{" "}
      {t("metrics.grade")}{" "}
      <span className='text-[10px]' style={{ color: `var(${gradeColorVar(grade)})` }}>
        {grade}
      </span>
    </span>
  );
}

/** The throughput chart, with its legend and the 15M / 1H / 6H window switch. */
function ThroughputCard({
  samples,
  series,
  windowMinutes,
  onWindowMinutesChange,
  outageEvents,
}: {
  samples: TelemetrySample[];
  series: ChartSeries[];
  windowMinutes: number;
  onWindowMinutesChange: (minutes: number) => void;
  outageEvents: OutageEvent[];
}) {
  const { t } = useTranslation();
  return (
    <SectionCard
      title={t("metrics.throughput")}
      headerAction={
        <div className='flex items-center gap-4'>
          <div className='flex items-center gap-3'>
            {series.map((entry) => (
              <span key={entry.id} className={legendItem}>
                <span
                  className='size-2 flex-none rounded-full'
                  style={{ background: `var(${entry.colorVar})` }}
                />{" "}
                {entry.label}
              </span>
            ))}
          </div>
          <SegmentedControl
            options={CHART_TIME_RANGE_FILTER_OPTIONS}
            value={String(windowMinutes)}
            onChange={(minutes) => onWindowMinutesChange(Number(minutes))}
            label={t("metrics.chartTimeWindow")}
          />
        </div>
      }
    >
      <TelemetryChart
        samples={samples}
        series={series}
        windowMinutes={windowMinutes}
        formatValue={formatThroughputLabel}
        formatTick={formatThroughputTick}
        outageEvents={outageEvents}
        height={260}
      />
    </SectionCard>
  );
}
