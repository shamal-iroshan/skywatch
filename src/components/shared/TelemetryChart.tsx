// Reusable time-series chart: hairline grid, 2px round lines, 10% area wash,
// outage bands, crosshair + tooltip. Samples are bucketed per pixel.

import { useCallback, useId, useMemo, useState } from "react";
import { outageEventKind, type TelemetrySample, type OutageEvent } from "@core/telemetry";
import { formatClockTime } from "../../lib/format";
import {
  Crosshair,
  NoDataBands,
  OutageBands,
  PlotBaseline,
  PlotGrid,
  PlotTimeAxis,
  SeriesArea,
  SeriesLine,
  WashGradient,
  type PlotFrame,
} from "./chartMarks";
import { useNow } from "../../hooks/useNow";
import { useTimeLocale } from "../../hooks/useTimeLocale";
import { useElementWidth } from "../../hooks/useElementWidth";
import { areaPath, linePath, toRuns, yAxisScale } from "./chartGeometry";
import { telemetryBuckets } from "./telemetryBuckets";

export interface ChartSeries {
  id: string;
  label: string;
  colorVar: string;
  getValue: (sample: TelemetrySample) => number | null;
  bucketReduce?: "avg" | "max" | "min";
}

interface TelemetryChartProps {
  samples: TelemetrySample[];
  series: ChartSeries[];
  windowMinutes: number;
  formatValue: (value: number) => string;
  /** Compact formatter for y-axis ticks; defaults to formatValue. */
  formatTick?: (value: number) => string;
  height?: number;
  outageEvents?: OutageEvent[];
  areaWash?: boolean;
  /** Shortest absence that counts as a hole. Raise it for series sampled slower
   *  than 1 Hz — per-device history is per-minute, so 30s would mark every
   *  normal step as "no data". */
  minGapMs?: number;
  /** Hard ceiling for the y-axis. Set it for series with a real upper bound —
   *  a percentage tops out at 100, and the usual headroom above the highest
   *  sample would otherwise label the axis 120%. */
  maxValue?: number;
  /** Multiplier of clearance above the tallest sample before the axis rounds
   *  up. The default hugs the data; raise it for jittery series (per-device
   *  throughput) where a full frame reads as alarming rather than busy. */
  headroom?: number;
  /** Freezes the window's newest edge on a fixed instant instead of the live
   *  clock. A series whose figure is quantized to a boundary (power, to a 5s
   *  bucket) passes that boundary here so the whole plot — points, axis labels,
   *  right edge — steps with the figure rather than sliding every second. Left
   *  unset, the window ends on the ticking clock as before. */
  windowEndMs?: number;
}

const PLOT_MARGIN = { top: 8, right: 12, bottom: 22, left: 46 };

/**
 * Shortest stretch without samples that counts as a hole rather than a hiccup.
 * The default suits the dish series, which arrive at 1 Hz: anything approaching
 * a minute is real absence — the historian's machine asleep, a restart, the dish
 * unplugged — while a dropped second or two is not worth fracturing the line
 * over. Series recorded at a coarser cadence must raise this (see the
 * `minGapMs` prop), or their normal spacing reads as absence.
 */
const MIN_GAP_MS = 30_000;

