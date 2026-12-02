// A time-of-day control: a pill showing the time that opens a dial of hour and
// minute steppers (with AM/PM unless the locale uses a 24-hour clock). Digits
// can also be clicked and typed.

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { formatLocalMinutes, MINUTES_PER_DAY } from "./sleepSchedule";
import { triggerClass } from "./settingsChrome";
import { use24HourClock, useTimeLocale } from "../../hooks/useTimeLocale";

const wrap = (minutes: number): number =>
  ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;

const stepBtnClass =
  "grid h-3 w-6 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer active:scale-90";
const digitClass = "text-[16px] font-semibold leading-none text-foreground tabular-nums";
const pillButtonBase =
  "cursor-pointer rounded-full px-3.5 py-1 text-[10px] font-semibold transition-opacity duration-[120ms] enabled:hover:opacity-85 disabled:cursor-default disabled:opacity-45";

const HOUR_TENS = [0, 1];
const HOUR_TENS_24 = [0, 1, 2];
const HOUR_ONES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
const MINUTE_TENS = [0, 1, 2, 3, 4, 5];
const MINUTE_ONES = [0, 5, 1, 2, 3, 4, 6, 7, 8, 9];

function DigitColumn({ value, sequence }: { value: number; sequence: number[] }) {
  const index = sequence.indexOf(value);
  return (
    <span className={cn("relative inline-block h-[1em] w-[1ch] overflow-hidden", digitClass)}>
      <span
        className='absolute inset-x-0 flex flex-col transition-transform duration-300 ease-in-out'
        style={{ transform: `translateY(${-index}em)` }}
      >
        {sequence.map((n, i) => (
          <span key={i} className='flex h-[1em] shrink-0 items-center justify-center'>
            {n}
          </span>
        ))}
      </span>
    </span>
  );
}

function TwoDigit({
  value,
  tensSequence,
  onesSequence,
}: {
  value: number;
  tensSequence: number[];
  onesSequence: number[];
}) {
  return (
    <span className='inline-flex'>
      <DigitColumn value={Math.floor(value / 10)} sequence={tensSequence} />
      <DigitColumn value={value % 10} sequence={onesSequence} />
    </span>
  );
}

/** A compact trigger, matching the other settings dropdowns, that opens a
 *  popover to dial in a time. Adjustments inside the popover are local until
 *  Set is pressed — Cancel or dismissing the popover discards them. */
