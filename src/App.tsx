import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDishTelemetry } from "./hooks/useDishTelemetry";
import { useLanPresence } from "./hooks/useLanPresence";
import { AnimatePresence, motion } from "motion/react";
import { useSatellites } from "./hooks/useSatellites";
import { useObserverLocation } from "./hooks/useObserverLocation";
import { usePanelRouting } from "./hooks/usePanelRouting";
import { useOutageNotifications } from "./hooks/useOutageNotifications";
import { useThermalEvents } from "./hooks/useThermalEvents";
import { useDeviceAlerts } from "./hooks/useDeviceAlerts";
import { useStoredState } from "./hooks/useStoredState";
import { CHART_WINDOW_KEY, parseChartWindow } from "./lib/dashboardMeters";
import { useOutageHistory, mergeOutages } from "./hooks/useOutageHistory";
import { useOutageReports } from "./hooks/useOutageReports";
import { toggleNotifications, useNotificationSwitch } from "./lib/notifications";
import { armAlertSoundOnFirstGesture } from "./lib/alertSound";
import { TopBar } from "./components/dashboard/TopBar";
import { Sidebar } from "./components/toolbar/Sidebar";
import { DashboardView } from "./components/dashboard/DashboardView";
import { windowTail } from "./lib/telemetryWindow";
import { SatelliteView } from "./components/satellite/SatelliteView";
import { DishTerminalCard } from "./components/dashboard/DishTerminalCard";
import { DetailsModal } from "./components/ui/details-modal";
import { SpeedTestPanel } from "./components/speed-test/SpeedTestCard";
import { AlignmentPanel } from "./components/alignment/AlignmentCard";
import { DataUsagePanel } from "./components/data-usage/DataUsagePanel";
import { NetworkPanel } from "./components/network/NetworkPanel";
import { AccountPanel } from "./components/account/AccountPanel";
import { SettingsModal } from "./components/settings/SettingsModal";
import { useRouterNetwork } from "./hooks/useRouterNetwork";
import { useRouterUnreachable } from "./hooks/useRouterUnreachable";
import { useLiveReadings } from "./hooks/useLiveReadings";
import { formatThroughput } from "./lib/format";
import { TooltipProvider } from "./components/ui/tooltip";
import { useTheme } from "./hooks/useTheme";
import { dishModelFor } from "./lib/dishMesh";
import { useUpdatePrompt } from "./hooks/useUpdateState";
import { UpdateDialog } from "./components/shared/UpdateNotice";
import { readRouterLatencyMs } from "@core/telemetry";

