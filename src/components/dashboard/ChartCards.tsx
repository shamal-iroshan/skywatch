// The throughput, latency and power cards on the right of the dashboard. Each
// shows its history chart, or in Live mode only the current reading, as an
// analog dial or a digital number (chosen per card). The Chart / Live switch
// sits on the throughput card and applies to all three; recording carries on
// either way, so the charts come back whole.

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { OutageEvent, TelemetrySample } from "@core/telemetry";
import { TelemetryChart, type ChartSeries } from "../shared/TelemetryChart";
import { SectionCard } from "../ui/section-card";
import { SegmentedControl } from "../ui/segmented-control";
import { formatThroughput, formatThroughputLabel, formatThroughputTick } from "../../lib/format";
import {
  CHART_WINDOW_MINUTES,
  LATENCY_SCALE,
  POWER_SCALE,
  THROUGHPUT_SCALE,
  type ChartMode,
  type MeterStyle,
} from "../../lib/dashboardMeters";
import { LiveMeter } from "./LiveMeter";

const WINDOW_OPTIONS = CHART_WINDOW_MINUTES.map((minutes) => ({
  label: minutes < 60 ? `${minutes}M` : `${minutes / 60}H`,
  value: String(minutes),
}));

const legendItem = "inline-flex items-center gap-1.5 text-[11.5px] text-ink-secondary";

function ModeSwitch({ mode, onChange }: { mode: ChartMode; onChange: (mode: ChartMode) => void }) {
  const { t } = useTranslation();
  return (
    <span title={t("metrics.chartOrLiveHint")} className='inline-flex'>
      <SegmentedControl
        options={[
          { label: t("metrics.viewChart"), value: "chart" },
          { label: t("metrics.live"), value: "live" },
        ]}
        value={mode}
        onChange={onChange}
        label={t("metrics.chartOrLive")}
      />
    </span>
  );
}

function StyleSwitch({
  meterStyle,
  onChange,
}: {
  meterStyle: MeterStyle;
  onChange: (style: MeterStyle) => void;
}) {
  const { t } = useTranslation();
  return (
    <SegmentedControl
      options={[
        { label: t("metrics.meterAnalog"), value: "analog" },
        { label: t("metrics.meterDigital"), value: "digital" },
      ]}
      value={meterStyle}
      onChange={onChange}
      label={t("metrics.meterStyle")}
    />
  );
}

interface MeterProps {
  mode: ChartMode;
  meterStyle: MeterStyle;
  onMeterStyleChange: (style: MeterStyle) => void;
}

/** Opens a reading's detail panel, keyed as the dashboard's stat details are
 *  ("download", "latency", …). In Live mode the meters stand in for the Live
 *  card's tiles, so they open the same panels. */
type OpenDetail = (id: "download" | "upload" | "latency" | "power") => void;

interface ChartProps {
  samples: TelemetrySample[];
  series: ChartSeries[];
  windowMinutes: number;
}

const THROUGHPUT_HEIGHT = 260;
const SMALL_CARD_HEIGHT = 180;
// A touch taller than the chart: a dial in a half-width card is otherwise too
// small for its tick labels to read.
const SMALL_METER_HEIGHT = 200;

/** Download and upload: the legend and the 15M / 1H / 6H window in chart mode,
 *  two meters side by side in live mode. Carries the Chart / Live switch. */
export function ThroughputCard({
  mode,
  onModeChange,
  meterStyle,
  onMeterStyleChange,
  samples,
  series,
  windowMinutes,
  onWindowMinutesChange,
  outageEvents,
  downlinkBps,
  uplinkBps,
  onOpenDetail,
}: MeterProps &
  ChartProps & {
    onModeChange: (mode: ChartMode) => void;
    onWindowMinutesChange: (minutes: number) => void;
    outageEvents: OutageEvent[];
    /** Null until the dish has answered. */
    downlinkBps: number | null;
    uplinkBps: number | null;
    onOpenDetail: OpenDetail;
  }) {
  const { t } = useTranslation();
  const live = mode === "live";
  return (
    <SectionCard
      title={t("metrics.throughput")}
      headerAction={
        <div className='flex items-center gap-4'>
          {live ? (
            <StyleSwitch meterStyle={meterStyle} onChange={onMeterStyleChange} />
          ) : (
            <>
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
                options={WINDOW_OPTIONS}
                value={String(windowMinutes)}
                onChange={(minutes) => onWindowMinutesChange(Number(minutes))}
                label={t("metrics.chartTimeWindow")}
              />
            </>
          )}
          <ModeSwitch mode={mode} onChange={onModeChange} />
        </div>
      }
    >
      {live ? (
        <div className='grid grid-cols-2 gap-4'>
          <LiveMeter
            meterStyle={meterStyle}
            reading={downlinkBps === null ? null : downlinkBps / 1e6}
            display={formatThroughput(downlinkBps ?? 0)}
            scale={THROUGHPUT_SCALE}
            colorVar='--series-down'
            label={t("metrics.download")}
            height={THROUGHPUT_HEIGHT}
            onOpen={() => onOpenDetail("download")}
            openLabel={t("metrics.openDetails", { name: t("metrics.download") })}
          />
          <LiveMeter
            meterStyle={meterStyle}
            reading={uplinkBps === null ? null : uplinkBps / 1e6}
            display={formatThroughput(uplinkBps ?? 0)}
            scale={THROUGHPUT_SCALE}
            colorVar='--series-up'
            label={t("metrics.upload")}
            height={THROUGHPUT_HEIGHT}
            onOpen={() => onOpenDetail("upload")}
            openLabel={t("metrics.openDetails", { name: t("metrics.upload") })}
          />
        </div>
      ) : (
        <TelemetryChart
          samples={samples}
          series={series}
          windowMinutes={windowMinutes}
          formatValue={formatThroughputLabel}
          formatTick={formatThroughputTick}
          outageEvents={outageEvents}
          height={THROUGHPUT_HEIGHT}
        />
      )}
    </SectionCard>
  );
}

