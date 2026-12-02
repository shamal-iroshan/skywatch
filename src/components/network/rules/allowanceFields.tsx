// The rule-kind toggle, the allowance and the countdown fields, shared by every
// form that sets a limit. (The device picker is AppliesToField.tsx.)

import { useTranslation } from "react-i18next";
import {
  CalendarClockIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  GaugeIcon,
  InfoIcon,
  TimerIcon,
} from "lucide-react";
import { MAX_COUNTDOWN_MS, type MeterCycle } from "@core/dataMeter";
import type { TranslationKey } from "@core/i18n/resources";
import { Input } from "../../ui/input";
import { Slider } from "../../ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import {
  ceilingFor,
  ceilingLabel,
  stepCeiling,
  stepDay,
  stepFor,
  type AllowanceDraft,
} from "./allowanceDraft";
import type { RuleMode } from "./ruleModeDraft";
import { cycleOptions, formatDuration, MINUTE_MS, weekdayNames } from "./ruleWording";

const stepButtonClass =
  "grid h-3 w-6 cursor-pointer place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:scale-90";

const RULE_MODES: {
  mode: RuleMode;
  label: TranslationKey;
  icon: typeof TimerIcon;
  detail: TranslationKey;
}[] = [
  { mode: "limit", label: "rules.modeLimit", icon: GaugeIcon, detail: "rules.modeLimitDetail" },
  {
    mode: "schedule",
    label: "rules.modeSchedule",
    icon: CalendarClockIcon,
    detail: "rules.modeScheduleDetail",
  },
  { mode: "timer", label: "rules.modeTimer", icon: TimerIcon, detail: "rules.modeTimerDetail" },
];

