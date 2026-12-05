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
import { ObstructionCard } from "../obstruction/ObstructionCard";
import { OutageLog } from "../alerts/OutageLog";
import { SearchingHero } from "./SearchingHero";
import { TodayCard } from "./TodayCard";
import { DishTerminalCard } from "./DishTerminalCard";
import { SectionCard } from "../ui/section-card";
import {
  throughputSeries,
  latencySeries,
  powerSeries,
  buildStatDetails,
} from "../../lib/statDetails";
import { DetailsModal } from "../ui/details-modal";
import { StatDetailPanel } from "./StatDetailPanel";
import { useStoredState } from "../../hooks/useStoredState";
import {
  CHART_MODE_KEY,
  METER_STYLES_KEY,
  parseChartMode,
  parseMeterStyles,
  type MeterCard,
  type MeterStyle,
} from "../../lib/dashboardMeters";
import { LatencyCard, PowerCard, ThroughputCard } from "./ChartCards";

/** How many leading stat tiles the Live-mode meters stand in for. */
const LIVE_METER_TILES = 4;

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
  // Remembered across launches. Live mode only changes what is drawn: the
  // samples behind the charts keep being recorded.
  const [chartMode, setChartMode] = useStoredState(CHART_MODE_KEY, parseChartMode);
  const [meterStyles, setMeterStyles] = useStoredState(METER_STYLES_KEY, parseMeterStyles);
  const liveMode = chartMode === "live";
  const meterProps = (card: MeterCard) => ({
    mode: chartMode,
    meterStyle: meterStyles[card],
    onMeterStyleChange: (style: MeterStyle) => setMeterStyles({ ...meterStyles, [card]: style }),
  });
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

  const latencyQualityCaption =
    !latencyQuality.unavailable && latencyQuality.data ? (
      <LatencyQualityCaption score={latencyQuality.data.score} grade={latencyQuality.data.grade} />
    ) : undefined;

  // Download, upload, latency and power come first, in that order: in Live mode
  // the chart cards' meters show those four, and the Live card drops them.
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
      caption: latencyQualityCaption ?? t("metrics.popPingLive"),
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
          {/* In Live mode the card holds only two tiles: it keeps to its content
              and the sky map below takes the spare height instead. */}
          <SectionCard title={t("metrics.live")} className={liveMode ? undefined : "flex-1"}>
            {liveMode ? (
              // The meters on the right already show download, upload, latency
              // and power (and open their panels), so only what they don't is here.
              <div className='flex flex-col divide-y divide-hairline'>
                {statTiles.slice(LIVE_METER_TILES).map((tile) => (
                  <StatTile key={tile.label} size='lg' {...tile} />
                ))}
              </div>
            ) : (
              <>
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
              </>
            )}
          </SectionCard>

          <ObstructionCard
            obstructionMap={obstructionMap}
            obstructionStats={status?.obstructionStats}
            status={status}
            onOpenSatelliteView={onOpenSatelliteView}
            className={liveMode ? "flex-1" : undefined}
          />
        </div>

        {/* Right column: the charts */}
        <div className='col-span-8 flex min-w-0 flex-col gap-4'>
          <ThroughputCard
            {...meterProps("throughput")}
            onModeChange={setChartMode}
            samples={chartSamples}
            series={chartSeries.throughput}
            windowMinutes={windowMinutes}
            onWindowMinutesChange={onWindowMinutesChange}
            outageEvents={outageEvents}
            downlinkBps={status ? (status.downlinkThroughputBps ?? 0) : null}
            uplinkBps={status ? (status.uplinkThroughputBps ?? 0) : null}
            onOpenDetail={setOpenDetailId}
          />

          <div className='grid grid-cols-2 gap-4 max-[1080px]:grid-cols-1'>
            <LatencyCard
              {...meterProps("latency")}
              samples={chartSamples}
              series={chartSeries.latency}
              windowMinutes={windowMinutes}
              outageEvents={outageEvents}
              latencyMs={liveLatencyMs}
              quality={latencyQualityCaption}
              onOpenDetail={setOpenDetailId}
            />
            <PowerCard
              {...meterProps("power")}
              samples={powerChartSamples}
              series={chartSeries.power}
              windowMinutes={windowMinutes}
              windowEndMs={powerWindowEndMs}
              averagePowerW={averagePowerW}
              powerW={status ? livePowerW : null}
              onOpenDetail={setOpenDetailId}
            />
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
