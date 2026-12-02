// App-level display choices — the ones that are about Skywatch itself, not the
// dish or the router. Kept in their own tab so the two device tabs stay a mirror
// of the official app and app preferences don't masquerade as dish config.
//
// Desktop-only rows (menu-bar readout, tray icon, Windows widget) appear only
// where the preload bridge exposes the matching method.

import { useEffect, useState, useSyncExternalStore } from "react";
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
import { useUpdateState } from "../../hooks/useUpdateState";
import {
  readTimeFormat,
  setTimeFormat,
  subscribeToTimeFormat,
  TIME_FORMATS,
  type TimeFormat,
} from "../../lib/timeFormat";
import type { TranslationKey } from "@core/i18n/resources";

/** The desktop host's menu-bar readout bridge, exposed only in the macOS desktop
 *  app (the preload gates it). Null everywhere else (browser tab,
 *  Windows, Linux), which keeps the row hidden there. */
function menuBarHost() {
  const host = window.skywatch;
  return typeof host?.setMenuBarThroughput === "function" ? host : null;
}

/** Follows the menu-bar preference the main process owns: seeded once, then kept
 *  in step with the tray checkbox through the host's change feed. */
function useMenuBarThroughput(): [boolean, (on: boolean) => void] | null {
  const host = menuBarHost();
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!host) return;
    let active = true;
    void host.menuBarThroughput?.().then((value) => {
      if (active) setOn(value);
    });
    const unsubscribe = host.onMenuBarThroughput?.((value) => setOn(value));
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [host]);

  if (!host) return null;
  // Optimistic locally, then reconciled with what main reports back, so the switch
  // never lags the click by a round trip.
  const toggle = (next: boolean) => {
    setOn(next);
    void host.setMenuBarThroughput?.(next).then(setOn);
  };
  return [on, toggle];
}

/** The same seed-then-follow pattern as `useMenuBarThroughput`, for the macOS
 *  hide-tray-icon preference. Null off macOS, where the preload omits it. */
function useHideTrayIcon(): [boolean, (hidden: boolean) => void] | null {
  const host = window.skywatch;
  const bridged = typeof host?.setHideTrayIcon === "function" ? host : null;
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!bridged) return;
    let active = true;
    void bridged.hideTrayIcon?.().then((value) => {
      if (active) setHidden(value);
    });
    const unsubscribe = bridged.onHideTrayIcon?.((value) => setHidden(value));
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [bridged]);

  if (!bridged) return null;
  const toggle = (next: boolean) => {
    setHidden(next);
    void bridged.setHideTrayIcon?.(next).then(setHidden);
  };
  return [hidden, toggle];
}

/** Seed-then-follow for the Windows floating throughput widget. Null elsewhere,
 *  where the preload omits it. */
function useThroughputWidget(): [boolean, (on: boolean) => void] | null {
  const host = window.skywatch;
  const bridged = typeof host?.setThroughputWidget === "function" ? host : null;
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!bridged) return;
    let active = true;
    void bridged.throughputWidget?.().then((value) => {
      if (active) setOn(value);
    });
    const unsubscribe = bridged.onThroughputWidget?.((value) => setOn(value));
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [bridged]);

  if (!bridged) return null;
  const toggle = (next: boolean) => {
    setOn(next);
    void bridged.setThroughputWidget?.(next).then(setOn);
  };
  return [on, toggle];
}

type TrayIconStyle = "template" | "outline" | "original";

/** Seed-then-follow for the macOS menu-bar icon style. Null off macOS. */
function useTrayIconStyle(): [TrayIconStyle, (style: TrayIconStyle) => void] | null {
  const host = window.skywatch;
  const bridged = typeof host?.setTrayIconStyle === "function" ? host : null;
  const [style, setStyle] = useState<TrayIconStyle>("original");

  useEffect(() => {
    if (!bridged) return;
    let active = true;
    void bridged.trayIconStyle?.().then((value) => {
      if (active) setStyle(value);
    });
    const unsubscribe = bridged.onTrayIconStyle?.((value) => setStyle(value));
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [bridged]);

  if (!bridged) return null;
  const choose = (next: TrayIconStyle) => {
    setStyle(next);
    void bridged.setTrayIconStyle?.(next).then(setStyle);
  };
  return [style, choose];
}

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
  const menuBar = useMenuBarThroughput();
  const hideTrayIcon = useHideTrayIcon();
  const trayStyle = useTrayIconStyle();
  const throughputWidget = useThroughputWidget();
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