/** Sits beside a rule form's title, explaining what each of the three kinds does. */
export function RuleModesInfo() {
  const { t } = useTranslation();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type='button'
          aria-label={t("rules.whatEachKind")}
          className='grid size-5 shrink-0 translate-y-px cursor-help place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
        >
          <InfoIcon className='size-3.5' />
        </button>
      </TooltipTrigger>
      <TooltipContent side='bottom' align='start' className='max-w-64 space-y-1.5 text-left'>
        {RULE_MODES.map((option) => (
          <p key={option.mode}>
            <span className='font-semibold'>{t(option.label)}:</span> {t(option.detail)}
          </p>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

export function RuleModeToggle({
  mode,
  onChange,
}: {
  mode: RuleMode;
  onChange: (next: RuleMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className='flex items-center gap-1 rounded-full border border-border/70 p-0.5'>
      {RULE_MODES.map((option) => {
        const Icon = option.icon;
        const on = mode === option.mode;
        return (
          <button
            key={option.mode}
            type='button'
            onClick={() => onChange(option.mode)}
            aria-pressed={on}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors ${
              on
                ? "bg-[color-mix(in_srgb,var(--ink)_88%,var(--baseline))] text-[var(--baseline)]"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            <Icon className='size-3.5' />
            {t(option.label)}
          </button>
        );
      })}
    </div>
  );
}

const QUICK_DURATIONS_MIN = [30, 60, 120, 360, 720, 1440];

function CountdownFields({ draft }: { draft: AllowanceDraft }) {
  const { t } = useTranslation();
  const { hoursText, setHoursText, minutesText, setMinutesText, countdownMs } = draft;
  const setTotal = (totalMinutes: number) => {
    const clamped = Math.min(24 * 60, Math.max(1, totalMinutes));
    setHoursText(String(Math.floor(clamped / 60)));
    setMinutesText(String(clamped % 60));
  };
  return (
    <div className='space-y-3'>
      <div className='grid grid-cols-2 gap-3'>
        <label className='space-y-1.5'>
          <span className='text-[12px] font-medium text-foreground'>{t("rules.hours")}</span>
          <Input
            value={hoursText}
            inputMode='numeric'
            onChange={(event) => setHoursText(event.target.value.replace(/[^0-9]/g, ""))}
            onBlur={() => setHoursText(String(Math.min(24, Number(hoursText) || 0)))}
            className='tabular-nums'
          />
        </label>
        <label className='space-y-1.5'>
          <span className='text-[12px] font-medium text-foreground'>{t("rules.minutes")}</span>
          <Input
            value={minutesText}
            inputMode='numeric'
            onChange={(event) => setMinutesText(event.target.value.replace(/[^0-9]/g, ""))}
            onBlur={() => setMinutesText(String(Math.min(59, Number(minutesText) || 0)))}
            className='tabular-nums'
          />
        </label>
      </div>
      <div className='flex flex-wrap gap-1.5'>
        {QUICK_DURATIONS_MIN.map((minutes) => (
          <button
            key={minutes}
            type='button'
            onClick={() => setTotal(minutes)}
            className='cursor-pointer rounded-full border border-border/70 px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
          >
            {formatDuration(minutes * MINUTE_MS)}
          </button>
        ))}
      </div>
      {countdownMs !== undefined && countdownMs >= MAX_COUNTDOWN_MS && (
        <p className='text-[11.5px] text-muted-foreground'>{t("rules.timerMax")}</p>
      )}
    </div>
  );
}

export function AllowanceFields({ draft }: { draft: AllowanceDraft }) {
  const { t, i18n } = useTranslation();
  const { allocationText, setAllocationText, ceiling, setCeiling, kind, billingDay } = draft;
  if (draft.timer) return <CountdownFields draft={draft} />;
  return (
    <>
      <div className='grid grid-cols-2 gap-3'>
        <label className='space-y-1.5'>
          <span className='text-[12px] font-medium text-foreground'>{t("rules.allowance")}</span>
          <div className='relative'>
            <Input
              value={allocationText}
              inputMode='decimal'
              onChange={(event) => {
                setAllocationText(event.target.value);
                const typed = Number(event.target.value);
                if (Number.isFinite(typed) && typed > ceiling) setCeiling(ceilingFor(typed));
              }}
              className='pr-12 tabular-nums'
            />
            <span className='absolute inset-y-0 right-3 flex items-center text-[12px] text-muted-foreground'>
              GB
            </span>
          </div>
        </label>
        <div className='space-y-1.5'>
          <span className='text-[12px] font-medium text-foreground'>{t("rules.resets")}</span>
          <Select value={kind} onValueChange={(next) => draft.setKind(next as MeterCycle["kind"])}>
            <SelectTrigger className='w-full text-[13px]' aria-label={t("rules.resets")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {cycleOptions(t).map((option) => (
                <SelectItem
                  key={option.value}
                  value={option.value}
                  disabled={option.value === "billing" && billingDay === null}
                >
                  {option.value === "billing"
                    ? billingDay === null
                      ? t("rules.billingNeedsAccount")
                      : t("rules.billingDay", { day: billingDay })
                    : option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className='flex items-center gap-3'>
        <Slider
          value={[Math.min(Number(allocationText) || 0, ceiling)]}
          max={ceiling}
          step={stepFor(ceiling)}
          onValueChange={([next]) => setAllocationText(String(next))}
          aria-label={t("rules.allowanceGb")}
        />
        <div className='flex shrink-0 flex-col items-center gap-0.5'>
          <button
            type='button'
            onClick={() => setCeiling(stepCeiling(ceiling, Number(allocationText) || 0, 1))}
            aria-label={t("rules.extendSlider")}
            className={stepButtonClass}
          >
            <ChevronUpIcon className='size-3' />
          </button>
          <button
            type='button'
            onClick={() => setCeiling(stepCeiling(ceiling, Number(allocationText) || 0, 1))}
            title={t("rules.sliderReach")}
            className='cursor-pointer rounded-sm px-1 text-[11.5px] leading-none tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
          >
            {ceilingLabel(ceiling)}
          </button>
          <button
            type='button'
            onClick={() => setCeiling(stepCeiling(ceiling, Number(allocationText) || 0, -1))}
            aria-label={t("rules.shortenSlider")}
            className={stepButtonClass}
          >
            <ChevronDownIcon className='size-3' />
          </button>
        </div>
      </div>

      {kind === "weekly" && (
        <div className='space-y-1.5'>
          <span className='text-[12px] font-medium text-foreground'>{t("rules.resetsOn")}</span>
          <Select
            value={String(draft.weekday)}
            onValueChange={(next) => draft.setWeekday(Number(next))}
          >
            <SelectTrigger className='w-full text-[13px]' aria-label={t("rules.resetsOn")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {weekdayNames(i18n.language, "long").map((label, index) => (
                <SelectItem key={index} value={String(index)}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {kind === "monthly" && (
        <label className='block space-y-1.5'>
          <span className='text-[12px] font-medium text-foreground'>{t("rules.resetsOnDay")}</span>
          <div className='relative'>
            <Input
              value={draft.dayText}
              inputMode='numeric'
              onChange={(event) => draft.setDayText(event.target.value.replace(/[^0-9]/g, ""))}
              onBlur={() => draft.setDayText(String(draft.day))}
              className='pr-9 tabular-nums'
            />
            <div className='absolute inset-y-0 right-2 flex flex-col justify-center gap-0.5'>
              <button
                type='button'
                onClick={() => draft.setDayText(String(stepDay(draft.day, 1)))}
                aria-label={t("rules.laterInMonth")}
                className={stepButtonClass}
              >
                <ChevronUpIcon className='size-3' />
              </button>
              <button
                type='button'
                onClick={() => draft.setDayText(String(stepDay(draft.day, -1)))}
                aria-label={t("rules.earlierInMonth")}
                className={stepButtonClass}
              >
                <ChevronDownIcon className='size-3' />
              </button>
            </div>
          </div>
        </label>
      )}
    </>
  );
}
