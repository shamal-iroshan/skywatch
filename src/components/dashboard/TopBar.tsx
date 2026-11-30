// Sticky status strip: wordmark on the left; a plain verdict on the connection
// with its live figures, dish identity, alerts and the theme toggle on the right.

import { LaptopIcon } from "../../assets/icons/LaptopIcon";
import { useTranslation } from "react-i18next";
import { MoonIcon } from "../../assets/icons/MoonIcon";
import { SunIcon } from "../../assets/icons/SunIcon";
import { nextTheme, type ThemeName } from "../../lib/theme";
import type { DishConnectionState } from "../../hooks/useDishTelemetry";
import type { DishStatusJson } from "@core/dishClient";
import type { TranslationKey } from "../../i18n";
import { formatUptime } from "../../lib/format";
import { AlertsMenu } from "../alerts/AlertsMenu";
import type { DeviceAlerts } from "../../hooks/useDeviceAlerts";
import { WeatherStatus } from "./WeatherStatus";
import { UpdateButton } from "../shared/UpdateNotice";
import type { UpdateState } from "@core/updateCheck";
import { connectionVerdict, type ConnectionVerdict } from "./connectionVerdict";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

interface TopBarProps {
  connectionState: DishConnectionState;
  status: DishStatusJson | null;
  theme: ThemeName;
  onCycleTheme: () => void;
  deviceAlerts: DeviceAlerts;
  notificationsOn: boolean;
  notificationsBlockedReason: string | null;
  onToggleNotifications: () => void;
  /** Shown as a button while a newer, unskipped release exists. */
  update?: UpdateState | null;
  onOpenUpdate?: () => void;
  /** The dish's live PoP ping, or null when it has none. */
  latencyMs: number | null;
  /** Share of pings answered over the last minute (0 when there is no reading). */
  pingSuccessPercent: number;
}

const VERDICT_LABEL: Record<ConnectionVerdict, TranslationKey> = {
  connecting: "status.connecting",
  unreachable: "status.dishUnreachable",
  good: "status.good",
  fair: "status.fair",
  poor: "status.poor",
};

// The status dot: a 7px disc that pulses while the link is live or being found,
// and sits still once the dish is unreachable.
const statusDot = "size-[7px] flex-none rounded-full";
const VERDICT_DOT: Record<ConnectionVerdict, string> = {
  connecting: "bg-ink-muted animate-[status-pulse_1s_ease-in-out_infinite]",
  good: "bg-status-good animate-[status-pulse_2.2s_ease-in-out_infinite]",
  fair: "bg-status-warn animate-[status-pulse_2.2s_ease-in-out_infinite]",
  poor: "bg-status-critical animate-[status-pulse_1.4s_ease-in-out_infinite]",
  unreachable: "bg-status-critical",
};
// Good stays quiet; anything worse is said in its colour.
const VERDICT_TEXT: Record<ConnectionVerdict, string> = {
  connecting: "",
  good: "text-ink",
  fair: "text-status-warn",
  poor: "text-status-critical",
  unreachable: "text-status-critical",
};

// One face per mode; the button shows the mode it is in.
const THEME_ICON: Record<ThemeName, typeof SunIcon> = {
  light: SunIcon,
  dark: MoonIcon,
  system: LaptopIcon,
};

// Read-only status readouts (divider-separated, no button feel) and round icon
// button — repeated in the strip.
const statusItem =
  "inline-flex items-center gap-[7px] whitespace-nowrap text-[12.5px] text-ink-secondary";
const statusDivider = "border-l border-hairline pl-2.5";
export const iconButton =
  "inline-flex size-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-secondary transition-colors hover:bg-fill-subtle hover:text-foreground";

export function TopBar({
  connectionState,
  status,
  theme,
  onCycleTheme,
  deviceAlerts,
  notificationsOn,
  notificationsBlockedReason,
  onToggleNotifications,
  update,
  onOpenUpdate,
  latencyMs,
  pingSuccessPercent,
}: TopBarProps) {
  const { t } = useTranslation();
  const ThemeIcon = THEME_ICON[theme];
  const verdict = connectionVerdict(connectionState, latencyMs, pingSuccessPercent);
  const hasFigures = connectionState === "online" && pingSuccessPercent > 0;

  return (
    <header className='sticky top-0 z-20 flex h-[52px] items-center justify-between gap-4 border-b border-hairline bg-page px-6'>
      <div className='flex min-w-0 items-center'>
        <span className='text-[15px] font-medium text-ink'>Skywatch</span>
      </div>
      <div className='flex flex-none flex-wrap items-center justify-end gap-3'>
        <div className='flex items-center gap-2.5'>
          <Tooltip>
            <TooltipTrigger asChild>
              <span data-slot='connection-summary' tabIndex={0} className={statusItem}>
                <span className={`${statusDot} ${VERDICT_DOT[verdict]}`} />
                <span className={`font-medium ${VERDICT_TEXT[verdict]}`}>
                  {t(VERDICT_LABEL[verdict])}
                </span>
                {hasFigures && (
                  <span className='font-mono text-[11.5px] text-ink-muted tabular-nums max-[1180px]:hidden'>
                    {t("status.figures", {
                      latency: latencyMs === null ? "–" : latencyMs.toFixed(0),
                      success: pingSuccessPercent.toFixed(1),
                    })}
                  </span>
                )}
              </span>
            </TooltipTrigger>
            <TooltipContent side='bottom' className='max-w-[300px] text-left'>
              {t("status.verdictTip")}
            </TooltipContent>
          </Tooltip>
          <WeatherStatus alerts={deviceAlerts} className={statusDivider} />
          {status?.deviceInfo?.countryCode && (
            <span className={`${statusItem} ${statusDivider}`}>
              {status.deviceInfo.countryCode}
            </span>
          )}
          {status?.deviceState?.uptimeS && (
            <span className={`${statusItem} ${statusDivider}`}>
              {t("status.uptime", {
                duration: formatUptime(Number(status.deviceState.uptimeS), t),
              })}
            </span>
          )}
        </div>

        {update?.available && !update.skipped && onOpenUpdate && (
          <UpdateButton state={update} onOpen={onOpenUpdate} />
        )}
        <AlertsMenu
          alerts={deviceAlerts}
          notificationsOn={notificationsOn}
          notificationsBlockedReason={notificationsBlockedReason}
          onToggleNotifications={onToggleNotifications}
        />
        <button
          className={iconButton}
          onClick={onCycleTheme}
          aria-label={t("status.switchTheme", { theme, next: nextTheme(theme) })}
          title={t("status.colorTheme", { theme })}
        >
          <ThemeIcon />
        </button>
      </div>
    </header>
  );
}
