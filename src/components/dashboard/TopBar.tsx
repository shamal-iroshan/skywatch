// Sticky status strip: wordmark on the left; live connection state, dish
// identity, alerts and the theme toggle on the right.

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
}

const CONNECTION_LABEL: Record<DishConnectionState, TranslationKey> = {
  connecting: "status.connecting",
  online: "status.online",
  unreachable: "status.dishUnreachable",
};

// The status dot: a 7px disc that pulses while the link is live or being found,
// and sits still once the dish is unreachable.
const statusDot = "size-[7px] flex-none rounded-full";
const CONNECTION_DOT: Record<DishConnectionState, string> = {
  connecting: "bg-ink-muted animate-[status-pulse_1s_ease-in-out_infinite]",
  online: "bg-status-good animate-[status-pulse_2.2s_ease-in-out_infinite]",
  unreachable: "bg-status-critical",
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
}: TopBarProps) {
  const { t } = useTranslation();
  const ThemeIcon = THEME_ICON[theme];

  return (
    <header className='sticky top-0 z-20 flex h-[52px] items-center justify-between gap-4 border-b border-hairline bg-page px-6'>
      <div className='flex min-w-0 items-center'>
        <span className='text-[15px] font-medium text-ink'>Skywatch</span>
      </div>
      <div className='flex flex-none flex-wrap items-center justify-end gap-3'>
        <div className='flex items-center gap-2.5'>
          <span className={statusItem}>
            <span className={`${statusDot} ${CONNECTION_DOT[connectionState]} `} />
            {t(CONNECTION_LABEL[connectionState])}
          </span>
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