export function LatencyCard({
  mode,
  meterStyle,
  onMeterStyleChange,
  samples,
  series,
  windowMinutes,
  outageEvents,
  latencyMs,
  quality,
  onOpenDetail,
}: MeterProps &
  ChartProps & {
    outageEvents: OutageEvent[];
    /** Null when the dish has no ping reading right now. */
    latencyMs: number | null;
    /** The latency quality line ("Quality: 92, grade A"), when known. */
    quality?: ReactNode;
    onOpenDetail: OpenDetail;
  }) {
  const { t } = useTranslation();
  const live = mode === "live";
  return (
    <SectionCard
      title={t("metrics.latency")}
      meta={t("metrics.latencyMeta")}
      headerAction={
        live ? <StyleSwitch meterStyle={meterStyle} onChange={onMeterStyleChange} /> : undefined
      }
    >
      {live ? (
        <LiveMeter
          meterStyle={meterStyle}
          reading={latencyMs}
          display={{ value: (latencyMs ?? 0).toFixed(0), unit: "ms" }}
          scale={LATENCY_SCALE}
          colorVar='--chart-ink'
          caption={quality ?? t("metrics.popPingLive")}
          height={SMALL_METER_HEIGHT}
          onOpen={() => onOpenDetail("latency")}
          openLabel={t("metrics.openDetails", { name: t("metrics.latency") })}
        />
      ) : (
        <TelemetryChart
          samples={samples}
          series={series}
          windowMinutes={windowMinutes}
          formatValue={(value) => `${value.toFixed(0)} ms`}
          outageEvents={outageEvents}
          height={SMALL_CARD_HEIGHT}
        />
      )}
    </SectionCard>
  );
}

export function PowerCard({
  mode,
  meterStyle,
  onMeterStyleChange,
  samples,
  series,
  windowMinutes,
  windowEndMs,
  averagePowerW,
  powerW,
  onOpenDetail,
}: MeterProps &
  ChartProps & {
    windowEndMs: number;
    averagePowerW: number;
    /** Null until the dish has answered. */
    powerW: number | null;
    onOpenDetail: OpenDetail;
  }) {
  const { t } = useTranslation();
  const live = mode === "live";
  const dailyEnergy = t("metrics.powerMeta", { value: ((averagePowerW * 24) / 1000).toFixed(2) });
  return (
    <SectionCard
      title={t("metrics.powerDraw")}
      meta={dailyEnergy}
      headerAction={
        live ? <StyleSwitch meterStyle={meterStyle} onChange={onMeterStyleChange} /> : undefined
      }
    >
      {live ? (
        <LiveMeter
          meterStyle={meterStyle}
          reading={powerW}
          display={{ value: (powerW ?? 0).toFixed(0), unit: "W" }}
          scale={POWER_SCALE}
          colorVar='--chart-ink'
          caption={dailyEnergy}
          height={SMALL_METER_HEIGHT}
          onOpen={() => onOpenDetail("power")}
          openLabel={t("metrics.openDetails", { name: t("metrics.powerDraw") })}
        />
      ) : (
        <TelemetryChart
          samples={samples}
          series={series}
          windowMinutes={windowMinutes}
          formatValue={(value) => `${value.toFixed(0)} W`}
          windowEndMs={windowEndMs}
          height={SMALL_CARD_HEIGHT}
        />
      )}
    </SectionCard>
  );
}