export function TimePicker({
  minutes,
  onChange,
  disabled,
}: {
  minutes: number;
  onChange: (minutes: number) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const timeLocale = useTimeLocale();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(minutes);

  const openWith = (next: boolean) => {
    if (next) setDraft(minutes);
    setOpen(next);
  };

  return (
    <Popover open={open} onOpenChange={openWith}>
      <PopoverTrigger asChild>
        <button type='button' className={triggerClass} disabled={disabled}>
          {formatLocalMinutes(minutes, timeLocale)}
          <ChevronDownIcon />
        </button>
      </PopoverTrigger>
      <PopoverContent className='w-auto rounded-lg border-hairline px-3.5 py-2' align='start'>
        <TimeDial minutes={draft} onChange={setDraft} />
        <div className='my-1.5 h-px w-full bg-hairline' />
        <div className='flex justify-end gap-1.5'>
          <button
            type='button'
            className={cn(
              pillButtonBase,
              "bg-[color-mix(in_srgb,var(--ink)_8%,var(--surface))] text-foreground",
            )}
            onClick={() => openWith(false)}
          >
            {t("common.cancel")}
          </button>
          <button
            type='button'
            className={cn(pillButtonBase, "bg-primary text-primary-foreground")}
            onClick={() => {
              if (draft !== minutes) onChange(draft);
              setOpen(false);
            }}
          >
            {t("time.setTime")}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TimeDial({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const twentyFourHour = use24HourClock();
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const hour12 = hour24 % 12 || 12;
  const shownHour = twentyFourHour ? hour24 : hour12;
  const isPM = hour24 >= 12;

  const stepHour = (delta: number) => onChange(wrap(minutes + delta * 60));
  const stepMinute = (delta: number) => onChange(wrap(minutes + delta * 5));
  const setPeriod = (wantPM: boolean) => {
    if (wantPM !== isPM) onChange(wrap(minutes + 12 * 60));
  };

  const hour12to24 = (hour: number) =>
    isPM ? (hour === 12 ? 12 : hour + 12) : hour === 12 ? 0 : hour;

  return (
    <div className='flex items-center justify-center gap-1.5'>
      <DigitField
        unit='hour'
        onUp={() => stepHour(1)}
        onDown={() => stepHour(-1)}
        editText={String(shownHour)}
        min={twentyFourHour ? 0 : 1}
        max={twentyFourHour ? 23 : 12}
        onCommit={(typed) => onChange((twentyFourHour ? typed : hour12to24(typed)) * 60 + minute)}
      >
        <TwoDigit
          value={shownHour}
          tensSequence={twentyFourHour ? HOUR_TENS_24 : HOUR_TENS}
          onesSequence={HOUR_ONES}
        />
      </DigitField>

      <span className='text-[16px] font-semibold leading-none text-muted-foreground'>:</span>

      <DigitField
        unit='minute'
        onUp={() => stepMinute(1)}
        onDown={() => stepMinute(-1)}
        editText={String(minute).padStart(2, "0")}
        min={0}
        max={59}
        onCommit={(typed) => onChange(hour24 * 60 + typed)}
      >
        <TwoDigit value={minute} tensSequence={MINUTE_TENS} onesSequence={MINUTE_ONES} />
      </DigitField>

      {!twentyFourHour && (
        <div className='ml-1 flex flex-col items-center gap-0.5'>
          {(
            [
              ["AM", false],
              ["PM", true],
            ] as const
          ).map(([label, wantPM]) => {
            const active = wantPM === isPM;
            return (
              <button
                key={label}
                type='button'
                onClick={() => setPeriod(wantPM)}
                className={cn(
                  "cursor-pointer rounded-[3px] px-1.5 py-0.5 text-[9px] font-semibold uppercase transition-colors",
                  active
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A vertical hour/minute control: up chevron, the (animated or editable) digits, down chevron. */
function TimeStepper({
  unit,
  onUp,
  onDown,
  editing,
  children,
}: {
  unit: "hour" | "minute";
  onUp: () => void;
  onDown: () => void;
  editing: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const label = unit === "hour" ? t("time.hourUnit") : t("time.minuteUnit");
  return (
    <div className='flex flex-col items-center gap-0.5'>
      <button
        type='button'
        onClick={onUp}
        aria-label={t("time.increase", { unit: label })}
        tabIndex={editing ? -1 : 0}
        className={stepBtnClass}
      >
        <ChevronUpIcon className='size-3' />
      </button>
      {children}
      <button
        type='button'
        onClick={onDown}
        aria-label={t("time.decrease", { unit: label })}
        tabIndex={editing ? -1 : 0}
        className={stepBtnClass}
      >
        <ChevronDownIcon className='size-3' />
      </button>
    </div>
  );
}

const digitInputClass = cn(
  digitClass,
  "w-8 rounded-sm bg-transparent text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
);

/** One stepper column whose digits can also be clicked and typed into. A typed
 *  value outside [min, max] is ignored. */
function DigitField({
  unit,
  onUp,
  onDown,
  editText,
  min,
  max,
  onCommit,
  children,
}: {
  unit: "hour" | "minute";
  onUp: () => void;
  onDown: () => void;
  /** What the input starts with when editing begins. */
  editText: string;
  min: number;
  max: number;
  onCommit: (typed: number) => void;
  /** The digits shown when not editing. */
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const startEditing = () => {
    setText(editText);
    setEditing(true);
    requestAnimationFrame(() => inputRef.current?.select());
  };
  const commit = () => {
    const typed = parseInt(text, 10);
    if (!Number.isNaN(typed) && typed >= min && typed <= max) onCommit(typed);
    setEditing(false);
  };

  return (
    <TimeStepper unit={unit} onUp={onUp} onDown={onDown} editing={editing}>
      {editing ? (
        <input
          ref={inputRef}
          type='number'
          min={min}
          max={max}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") setEditing(false);
          }}
          onFocus={(event) => event.target.select()}
          className={digitInputClass}
        />
      ) : (
        <button
          type='button'
          onClick={startEditing}
          title={t("time.clickToType")}
          className='grid w-8 cursor-text place-items-center rounded-sm transition-colors hover:bg-accent'
        >
          {children}
        </button>
      )}
    </TimeStepper>
  );
}
