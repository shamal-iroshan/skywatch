// The satellite feed's state while it isn't live: a thin solid strip across the
// top of the stage, part of the chrome rather than a card over the sky.

import { useTranslation } from "react-i18next";
import type { SatelliteFeed } from "../../hooks/useSatellites";
import { Loading } from "../ui/loading";

const strip =
  "absolute inset-x-0 top-0 z-[5] flex items-center border-b border-hairline bg-surface px-4 py-2 text-[12px]";

export function SkyFeedNotice({ satellites }: { satellites: SatelliteFeed }) {
  const { t } = useTranslation();
  // The first open takes 10–20 s to download and propagate the ephemerides.
  if (satellites.feedState === "loading") {
    return (
      <div className={strip}>
        <Loading size={13} message={t("satellite.loadingFeed")} className='py-0 text-[12px]' />
      </div>
    );
  }
  // Names the side that failed (usually the public data source being slow).
  // The feed retries by itself, so no reload is suggested.
  if (satellites.feedState === "error") {
    return (
      <div role='status' className={`${strip} text-status-critical`}>
        {satellites.errorReason === "offline"
          ? t("satellite.feedOffline")
          : t("satellite.feedUnresponsive")}
      </div>
    );
  }
  return null;
}