export function TelemetryChart({
  samples,
  series,
  windowMinutes,
  formatValue,
  formatTick = formatValue,
  height = 190,
  outageEvents = [],
  areaWash = true,
  minGapMs = MIN_GAP_MS,
  maxValue,
  headroom = 1.08,
  windowEndMs: windowEndOverrideMs,
}: TelemetryChartProps) {
  const timeLocale = useTimeLocale();
  const [containerRef, containerWidth] = useElementWidth<HTMLDivElement>(600);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const washGradientId = useId();

  const plotWidth = Math.max(containerWidth - PLOT_MARGIN.left - PLOT_MARGIN.right, 50);
  const plotHeight = height - PLOT_MARGIN.top - PLOT_MARGIN.bottom;
  // The window ends now, not at the newest sample held. "15M" is a claim about
  // the clock: the last fifteen minutes, whether or not anything was recorded in
  // them. A dish that has been silent for ten of those minutes draws two minutes
  // of line and ten of empty right edge, which is the true picture. Anchoring to
  // the newest sample instead would keep the chart looking full by quietly
  // showing an older fifteen minutes under a live label.
  // The clock still ticks the chart on every render (an outage must keep growing
  // its unmeasured right edge even while nothing arrives); an override only pins
  // where the window ends. Called unconditionally — a hook cannot be skipped.
  const tickingNowMs = useNow();
  const windowEndMs = windowEndOverrideMs ?? tickingNowMs;
  const windowStartMs = windowEndMs - windowMinutes * 60_000;

  const { buckets, bucketSpanMs, gapRegions } = useMemo(
    () => telemetryBuckets(samples, series, windowStartMs, windowEndMs, plotWidth, minGapMs),
    [samples, series, windowStartMs, windowEndMs, plotWidth, minGapMs],
  );

  const { yMax, yTickValues } = useMemo(
    () => yAxisScale(buckets, maxValue, headroom),
    [buckets, maxValue, headroom],
  );

  const xForTime = useCallback(
    (timestampMs: number) =>
      PLOT_MARGIN.left +
      ((timestampMs - windowStartMs) / (windowEndMs - windowStartMs)) * plotWidth,
    [windowStartMs, windowEndMs, plotWidth],
  );
  const yForValue = useCallback(
    (value: number) => PLOT_MARGIN.top + plotHeight - (value / yMax) * plotHeight,
    [plotHeight, yMax],
  );

  const baselineY = PLOT_MARGIN.top + plotHeight;
  const leftEdgeX = PLOT_MARGIN.left;

  // Each series' runs are worked out once and shared by its line and (for the
  // first series) the shaded area beneath it.
  const seriesRuns = useMemo(
    () => series.map((_, index) => toRuns(buckets, index, xForTime, yForValue)),
    [buckets, series, xForTime, yForValue],
  );
  const seriesPaths = useMemo(() => seriesRuns.map(linePath), [seriesRuns]);
  const washPath = useMemo(
    () => (areaWash && seriesRuns.length > 0 ? areaPath(seriesRuns[0], baselineY) : ""),
    [areaWash, seriesRuns, baselineY],
  );

  const xTickTimes = [0.25, 0.5, 0.75].map(
    (fraction) => windowStartMs + (windowEndMs - windowStartMs) * fraction,
  );

  // Only real outages shade the chart, and the event's kind is what says so —
  // not its severity (the dish files "outage booting" as advisory) and not its
  // duration (the router's keepalive-ping drops run for half a minute or more).
  // Banding those was telling the reader service was down across a stretch where
  // the throughput line directly above showed traffic flowing the whole time.
  // Duration still has to be positive: the band renderer floors every band at
  // 2px, so a zero-length outage would paint a red hairline over nothing.
  const visibleOutages = outageEvents.filter(
    (outage) =>
      outageEventKind(outage.cause) === "outage" &&
      outage.durationMs > 0 &&
      outage.startMs + outage.durationMs > windowStartMs &&
      outage.startMs < windowEndMs,
  );

  // How far the crosshair may reach for a reading. Inside a hole the nearest
  // one can be hours away, and reporting it under the cursor would state a
  // measurement for a moment nothing was measured.
  const maxSnapPx = Math.max((bucketSpanMs / (windowEndMs - windowStartMs)) * plotWidth * 1.5, 8);

  const handlePointerMove = (moveEvent: React.PointerEvent<SVGSVGElement>) => {
    if (buckets.length === 0) return;
    const svgRect = moveEvent.currentTarget.getBoundingClientRect();
    const pointerX = moveEvent.clientX - svgRect.left;
    let nearestIndex = 0;
    let nearestDistance = Infinity;
    buckets.forEach((bucket, bucketIndex) => {
      const distance = Math.abs(xForTime(bucket.timestampMs) - pointerX);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = bucketIndex;
      }
    });
    setHoverIndex(nearestDistance > maxSnapPx ? null : nearestIndex);
  };

  const plotFrame: PlotFrame = {
    left: PLOT_MARGIN.left,
    top: PLOT_MARGIN.top,
    width: plotWidth,
    height: plotHeight,
  };
  const hoveredBucket = hoverIndex !== null ? buckets[hoverIndex] : null;
  const tooltipOnLeft =
    hoveredBucket !== null && xForTime(hoveredBucket.timestampMs) > containerWidth * 0.62;

  return (
    <div className='relative' ref={containerRef}>
      <svg
        width={containerWidth}
        height={height}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIndex(null)}
      >
        {/* Starlink-style wash: series color fading to transparent below the line */}
        <defs>
          <WashGradient id={washGradientId} colorVar={series[0].colorVar} />
        </defs>
        <PlotGrid
          frame={plotFrame}
          ticks={yTickValues.map((tickValue) => ({
            label: formatTick(tickValue),
            y: yForValue(tickValue),
          }))}
        />
        <PlotBaseline frame={plotFrame} />
        <PlotTimeAxis
          y={height - 6}
          ticks={xTickTimes.map((tickTime) => ({
            label: formatClockTime(tickTime, timeLocale).slice(0, 5),
            x: xForTime(tickTime),
          }))}
        />
        <OutageBands
          frame={plotFrame}
          bands={visibleOutages.map((outage, outageIndex) => {
            const bandStartX = Math.max(xForTime(outage.startMs), leftEdgeX);
            const bandEndX = Math.min(
              xForTime(outage.startMs + outage.durationMs),
              leftEdgeX + plotWidth,
            );
            return { key: outageIndex, x: bandStartX, width: Math.max(bandEndX - bandStartX, 2) };
          })}
        />
        <NoDataBands
          frame={plotFrame}
          bands={gapRegions.flatMap((region) => {
            const bandStartX = Math.max(xForTime(region.startMs), leftEdgeX);
            const bandEndX = Math.min(xForTime(region.endMs), leftEdgeX + plotWidth);
            const bandWidth = bandEndX - bandStartX;
            return bandWidth <= 0 ? [] : [{ key: region.startMs, x: bandStartX, width: bandWidth }];
          })}
        />
        {washPath && <SeriesArea d={washPath} gradientId={washGradientId} />}
        {seriesPaths.map((linePath, seriesIndex) => (
          <SeriesLine
            key={series[seriesIndex].id}
            d={linePath}
            colorVar={series[seriesIndex].colorVar}
          />
        ))}
        {hoveredBucket && (
          <Crosshair
            frame={plotFrame}
            x={xForTime(hoveredBucket.timestampMs)}
            points={hoveredBucket.values.flatMap((value, seriesIndex) =>
              value === null
                ? []
                : [
                    {
                      key: series[seriesIndex].id,
                      y: yForValue(value),
                      colorVar: series[seriesIndex].colorVar,
                    },
                  ],
            )}
          />
        )}
      </svg>

      {hoveredBucket && (
        <div
          className='pointer-events-none absolute z-10 min-w-[138px] rounded-md border border-hairline bg-popover px-2.5 py-2 font-mono text-[11px] [box-shadow:var(--shadow-pop)]'
          style={{
            left: tooltipOnLeft ? undefined : xForTime(hoveredBucket.timestampMs) + 12,
            right: tooltipOnLeft
              ? containerWidth - xForTime(hoveredBucket.timestampMs) + 12
              : undefined,
            top: PLOT_MARGIN.top + 4,
          }}
        >
          <div className='mb-[5px] text-[10px] tracking-[0.05em] text-muted-foreground'>
            {formatClockTime(hoveredBucket.timestampMs, timeLocale)}
          </div>
          {series.map((chartSeries, seriesIndex) => (
            <div
              className='flex items-center justify-between gap-[7px] leading-[1.7]'
              key={chartSeries.id}
            >
              <span className='inline-flex items-center gap-1.5 text-ink-secondary'>
                <span
                  className='size-[9px] flex-none rounded-full'
                  style={{ background: `var(${chartSeries.colorVar})` }}
                />
                {chartSeries.label}
              </span>
              <span className='font-mono tabular-nums'>
                {hoveredBucket.values[seriesIndex] === null
                  ? "—"
                  : formatValue(hoveredBucket.values[seriesIndex]!)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
