// The sky view's bottom dock: every figure in one divided strip, then the
// time-lapse, the colour key and the controls hint on a row beneath it.

import type { DishObstructionStatsJson } from "@core/dishClient";
import type { SatelliteFeed } from "../../hooks/useSatellites";
import { ObstructionKey, ObstructionStats } from "../obstruction/ObstructionKey";

export function SkyDock({
  obstructionStats,
  satellites,
  obstructedTip,
  timeLapse,
  showKey,
  hint,
}: {
  obstructionStats?: DishObstructionStatsJson;
  satellites: SatelliteFeed;
  obstructedTip?: string;
  /** The scrubber, when there is history to scrub through. */
  timeLapse: React.ReactNode;
  /** The key names the dome's colours, so it goes when the dome does. */
  showKey: boolean;
  hint: string;
}) {
  return (
    <footer className='shrink-0 border-t border-hairline bg-surface'>
      <ObstructionStats
        variant='strip'
        obstructionStats={obstructionStats}
        satellites={satellites}
        obstructedTip={obstructedTip}
      />
      <div className='flex min-h-[42px] items-center gap-6 border-t border-hairline px-4 py-1.5'>
        {timeLapse && <div className='min-w-[280px] flex-1 [&>div]:p-0'>{timeLapse}</div>}
        {showKey && (
          // Hidden on narrow windows, where the scrubber needs the room more.
          <div className='shrink-0 max-[1100px]:hidden [&>div]:flex-nowrap [&>div]:pt-0 [&_span]:text-[11.5px]'>
            <ObstructionKey withServing />
          </div>
        )}
        <p className='m-0 ml-auto shrink-0 text-[11px] whitespace-nowrap text-ink-muted'>{hint}</p>
      </div>
    </footer>
  );
}
