// App-level display choices — the ones that are about Skywatch itself, not the
// dish or the router. Kept in their own tab so the two device tabs stay a mirror
// of the official app and app preferences don't masquerade as dish config.
//
// Desktop-only rows (menu-bar readout, tray icon, Windows widget) appear only
// where the preload bridge exposes the matching method.

import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SettingRow, selectContentClass, selectItemClass, triggerClass } from "./settingsChrome";
import { CoffeeIcon, MessageSquareIcon, StarIcon } from "lucide-react";
import { actionButton } from "../ui/action-button";
import { openProjectLink } from "../../lib/projectLinks";
import { useHostPreference } from "../../hooks/useHostPreference";
import { useUpdateState } from "../../hooks/useUpdateState";
import {
  readTimeFormat,
  setTimeFormat,
  subscribeToTimeFormat,
  TIME_FORMATS,
  type TimeFormat,
} from "../../lib/timeFormat";
import type { TranslationKey } from "@core/i18n/resources";

type TrayIconStyle = "template" | "outline" | "original";

const TIME_FORMAT_LABEL = {
  auto: "settings.timeFormatAuto",
  "12h": "settings.timeFormat12h",
  "24h": "settings.timeFormat24h",
} as const satisfies Record<TimeFormat, TranslationKey>;

function TimeFormatRow() {
  const { t } = useTranslation();
  const format = useSyncExternalStore(subscribeToTimeFormat, readTimeFormat);

  return (
    <SettingRow
      title={t("settings.timeFormat")}
      caption={t("settings.timeFormatDesc")}
      info={t("settings.timeFormatInfo")}
    >
      <Select value={format} onValueChange={(value) => setTimeFormat(value as TimeFormat)}>
        <SelectTrigger className={triggerClass} style={{ width: 138 }}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className={selectContentClass}>
          {TIME_FORMATS.map((option) => (
            <SelectItem key={option} value={option} className={selectItemClass}>
              {t(TIME_FORMAT_LABEL[option])}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingRow>
  );
}

/** The switch for the GitHub release check. Desktop only. */
function UpdateChecksRow() {
  const { t } = useTranslation();
  const updates = useUpdateState();
  if (!updates) return null;
  return (
    <SettingRow title={t("settings.checkForUpdates")} caption={t("settings.checkForUpdatesDesc")}>
      <Switch checked={updates.state?.enabled ?? true} onCheckedChange={updates.setEnabled} />
    </SettingRow>
  );
}

/** Version, plus the repo star and Ko-fi links, at the foot of the App tab. */
function AboutRow() {
  const { t } = useTranslation();
  const update = useUpdateState()?.state;
  const version = `v${__APP_VERSION__}`;
  const caption =
    update?.available && update.latest
      ? t("settings.aboutUpdate", { version, latest: `v${update.latest}` })
      : t("settings.aboutDesc", { version });
  const linkButton = `${actionButton("subtle")} inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px]`;
  return (
    <SettingRow title={t("settings.about")} caption={caption}>
      <button type='button' className={linkButton} onClick={() => openProjectLink("repo")}>
        <StarIcon className='size-3.5' strokeWidth={1.75} />
        GitHub
      </button>
      <button type='button' className={linkButton} onClick={() => openProjectLink("donate")}>
        <CoffeeIcon className='size-3.5' strokeWidth={1.75} />
        Ko-fi
      </button>
      <button type='button' className={linkButton} onClick={() => openProjectLink("feedback")}>
        <MessageSquareIcon className='size-3.5' strokeWidth={1.75} />
        {t("settings.feedback")}
      </button>
    </SettingRow>
  );
}

export function AppSettingsTab() {
  const { t } = useTranslation();
  const host = window.skywatch;
  // Each is null where the desktop bridge doesn't offer it, hiding its row.
  const menuBar = useHostPreference(
    host?.menuBarThroughput,
    host?.setMenuBarThroughput,
    host?.onMenuBarThroughput,
    false,
  );
  const hideTrayIcon = useHostPreference(
    host?.hideTrayIcon,
    host?.setHideTrayIcon,
    host?.onHideTrayIcon,
    false,
  );
  const trayStyle = useHostPreference<TrayIconStyle>(
    host?.trayIconStyle,
    host?.setTrayIconStyle,
    host?.onTrayIconStyle,
    "original",
  );
  const throughputWidget = useHostPreference(
    host?.throughputWidget,
    host?.setThroughputWidget,
    host?.onThroughputWidget,
    false,
  );
  // The readout is macOS-only (the menu bar); the bridge omits it elsewhere.
  const surface = t("settings.menuBar");

  return (
    <>
      <TimeFormatRow />

      {menuBar && (
        <SettingRow
          title={t("settings.throughputIn", { surface })}
          caption={t("settings.throughputInDesc", { surface })}
        >
          <Switch checked={menuBar[0]} onCheckedChange={menuBar[1]} />
        </SettingRow>
      )}

      {throughputWidget && (
        <SettingRow title={t("settings.floatingWidget")} caption={t("settings.floatingWidgetDesc")}>
          <Switch checked={throughputWidget[0]} onCheckedChange={throughputWidget[1]} />
        </SettingRow>
      )}

      {menuBar?.[0] && hideTrayIcon && (
        <SettingRow
          title={t("settings.hideMenuBarIcon")}
          caption={t("settings.hideMenuBarIconDesc")}
        >
          <Switch checked={hideTrayIcon[0]} onCheckedChange={hideTrayIcon[1]} />
        </SettingRow>
      )}

      {trayStyle && !hideTrayIcon?.[0] && (
        <SettingRow title={t("settings.menuBarIcon")} caption={t("settings.menuBarIconDesc")}>
          <Select
            value={trayStyle[0]}
            onValueChange={(value) => trayStyle[1](value as TrayIconStyle)}
          >
            <SelectTrigger className={triggerClass} style={{ width: 118 }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentClass}>
              <SelectItem value='template' className={selectItemClass}>
                {t("settings.monochrome")}
              </SelectItem>
              <SelectItem value='outline' className={selectItemClass}>
                {t("settings.outline")}
              </SelectItem>
              <SelectItem value='original' className={selectItemClass}>
                {t("settings.appIcon")}
              </SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>
      )}

      <UpdateChecksRow />
      <AboutRow />
    </>
  );
}
