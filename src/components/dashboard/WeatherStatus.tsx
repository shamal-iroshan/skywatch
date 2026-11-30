// The header badge for weather trouble. The dish's own "lower signal than
// predicted" check is its weather signal: heavy rain, snow or thick cloud is
// weakening the link. It already fires in the alerts panel; this puts it beside
// the connection status, where it is seen without opening anything.

import { useTranslation } from "react-i18next";
import { CloudRainIcon } from "lucide-react";
import type { DeviceAlerts } from "../../hooks/useDeviceAlerts";
import { activeWeatherAlert } from "./weatherAlert";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

export function WeatherStatus({ alerts, className }: { alerts: DeviceAlerts; className?: string }) {
  const { t } = useTranslation();
  const weather = activeWeatherAlert(alerts);
  if (!weather) return null;

  const badge = (
    <span
      data-slot='weather-status'
      tabIndex={weather.advice ? 0 : undefined}
      className={`inline-flex items-center gap-[7px] whitespace-nowrap text-[12.5px] text-status-warn ${className ?? ""}`}
    >
      <CloudRainIcon className='size-3.5 flex-none' strokeWidth={2} aria-hidden />
      {t(weather.firing)}
    </span>
  );
  if (!weather.advice) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent side='bottom' className='max-w-[300px] text-left'>
        {t(weather.advice)}
      </TooltipContent>
    </Tooltip>
  );
}
