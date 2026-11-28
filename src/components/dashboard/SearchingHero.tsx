// Empty-first-run state: shown when the app has never heard from the dish.
// A slow pulse over instructions for reaching the terminal directly.

import { DISH_LAN_ADDRESS } from "@core/dishClient";
import { Trans, useTranslation } from "react-i18next";

export function SearchingHero() {
  const { t } = useTranslation();
  return (
    <div className='flex min-h-[60vh] flex-col items-center justify-center gap-3.5 p-6 text-center'>
      <span
        aria-hidden
        className='mb-1 block size-3 rounded-full bg-ink-muted animate-[search-pulse_1.6s_ease-in-out_infinite]'
      />
      <div className='text-[17px] font-semibold'>{t("metrics.searching")}</div>
      <p className='max-w-[420px] text-[13.5px] text-ink-secondary'>
        <Trans
          i18nKey='metrics.searchingHelp'
          values={{ address: DISH_LAN_ADDRESS }}
          components={{
            address: (
              <code className='rounded border border-hairline px-1.5 py-px font-mono text-[12px]' />
            ),
          }}
        />
      </p>
    </div>
  );
}
