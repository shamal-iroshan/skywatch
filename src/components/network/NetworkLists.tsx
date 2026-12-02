// The two list tabs of the Network panel: connected devices, and mesh nodes.

import type { ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import type { WifiClientJson } from "@core/dishClient";
import { RouterIcon } from "../../assets/icons/RouterIcon";
import { useClientTotals } from "../../hooks/useClientTotals";
import { requestPanel } from "../../hooks/usePanelRouting";
import { CLIENTS_POLL_MS, CLOUD_CLIENTS_POLL_MS } from "../../hooks/useRouterNetwork";
import type { SelfIdentity } from "../../lib/selfIdentity";
import { DeviceMergePrompt } from "../shared/DeviceMergePrompt";
import { inlineLinkButton } from "../ui/action-button";
import { Callout } from "../ui/callout";
import { DeviceRow, NetworkRow } from "./NetworkRow";
import { clientEntryKey } from "./networkFormat";
import type { NodeEntry } from "./nodeRoster";

/** A caption line over a scrolling list of rows. */
function ListSection({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <>
      <div className='mb-2 text-[11.5px] font-medium text-muted-foreground'>{caption}</div>
      <div className='thin-scroll flex max-h-[660px] flex-col gap-1.5 overflow-y-auto'>
        {children}
      </div>
    </>
  );
}

export function DevicesTab({
  devices,
  self,
  viaCloud,
  accountRosterError,
  accountUnavailable,
  needsAccount,
  totals,
  nowMs,
  onSelect,
}: {
  /** Already sorted (sortDevicesForList). */
  devices: WifiClientJson[];
  self: SelfIdentity;
  /** The roster is being read through the account. */
  viaCloud: boolean;
  accountRosterError: string | null;
  /** Pausing needs an account session that isn't available. */
  accountUnavailable: boolean;
  /** …because no account is connected (rather than unreachable). */
  needsAccount: boolean;
  totals: ReturnType<typeof useClientTotals>;
  nowMs: number;
  onSelect: (entryKey: string | null) => void;
}) {
  const { t } = useTranslation();
  const source = viaCloud
    ? accountRosterError
      ? t("network.viaAccountStale")
      : t("network.viaAccount", { seconds: CLOUD_CLIENTS_POLL_MS / 1000 })
    : t("network.liveFromRouter", { seconds: CLIENTS_POLL_MS / 1000 });
  return (
    <>
      {viaCloud && accountRosterError && (
        <div className='mb-2 text-[11.5px] text-destructive'>{accountRosterError}</div>
      )}
      <ListSection caption={`${t("network.deviceCount", { count: devices.length })} · ${source}`}>
        {devices.map((client, index) => (
          <DeviceRow
            key={clientEntryKey(client) ?? index}
            client={client}
            self={self}
            onSelect={onSelect}
          />
        ))}
      </ListSection>
      {accountUnavailable && (
        <Callout tone='info' iconSeverity='warn' className='mt-2.5'>
          <Trans
            i18nKey='network.pauseDisabledAccount'
            values={{ action: needsAccount ? t("network.signIn") : t("network.reconnect") }}
            components={{
              account: (
                <button
                  type='button'
                  className={inlineLinkButton}
                  onClick={() => requestPanel("account")}
                />
              ),
            }}
          />
        </Callout>
      )}
      {/* Where a device split into two records gets noticed (one name on two
          entries). Outside the scrolling list so it isn't hidden below the fold;
          the usage panel asks the same question from the same data. */}
      <DeviceMergePrompt
        candidates={totals.mergeCandidates}
        totals={totals.totals ?? []}
        nowMs={nowMs}
        onAnswer={(candidate, same) => void totals.answerMerge(candidate, same)}
      />
      {/* The prompt disappears optimistically, so a refused answer must say so. */}
      {totals.writeError && (
        <div className='py-2.5 text-[12.5px] text-destructive'>{totals.writeError}</div>
      )}
    </>
  );
}

export function NodesTab({
  nodes,
  onSelect,
}: {
  nodes: NodeEntry[];
  onSelect: (macAddress: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <ListSection caption={t("network.nodesCaption")}>
      {nodes.map((node) => (
        <NetworkRow
          key={node.key}
          icon={<RouterIcon size={20} className={!node.connected ? "opacity-35" : undefined} />}
          name={node.name}
          sub={node.status}
          band={
            node.devices.length
              ? t("network.deviceCount", { count: node.devices.length })
              : undefined
          }
          showChevron={node.connected}
          disabled={!node.connected}
          onClick={() => node.client?.macAddress && onSelect(node.client.macAddress)}
        />
      ))}
    </ListSection>
  );
}
