// The top bar's site control: where the dish is, and the form to set or change
// it, in a popover rather than a panel over the sky.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import type { ObserverLocation } from "../../lib/satellites";
import { MapPinIcon } from "../../assets/icons/MapPinIcon";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { LocationSetup } from "./LocationSetup";

export function SkySiteButton({
  observerLocation,
  onLocationSaved,
  onClearLocation,
}: {
  observerLocation: ObserverLocation | null;
  onLocationSaved: (location: ObserverLocation) => void;
  onClearLocation: () => void;
}) {
  const { t } = useTranslation();
  // The form starts open without a location and folded with one (which can
  // arrive later, from the dish's GPS). A user's open/close choice only holds
  // for the has-location state it was made in.
  const hasLocation = observerLocation !== null;
  const [choice, setChoice] = useState<{ hasLocation: boolean; open: boolean } | null>(null);
  const open = choice !== null && choice.hasLocation === hasLocation ? choice.open : !hasLocation;
  const setOpen = (next: boolean) => setChoice({ hasLocation, open: next });

  const site = observerLocation
    ? `${observerLocation.latitudeDeg.toFixed(4)}, ${observerLocation.longitudeDeg.toFixed(4)}`
    : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type='button'
          className={`inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-surface px-2.5 font-sans text-[12px] font-medium transition-colors duration-[120ms] hover:text-foreground ${
            site ? "text-ink-secondary" : "text-(--accent)"
          }`}
        >
          <MapPinIcon size={13} />
          {site ? (
            <span className='font-mono text-[11.5px] tabular-nums'>{site}</span>
          ) : (
            t("satellite.setLocation")
          )}
          <ChevronDown size={12} className='opacity-70' />
        </button>
      </PopoverTrigger>
      {/* Portalled to the body, which carries the app's theme; the sky view is
          always dark, so its popover pins dark too. */}
      <PopoverContent
        data-theme='dark'
        align='start'
        sideOffset={8}
        className='flex w-[360px] flex-col gap-3 p-4 text-foreground'
      >
        <div className='flex items-baseline justify-between gap-3'>
          <div className='flex min-w-0 flex-col gap-0.5'>
            <span className='text-[13px] font-semibold'>{t("satellite.locationTitle")}</span>
            <span className='truncate font-mono text-[11.5px] text-ink-secondary tabular-nums'>
              {site ?? t("satellite.noLocation")}
            </span>
          </div>
          {site && (
            <button
              type='button'
              className='shrink-0 cursor-pointer border-0 bg-transparent p-0 font-sans text-[11.5px] font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground'
              onClick={() => {
                onClearLocation();
                setOpen(false);
              }}
            >
              {t("satellite.clearLocation")}
            </button>
          )}
        </div>
        <div className='border-t border-hairline' />
        <LocationSetup
          onLocationSaved={(location) => {
            onLocationSaved(location);
            setOpen(false);
          }}
        />
        <p className='m-0 border-t border-hairline pt-3 text-[11.5px] leading-relaxed text-ink-muted'>
          {t("satellite.subtitle")}
        </p>
      </PopoverContent>
    </Popover>
  );
}
