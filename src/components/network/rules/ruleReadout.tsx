// How a rule reads back, shared so one figure never draws two ways across the
// Rules list, a rule's status and a device's card.

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MeterCycle } from "@core/dataMeter";
import type { Schedule } from "@core/schedule";
import { cn } from "@/lib/utils";
import { formatBytes } from "../../../lib/format";
import { scheduleDormant } from "./ruleMeasure";
import { cycleLabel, scheduleNowLabel, scheduleTurnLabel, timeLeft } from "./ruleWording";

export function Bar({ spent, tone }: { spent: number; tone: string }) {
  return (
    <div className='h-1.5 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--ink)_12%,transparent)]'>
      <div
        className={cn("h-full rounded-full", tone)}
        style={{ width: `${Math.min(100, Math.max(0, spent) * 100)}%` }}
      />
    </div>
  );
}

export function Stat({
  label,
  value,
  tone,
  align = "left",
}: {
  label: string;
  value: string;
  tone?: string;
  align?: "left" | "center" | "right";
}) {
  return (
    <div className={align === "center" ? "text-center" : align === "right" ? "text-right" : ""}>
      <div className='text-[12px] text-muted-foreground'>{label}</div>
      <div className={cn("text-[15px] font-semibold tabular-nums", tone ?? "text-foreground")}>
        {value}
      </div>
    </div>
  );
}

export function RuleStats({ children }: { children: ReactNode }) {
  return <div className='grid grid-cols-3 gap-3 border-t border-border/60 pt-4'>{children}</div>;
}

export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='space-y-2 border-t border-border/60 pt-4'>
      <div className='text-[11px] tracking-wide text-muted-foreground uppercase'>{label}</div>
      {children}
    </div>
  );
}

/** A schedule's next change and what it means now: two Stats side by side. */
export function ScheduleNowStats({
  rule,
  nowMs,
  alignRight = false,
}: {
  rule: { windowBlocked?: boolean; windowEndMs?: number; schedule?: Schedule };
  nowMs: number;
  /** Right-align the second figure (a two-column layout). */
  alignRight?: boolean;
}) {
  const { t } = useTranslation();
  const dormant = scheduleDormant(rule, nowMs);
  return (
    <>
      <Stat
        label={scheduleTurnLabel(rule, dormant, t)}
        value={rule.windowEndMs ? (timeLeft(rule.windowEndMs, nowMs, t) ?? "—") : "—"}
      />
      <Stat
        label={t("rules.rightNow")}
        value={scheduleNowLabel(rule, dormant, t)}
        align={alignRight ? "right" : "left"}
      />
    </>
  );
}

/** A schedule rule's optional data allowance: used so far, of how much, and a bar. */
export function ScheduleAllowanceSection({
  usedBytes,
  ofLabel,
  cycle,
  bar,
}: {
  usedBytes: number;
  /** "of 20 GB" / "of 20 GB each" / "of 20 GB shared". */
  ofLabel: string;
  cycle: MeterCycle;
  /** The bar to draw, or null where one figure would be misleading. */
  bar: { spent: number; tone: string } | null;
}) {
  const { t } = useTranslation();
  return (
    <Section label={t("rules.dataAllowance")}>
      <div className='flex items-baseline justify-between gap-3'>
        <span className='text-[15px] font-semibold tabular-nums text-foreground'>
          {formatBytes(usedBytes)}
        </span>
        <span className='text-[13px] text-muted-foreground'>
          {ofLabel} · {cycleLabel(cycle, t)}
        </span>
      </div>
      {bar && <Bar spent={bar.spent} tone={bar.tone} />}
    </Section>
  );
}
