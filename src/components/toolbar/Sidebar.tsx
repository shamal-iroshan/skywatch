// The fixed left sidebar: one icon per destination, labels in a tooltip on the
// right, the support heart and the settings entry pinned to the bottom. Under Electron index.css
// reserves its top for the traffic lights and makes it a drag handle.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { TranslationKey } from "../../i18n";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { AppLogo } from "../../assets/icons/AppLogo";
import { SpeedometerIcon } from "../../assets/icons/SpeedometerIcon";
import { CrosshairIcon } from "../../assets/icons/CrosshairIcon";
import { ChartLineIcon } from "../../assets/icons/ChartLineIcon";
import { NetworkIcon } from "../../assets/icons/NetworkIcon";
import { UserIcon } from "../../assets/icons/UserIcon";
import { PlanetIcon } from "../../assets/icons/PlanetIcon";
import { SettingsIcon } from "../../assets/icons/SettingsIcon";
import { SupportButton } from "./SupportButton";

// The `id` of each destination matches the App's panel key, which is how the
// sidebar lights the open one.
export type ToolbarItemId =
  "speedtest" | "alignment" | "datausage" | "network" | "account" | "satellite" | "settings";

export interface ToolbarItem {
  id: ToolbarItemId;
  label: string;
  Icon: (props: { size?: number; className?: string }) => React.ReactElement;
}

// Ordered as the instrument is worked: the measurements taken against the dish
// first, then the network it feeds, the account behind it, the sky it sees, and
// the app's own settings last.
const TOOLBAR_ITEMS: { id: ToolbarItemId; labelKey: TranslationKey; Icon: ToolbarItem["Icon"] }[] =
  [
    { id: "speedtest", labelKey: "navigation.speedTest", Icon: SpeedometerIcon },
    { id: "alignment", labelKey: "navigation.alignment", Icon: CrosshairIcon },
    { id: "datausage", labelKey: "navigation.dataUsage", Icon: ChartLineIcon },
    { id: "network", labelKey: "navigation.network", Icon: NetworkIcon },
    { id: "account", labelKey: "navigation.account", Icon: UserIcon },
    { id: "satellite", labelKey: "navigation.satelliteView", Icon: PlanetIcon },
    { id: "settings", labelKey: "navigation.settings", Icon: SettingsIcon },
  ];

interface SidebarProps {
  /** The open panel, so the active destination lights up. */
  activeId: string | null;
  onSelect: (id: ToolbarItemId) => void;
}

function SidebarButton({
  item,
  active,
  onSelect,
}: {
  item: ToolbarItem;
  active: boolean;
  onSelect: (id: ToolbarItemId) => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type='button'
          onClick={() => onSelect(item.id)}
          aria-label={item.label}
          aria-current={active ? "page" : undefined}
          className={cn(
            "relative flex size-10 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-muted transition-colors hover:bg-fill-subtle hover:text-ink",
            active && "bg-fill-subtle text-ink",
          )}
        >
          {active && (
            <span
              aria-hidden
              className='absolute top-1/2 -left-3 h-[18px] w-[3px] -translate-y-1/2 rounded-r-full bg-ink'
            />
          )}
          <item.Icon size={20} className='flex-none' />
        </button>
      </TooltipTrigger>
      <TooltipContent side='right' sideOffset={10}>
        {item.label}
      </TooltipContent>
    </Tooltip>
  );
}

export function Sidebar({ activeId, onSelect }: SidebarProps) {
  const { t } = useTranslation();
  const items: ToolbarItem[] = TOOLBAR_ITEMS.map(({ id, labelKey, Icon }) => ({
    id,
    label: t(labelKey),
    Icon,
  }));
  const main = items.filter((item) => item.id !== "settings");
  const settings = items.find((item) => item.id === "settings");

  return (
    <nav
      data-slot='sidebar'
      aria-label={t("navigation.dashboardSections")}
      className='fixed inset-y-0 left-0 z-30 flex w-16 flex-col items-center border-r border-hairline bg-surface pt-3 pb-3'
    >
      <AppLogo size={22} className='mb-4 flex-none text-accent-ink' />
      <div className='flex flex-col items-center gap-1'>
        {main.map((item) => (
          <SidebarButton
            key={item.id}
            item={item}
            active={activeId === item.id}
            onSelect={onSelect}
          />
        ))}
      </div>
      {settings && (
        <div className='mt-auto flex flex-col items-center gap-1'>
          <SupportButton />
          <SidebarButton item={settings} active={activeId === settings.id} onSelect={onSelect} />
        </div>
      )}
    </nav>
  );
}
