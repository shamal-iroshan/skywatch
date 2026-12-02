// The Network panel: tabs for connected devices, mesh nodes and data-limit
// rules, plus a detail view for whichever device or node is selected. This file
// only picks what to show; the lists (NetworkLists.tsx) and detail views live
// beside it.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { usageKey } from "@core/clientUsage";
import { useClientTotals } from "../../hooks/useClientTotals";
import { useCloudAccount } from "../../hooks/useCloudAccount";
import { useNow } from "../../hooks/useNow";
import { useOuiRegistry } from "../../hooks/useOuiRegistry";
import { useRadioTemps } from "../../hooks/useRadioTemps";
import { useRememberSelfDevice } from "../../hooks/useRememberSelfDevice";
import {
  CLIENTS_POLL_MS,
  CLOUD_CLIENTS_POLL_MS,
  type RouterNetwork,
} from "../../hooks/useRouterNetwork";
import { useSelfIdentity } from "../../hooks/useSelfIdentity";
import {
  accountRosterNoticeDismissed,
  setAccountRosterNoticeDismissed,
} from "../../lib/accountRosterNotice";
import type { RouterUnreachable } from "../../lib/routerDiagnosis";
import { matchesSelf, selfIdentified } from "../../lib/selfIdentity";
import { AccountRequiredNotice } from "../shared/AccountRequiredNotice";
import { Callout } from "../ui/callout";
import { DetailsModal } from "../ui/details-modal";
import { Loading } from "../ui/loading";
import { SegmentedControl } from "../ui/segmented-control";
import { AccountRosterOffer } from "./AccountRosterOffer";
import { DeviceDetail } from "./DeviceDetail";
import { DevicesTab, NodesTab } from "./NetworkLists";
import { NodeDetail } from "./NodeDetail";
import { buildNodeRoster } from "./nodeRoster";
import { clientEntryKey, isClientDevice, sortDevicesForList } from "./networkFormat";
import { buildMeterCandidates } from "./rules/memberCandidates";
import { RulesTab } from "./rules/RulesTab";

