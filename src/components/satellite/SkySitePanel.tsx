// The sky view's left-hand card: the observer's location (with a form to set
// or change it), obstruction stats, and the satellite feed's status.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion } from "motion/react";
import type { DishObstructionStatsJson } from "@core/dishClient";
import type { SatelliteFeed } from "../../hooks/useSatellites";
import type { ObserverLocation } from "../../lib/satellites";
import { ObstructionStats } from "../obstruction/ObstructionKey";
import { Callout } from "../ui/callout";
import { Loading } from "../ui/loading";
import { LocationSetup } from "./LocationSetup";

const siteAction =
  "cursor-pointer border-0 bg-transparent p-0 font-sans text-[11.5px] font-semibold " +
  "text-muted-foreground underline underline-offset-2 hover:text-foreground";

export function SkySitePanel({
  className,
  observerLocation,
  obstructionStats,
  satellites,
  onLocationSaved,
  onClearLocation,
}: {
  className: string;
  observerLocation: ObserverLocation | null;
  obstructionStats?: DishObstructionStatsJson;
  satellites: SatelliteFeed;
  onLocationSaved: (location: ObserverLocation) => void;
  onClearLocation: () => void;
}) {
  const { t } = useTranslation();
  // The form starts open without a location and folded with one (which can
  // arrive later, from the dish's GPS). A user's open/close choice only holds
  // for the has-location state it was made in.
  const hasLocation = observerLocation !== null;
  const [choice, setChoice] = useState<{ hasLocation: boolean; open: boolean } | null>(null);
  const formOpen =
    choice !== null && choice.hasLocation === hasLocation ? choice.open : !hasLocation;
  const setFormOpen = (open: boolean) => setChoice({ hasLocation, open });

  const site = observerLocation
    ? `${observerLocation.latitudeDeg.toFixed(4)}, ${observerLocation.longitudeDeg.toFixed(4)}`
    : null;

  return (
    <div className={className}>
      <div className='flex items-baseline justify-between gap-2 text-[12px] font-medium text-muted-foreground'>
        <span>{site ? t("satellite.site", { site }) : t("satellite.noLocation")}</span>
        <span className='flex shrink-0 items-baseline gap-2.5'>
          <button type='button' className={siteAction} onClick={() => setFormOpen(!formOpen)}>
            {site ? t("satellite.change") : t("satellite.set")}
          </button>
          {site && (
            <button
              type='button'
              className={siteAction}
              onClick={() => {
                onClearLocation();
                setFormOpen(false);
              }}
            >
              {t("satellite.clear")}
            </button>
          )}
        </span>
      </div>
      <AnimatePresence initial={false}>
        {formOpen && (
          <motion.div
            key='location-setup'
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.4, 0, 0.2, 1] }}
            // Cancels the column gap so the height animation isn't undercut; the
            // real spacing is LocationSetup's own margin, inside the clip.
            className='-mt-3.5 overflow-hidden'
          >
            <LocationSetup
              onLocationSaved={(location) => {
                onLocationSaved(location);
                setFormOpen(false);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <ObstructionStats obstructionStats={obstructionStats} satellites={satellites} />

      {/* The first open takes 10–20 s to download and propagate the ephemerides. */}
      {satellites.feedState === "loading" && <Loading message={t("satellite.loadingFeed")} />}
      {/* Names the side that failed (usually the public data source being slow).
          The feed retries by itself, so no reload is suggested. */}
      {satellites.feedState === "error" && (
        <Callout tone='error'>
          {satellites.errorReason === "offline"
            ? t("satellite.feedOffline")
            : t("satellite.feedUnresponsive")}
        </Callout>
      )}
    </div>
  );
}
