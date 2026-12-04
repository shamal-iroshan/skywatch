// One current reading, drawn as an analog dial or a digital number. Used by the
// throughput, latency and power cards when the dashboard is in Live mode. It
// fills the height the chart had, so switching modes doesn't move the layout.

import type { ReactNode } from "react";
import { GaugeDial } from "../../assets/icons/GaugeDial";
import { useEasedValue } from "../../hooks/useEasedValue";
import type { MeterStyle } from "../../lib/dashboardMeters";
import type { GaugeScale } from "../../lib/gaugeScale";

export function LiveMeter({
  meterStyle,
  reading,
  display,
  scale,
  colorVar,
  label,
  caption,
  height,
}: {
  meterStyle: MeterStyle;
  /** In the scale's units (Mbps, ms, W); null when there is no reading yet. */
  reading: number | null;
  /** The same reading, formatted for people. */
  display: { value: string; unit: string };
  scale: GaugeScale;
  /** Series colour token, e.g. "--series-down". */
  colorVar: string;
  /** Names the reading when a card holds more than one (Download / Upload). */
  label?: ReactNode;
  caption?: string;
  height: number;
}) {
  // The needle glides between polls like a real gauge; the number stays exact.
  const eased = useEasedValue(reading ?? 0);
  const fraction = scale.fraction(eased);
  const color = `var(${colorVar})`;
  const pending = reading === null;
  const shown = pending ? "—" : display.value;

  return (
    <div
      data-slot='live-meter'
      data-style={meterStyle}
      className='flex w-full min-w-0 flex-col items-center justify-center gap-1'
      style={{ height }}
    >
      {label && (
        <span className='flex items-center gap-1.5 text-[12px] text-ink-secondary'>
          <span className='size-2 flex-none rounded-full' style={{ background: color }} />
          {label}
        </span>
      )}
      {meterStyle === "analog" ? (
        <GaugeDial
          fraction={fraction}
          ticks={scale.ticks}
          color={color}
          value={shown}
          unit={display.unit}
          muted={pending}
          className='min-h-0 w-full flex-1'
          role='img'
          aria-label={`${shown} ${display.unit}`}
        />
      ) : (
        <div className='flex w-full flex-col items-center gap-3 py-2'>
          <span className='flex items-baseline gap-1.5'>
            <span
              className='text-[52px] leading-none font-semibold tracking-[-0.02em] tabular-nums'
              style={{ color: pending ? "var(--ink-muted)" : "var(--ink)" }}
            >
              {shown}
            </span>
            <span className='text-[16px] font-medium text-ink-muted'>{display.unit}</span>
          </span>
          {/* A level bar on the same scale as the dial, so a digital reading
              still shows at a glance whether it is high or low. */}
          <span className='h-1 w-3/5 max-w-[220px] overflow-hidden rounded-full bg-hairline'>
            <span
              className='block h-full rounded-full'
              style={{ width: `${fraction * 100}%`, background: color }}
            />
          </span>
        </div>
      )}
      {caption && <span className='text-[11.5px] text-ink-muted'>{caption}</span>}
    </div>
  );
}
