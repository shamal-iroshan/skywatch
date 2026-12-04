// The sky view's top bar: title, what the sky is showing (live, offline or a
// past snapshot), where the dish is, and the scene's controls.

import { useTranslation } from "react-i18next";
import type { SkyStatusKind } from "./skyStatus";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

const chip =
  "inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2.5 text-[10.5px] " +
  "font-semibold tracking-wide uppercase tabular-nums";

/** Live (pulsing green), offline (red), or the time of the snapshot on show,
 *  with its full date behind a tooltip. */
export function SkyStatusChip({
  kind,
  time,
  fullTime,
}: {
  kind: SkyStatusKind;
  /** The snapshot's short time; only read for "history". */
  time?: string;
  fullTime?: string;
}) {
  const { t } = useTranslation();
  if (kind === "history") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            data-slot='sky-status'
            data-tone='history'
            className={`${chip} border-hairline text-ink-secondary`}
          >
            {t("satellite.viewingAt", { time })}
          </span>
        </TooltipTrigger>
        <TooltipContent side='bottom'>
          {t("satellite.viewingAsOf", { when: fullTime })}
        </TooltipContent>
      </Tooltip>
    );
  }
  const live = kind === "live";
  return (
    <span
      data-slot='sky-status'
      data-tone={kind}
      className={`${chip} ${
        live
          ? "border-[color-mix(in_srgb,var(--status-good)_35%,transparent)] text-status-good"
          : "border-[color-mix(in_srgb,var(--status-critical)_35%,transparent)] text-status-critical"
      }`}
    >
      <span
        aria-hidden='true'
        className={`size-1.5 rounded-full ${live ? "animate-pulse bg-status-good" : "bg-status-critical"}`}
      />
      {live ? t("obstruction.live") : t("obstruction.offline")}
    </span>
  );
}

export function SkyTopBar({
  status,
  site,
  controls,
  close,
}: {
  status: React.ReactNode;
  site: React.ReactNode;
  controls: React.ReactNode;
  close: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <header className='flex h-12 shrink-0 items-center gap-3 border-b border-hairline bg-surface px-4'>
      <h1 className='m-0 text-[13.5px] font-semibold whitespace-nowrap'>{t("satellite.title")}</h1>
      {status}
      <span aria-hidden='true' className='mx-1 h-5 w-px bg-hairline' />
      {site}
      <div className='ml-auto flex items-center gap-1.5'>{controls}</div>
      <span aria-hidden='true' className='mx-1 h-5 w-px bg-hairline' />
      {close}
    </header>
  );
}