export function NetworkPanel({
  network,
  unreachable,
  initialSelectedKey = null,
  onClose,
}: {
  network: RouterNetwork;
  /** Why the router is silent, when it is. Null while it is answering. */
  unreachable: RouterUnreachable | null;
  /** A device to open on, as its `clientEntryKey`: set when another surface
   *  (an event's detail) links to a device. */
  initialSelectedKey?: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [selectedKey, setSelectedKey] = useState<string | null>(initialSelectedKey);

  return (
    <DetailsModal
      title={t("navigation.network")}
      size='wide'
      onClose={onClose}
      onBack={selectedKey ? () => setSelectedKey(null) : undefined}
    >
      <NetworkPanelBody
        network={network}
        unreachable={unreachable}
        selectedKey={selectedKey}
        onSelect={setSelectedKey}
      />
    </DetailsModal>
  );
}

function NetworkPanelBody({
  network,
  unreachable,
  selectedKey,
  onSelect,
}: {
  network: RouterNetwork;
  unreachable: RouterUnreachable | null;
  /** Devices select by `clientEntryKey` (MAC alone is not unique — cloned-MAC
   *  devices share one); nodes select by their MAC. */
  selectedKey: string | null;
  onSelect: (entryKey: string | null) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"connected" | "nodes" | "rules">("connected");
  useOuiRegistry();
  // Radio temps come from the historian, not the router directly. Poll only
  // while the panel is mounted (i.e. the Network panel is open).
  const radio = useRadioTemps();
  // The viewer's own address(es), to flag "This device" in the list.
  const { self } = useSelfIdentity();
  useRememberSelfDevice(network.clients, network.clientsSource, self);
  // The odometer's records, for the split-record question below the device list.
  // The rows themselves come from the router and know nothing about stored totals.
  const clientTotals = useClientTotals();
  const nowMs = useNow(30_000);
  // Both halves of what pausing needs, so the list can name whichever is missing.
  const { status: cloudStatus } = useCloudAccount(true);
  // Two different questions. Whether pausing works at all is the same condition
  // the control itself uses, so the list explains exactly what it hides. Whether
  // to say "sign in" is narrower: a session that is held but unreachable is a
  // connection fault, and sending someone to sign in over one is a dead end.
  const accountUnavailable = cloudStatus !== "loading" && cloudStatus !== "ready";
  const needsAccount = cloudStatus === "not-connected";

  /** The LAN is silent and the account is answering in its place. */
  const viaCloud = network.clientsSource === "cloud";
  const [noticeDismissed, setNoticeDismissed] = useState(accountRosterNoticeDismissed);
  // The router answering again retires the dismissal, so the next outage is
  // surfaced as the fresh event it is rather than inheriting an older answer.
  if (noticeDismissed && network.clientsSource === "lan") setNoticeDismissed(false);
  useEffect(() => {
    if (network.clientsSource === "lan") setAccountRosterNoticeDismissed(false);
  }, [network.clientsSource]);

  const devices = useMemo(() => network.clients.filter(isClientDevice), [network.clients]);
  const sortedDevices = useMemo(
    () => sortDevicesForList(devices, self, network.ratesAtRoster),
    [devices, self, network.ratesAtRoster],
  );

  // A merged device still answers the router under its old id, so anything keyed
  // by the usage records resolves through the aliases first. (Rates and series
  // are keyed by what the router reports and need no resolving.)
  const { totals, aliases } = clientTotals;
  const resolveMeterKey = useCallback((key: string) => aliases.get(key) ?? key, [aliases]);
  const meterCandidates = useMemo(
    () => buildMeterCandidates(totals ?? [], devices, resolveMeterKey, t),
    [totals, devices, resolveMeterKey, t],
  );

  if (network.routerReachable === null) {
    return <Loading message={t("settings.contactingRouter")} />;
  }
  // Branch on the diagnosis rather than on `routerReachable` again: it is
  // derived from that same flag, so this cannot render an empty callout.
  //
  // A roster read through the account is not a degraded stand-in for this list —
  // it IS this list, from the one reader that still reaches the router. So the
  // silence is explained above the devices rather than shown instead of them.
  if (unreachable && !viaCloud) {
    return (
      <div>
        <Callout tone='error'>{unreachable.message}</Callout>
        {needsAccount ? (
          <div className='mt-3 text-[12.5px] text-muted-foreground'>
            <AccountRequiredNotice />
          </div>
        ) : (
          <AccountRosterOffer
            status={network.accountRosterStatus}
            error={network.accountRosterError}
            onConnect={network.readRosterViaAccount}
          />
        )}
      </div>
    );
  }

  const nodes = buildNodeRoster(network.clients, network.wifiConfig, t);

  const selectedNode = selectedKey
    ? nodes.find((node) => node.client?.macAddress === selectedKey)
    : null;
  if (selectedNode) {
    return (
      <NodeDetail
        node={selectedNode}
        wifiConfig={network.wifiConfig}
        routerStatus={network.routerStatus}
        radios={radio.current}
        self={self}
        onSelect={onSelect}
        onRename={network.renameMeshNode}
      />
    );
  }

  const selected = selectedKey
    ? network.clients.find((client) => clientEntryKey(client) === selectedKey)
    : null;
  if (selected) {
    return (
      <DeviceDetail
        client={selected}
        rates={network.rates}
        liveRatesAvailable={!viaCloud}
        historianAnswering={network.historianAnswering}
        routerReachable={network.routerReachable}
        rosterRefreshMs={viaCloud ? CLOUD_CLIENTS_POLL_MS : CLIENTS_POLL_MS}
        total={network.totals.get(usageKey(selected.clientId, selected.macAddress))}
        history={
          network.throughputHistory.get(usageKey(selected.clientId, selected.macAddress)) || []
        }
        upstreamName={
          nodes.find((node) => node.client?.macAddress === selected.upstreamMacAddress)?.name
        }
        isThisDevice={matchesSelf(selected, self)}
        viewerIdentified={selfIdentified(self)}
        meterCandidates={meterCandidates}
        resolveMeterKey={resolveMeterKey}
        onRename={network.renameClient}
      />
    );
  }

  return (
    <div>
      <SegmentedControl
        variant='glider'
        label={t("network.viewLabel")}
        className='mb-3.5'
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "connected",
            label: <TabLabel text={t("network.tabConnected")} count={devices.length} />,
          },
          { value: "nodes", label: <TabLabel text={t("network.tabNodes")} count={nodes.length} /> },
          { value: "rules", label: <TabLabel text={t("network.tabRules")} /> },
        ]}
      />

      {/* Above both tabs: everything under them is coming from the account, not
          from the router on this network. */}
      {viaCloud && !noticeDismissed && (
        <Callout
          tone='info'
          className='mb-2.5'
          dismissLabel={t("network.dismissNote")}
          onDismiss={() => {
            setAccountRosterNoticeDismissed(true);
            setNoticeDismissed(true);
          }}
        >
          {unreachable ? `${unreachable.message} ` : ""}
          {t("network.cloudRosterNote", { seconds: CLOUD_CLIENTS_POLL_MS / 1000 })}
        </Callout>
      )}

      {tab === "connected" && (
        <DevicesTab
          devices={sortedDevices}
          self={self}
          viaCloud={viaCloud}
          accountRosterError={network.accountRosterError}
          accountUnavailable={accountUnavailable}
          needsAccount={needsAccount}
          totals={clientTotals}
          nowMs={nowMs}
          onSelect={onSelect}
        />
      )}

      {tab === "nodes" && <NodesTab nodes={nodes} onSelect={onSelect} />}

      {tab === "rules" && <RulesTab candidates={meterCandidates} />}
    </div>
  );
}

function TabLabel({ text, count }: { text: string; count?: number }) {
  if (count === undefined) return text;
  return (
    <>
      {text} <span className='ml-[3px] font-mono text-[11px] tabular-nums opacity-60'>{count}</span>
    </>
  );
}