export default function App() {
  const { t } = useTranslation();
  const { theme, cycleTheme } = useTheme();
  const {
    openPanel,
    setOpenPanel,
    settingsTab,
    skyViewOpen,
    setSkyViewOpen,
    openNav,
    openSkyView,
  } = usePanelRouting();
  const [windowMinutes, setWindowMinutes] = useStoredState(CHART_WINDOW_KEY, parseChartWindow);
  const [networkDeviceKey, setNetworkDeviceKey] = useState<string | null>(null);
  const openNetworkDevice = useCallback(
    (entryKey: string) => {
      setNetworkDeviceKey(entryKey);
      setOpenPanel("network");
    },
    [setOpenPanel],
  );
  const notifications = useNotificationSwitch();
  const telemetry = useDishTelemetry();
  const { observerLocation, onLocationSaved, onClearLocation } = useObserverLocation(
    telemetry.dishLocation?.lla,
  );
  const lanOnline = useLanPresence(telemetry.status, telemetry.connectionState);
  const satellites = useSatellites(
    observerLocation,
    telemetry.obstructionMap,
    dishModelFor(telemetry.status),
    telemetry.status?.boresightAzimuthDeg ?? 0,
  );
  useOutageNotifications(telemetry);
  const deviceAlerts = useDeviceAlerts(telemetry.status, telemetry.connectionState);
  const thermalEvents = useThermalEvents();
  const persistedOutages = useOutageHistory();
  const outageEvents = useMemo(
    () => mergeOutages(telemetry.outageEvents, persistedOutages),
    [telemetry.outageEvents, persistedOutages],
  );
  const outageReports = useOutageReports();
  const routerNetwork = useRouterNetwork(openPanel === "network" || openPanel === "settings");
  const routerUnreachable = useRouterUnreachable(
    routerNetwork.routerReachable,
    telemetry.status,
    telemetry.connectionState === "online",
  );

  useEffect(() => armAlertSoundOnFirstGesture(), []);

  const updatePrompt = useUpdatePrompt();

  const { status, samples } = telemetry;

  // Feeds the desktop menu-bar readout the same figure the dashboard shows.
  useEffect(() => {
    window.skywatch?.reportThroughput?.(
      status?.downlinkThroughputBps ?? 0,
      status?.uplinkThroughputBps ?? 0,
    );
  }, [status]);

  const {
    nowMs,
    livePowerW,
    powerWindowEndMs,
    averagePowerW,
    recentPingSuccessPercent,
    sparklines,
  } = useLiveReadings(samples);

  const liveDownlink = formatThroughput(status?.downlinkThroughputBps ?? 0);
  const liveUplink = formatThroughput(status?.uplinkThroughputBps ?? 0);
  const chartSamples = useMemo(
    () => windowTail(samples, windowMinutes, nowMs),
    [samples, windowMinutes, nowMs],
  );
  const powerChartSamples = useMemo(
    () => windowTail(samples, windowMinutes, powerWindowEndMs),
    [samples, windowMinutes, powerWindowEndMs],
  );
  return (
    <TooltipProvider delayDuration={200}>
      <AnimatePresence initial={false} mode='wait'>
        {!skyViewOpen && (
          <motion.div
            key='dashboard'
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            <Sidebar activeId={openPanel} onSelect={openNav} />
            <div className='pl-16'>
              <TopBar
                connectionState={telemetry.connectionState}
                status={status}
                theme={theme}
                onCycleTheme={cycleTheme}
                deviceAlerts={deviceAlerts}
                notificationsOn={notifications.on}
                notificationsBlockedReason={notifications.blockedReason}
                onToggleNotifications={() => void toggleNotifications()}
                update={updatePrompt.state}
                onOpenUpdate={updatePrompt.show}
                latencyMs={readRouterLatencyMs(status?.popPingLatencyMs)}
                pingSuccessPercent={recentPingSuccessPercent}
              />

              <DashboardView
                status={status}
                connectionState={telemetry.connectionState}
                stale={telemetry.stale}
                obstructionMap={telemetry.obstructionMap}
                deviceAlerts={deviceAlerts}
                liveDownlink={liveDownlink}
                liveUplink={liveUplink}
                sparklines={sparklines}
                livePowerW={livePowerW}
                recentPingSuccessPercent={recentPingSuccessPercent}
                windowMinutes={windowMinutes}
                onWindowMinutesChange={setWindowMinutes}
                chartSamples={chartSamples}
                powerChartSamples={powerChartSamples}
                powerWindowEndMs={powerWindowEndMs}
                averagePowerW={averagePowerW}
                outageEvents={outageEvents}
                thermalEvents={thermalEvents}
                reports={outageReports}
                samples={samples}
                onOpenSatelliteView={openSkyView}
                onExpandTerminal={() => setOpenPanel("terminal")}
                onOpenDevice={openNetworkDevice}
                onOpenDataUsage={() => openNav("datausage")}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Terminal modal */}
      {openPanel === "terminal" && status && (
        <DetailsModal
          title={t("navigation.dishTerminal")}
          onClose={() => setOpenPanel(null)}
          size='xxl'
        >
          <DishTerminalCard
            status={status}
            health={deviceAlerts}
            stale={telemetry.stale}
            expanded
          />
        </DetailsModal>
      )}
      {/* Speed test modal */}
      {openPanel === "speedtest" && (
        <DetailsModal title={t("navigation.speedTest")} onClose={() => setOpenPanel(null)}>
          <SpeedTestPanel samples={samples} status={status} />
        </DetailsModal>
      )}
      {/* Alignment modal */}
      {openPanel === "alignment" && (
        <DetailsModal
          title={t("navigation.alignment")}
          onClose={() => setOpenPanel(null)}
          size='wide'
        >
          <AlignmentPanel
            status={status}
            stale={telemetry.stale}
            lastStatusAtMs={telemetry.lastStatusAtMs}
            onOpenSkyView={openSkyView}
          />
        </DetailsModal>
      )}
      {/* Data usage modal */}
      {openPanel === "datausage" && (
        <DetailsModal
          title={t("navigation.dataUsage")}
          onClose={() => setOpenPanel(null)}
          size='wide'
        >
          <DataUsagePanel />
        </DetailsModal>
      )}
      {/* Account modal */}
      {openPanel === "account" && (
        <DetailsModal
          title={t("navigation.starlinkAccount")}
          onClose={() => setOpenPanel(null)}
          size='wide'
        >
          <AccountPanel lanOnline={lanOnline} />
        </DetailsModal>
      )}
      {/* Network modal */}
      {openPanel === "network" && (
        <NetworkPanel
          network={routerNetwork}
          unreachable={routerUnreachable}
          initialSelectedKey={networkDeviceKey}
          onClose={() => {
            setNetworkDeviceKey(null);
            setOpenPanel(null);
          }}
        />
      )}
      {/* Settings modal */}
      {openPanel === "settings" && (
        <SettingsModal
          onClose={() => setOpenPanel(null)}
          status={status}
          hardwareVersion={
            telemetry.deviceInfo?.hardwareVersion ?? status?.deviceInfo?.hardwareVersion
          }
          wifiConfig={routerNetwork.wifiConfig}
          initialTab={settingsTab}
          routerReachable={routerNetwork.routerReachable}
          routerViaAccount={routerNetwork.wifiConfigViaAccount}
          routerUnreachable={routerUnreachable}
          onRouterConfigChanged={routerNetwork.refreshConfig}
        />
      )}
      {updatePrompt.state && updatePrompt.updates && (
        <UpdateDialog
          state={updatePrompt.state}
          open={updatePrompt.open}
          onClose={updatePrompt.dismiss}
          onSkip={updatePrompt.updates.skip}
        />
      )}
      {/* Sky view (full-viewport) */}
      <AnimatePresence>
        {skyViewOpen && (
          <motion.div
            key='skyview'
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
            <SatelliteView
              obstructionMap={telemetry.obstructionMap}
              obstructionStats={status?.obstructionStats}
              status={status}
              stale={telemetry.stale}
              satellites={satellites}
              observerLocation={observerLocation}
              onLocationSaved={onLocationSaved}
              onClearLocation={onClearLocation}
              onClose={() => setSkyViewOpen(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </TooltipProvider>
  );
}
