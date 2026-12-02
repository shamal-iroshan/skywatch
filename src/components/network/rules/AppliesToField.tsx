// Which devices a rule covers, and (with more than one) whether they share one
// allowance or each get their own. More than one device makes the rule a group.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon } from "lucide-react";
import { DeviceTypeIcon } from "../../../assets/icons/DeviceTypeIcon";
import { classifyDevice } from "../../../lib/deviceKind";
import { vendorForMac, vendorLabel } from "../../../lib/macVendor";
import { orderedCandidates, type MemberCandidate } from "./memberCandidates";

/** Which devices this limit covers, and how an allowance is divided between
 *  them. More than one device makes it a group. */
export function AppliesToField({
  candidates,
  selected,
  onToggle,
  shared,
  onSharedChange,
  carriesAllowance,
  timer,
}: {
  candidates: MemberCandidate[];
  selected: string[];
  onToggle: (clientKey: string) => void;
  shared: boolean;
  onSharedChange: (next: boolean) => void;
  /** Sharing one allowance or giving each its own only means something when the
   *  rule sets an allowance, so without one the choice is not offered. */
  carriesAllowance: boolean;
  timer: boolean;
}) {
  const { t } = useTranslation();
  // Open when the selection is not the single device a card opens with — a rule
  // written from the list starts with none, and a collapsed picker hides the one
  // thing it still needs.
  const [open, setOpen] = useState(selected.length !== 1);
  const summary =
    selected.length === 0
      ? t("rules.pickDevices")
      : selected.length === 1
        ? t("network.thisDevice")
        : t("network.deviceCount", { count: selected.length });
  // The order holds still, not the array: the odometer mints a fresh list on its
  // own poll, so this recomputes and the sort is what keeps a row from moving
  // under the cursor.
  const rows = useMemo(() => orderedCandidates(candidates), [candidates]);
  return (
    <div className='space-y-1.5'>
      <div className='flex items-baseline justify-between'>
        <span className='text-[12px] font-medium text-foreground'>{t("rules.appliesTo")}</span>
        <button
          type='button'
          onClick={() => setOpen(!open)}
          className='cursor-pointer rounded-sm px-1 text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
        >
          {summary}
          <ChevronDownIcon
            className={`ml-1 inline size-3 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>
      {open && (
        <>
          <div className='thin-scroll max-h-52 space-y-0.5 overflow-y-auto rounded-lg border border-border/60 p-1'>
            {rows.map((candidate) => {
              const vendor = vendorLabel(vendorForMac(candidate.macAddress), t);
              return (
                <label
                  key={candidate.clientKey}
                  className='flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors hover:bg-accent'
                >
                  <input
                    type='checkbox'
                    className='size-3.5 shrink-0 accent-[var(--ink)]'
                    checked={selected.includes(candidate.clientKey)}
                    onChange={() => onToggle(candidate.clientKey)}
                  />
                  <DeviceTypeIcon
                    kind={classifyDevice(candidate.name)}
                    size={18}
                    className='shrink-0 text-ink-secondary'
                  />
                  <span className='flex min-w-0 flex-col gap-px'>
                    <span className='truncate'>{candidate.name}</span>
                    {candidate.hasCounters === false ? (
                      <span className='truncate text-[11px] text-muted-foreground'>
                        {vendor ? `${vendor} · ` : ""}
                        {t("rules.noUsageData")}
                      </span>
                    ) : (
                      vendor && (
                        <span className='truncate text-[11px] text-muted-foreground'>{vendor}</span>
                      )
                    )}
                  </span>
                  {candidate.active && (
                    <span className='ml-auto shrink-0 text-[10.5px] tracking-wide text-muted-foreground uppercase'>
                      {t("rules.activeNow")}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          {selected.length > 1 && carriesAllowance && (
            <div className='grid grid-cols-2 gap-2 pt-1'>
              <MemberModeChoice
                selected={!shared}
                onSelect={() => onSharedChange(false)}
                title={t("rules.each")}
                detail={t("rules.eachDetail")}
              />
              <MemberModeChoice
                selected={shared}
                onSelect={() => onSharedChange(true)}
                title={t("rules.shared")}
                detail={t("rules.sharedDetail")}
              />
            </div>
          )}
          {selected.length > 1 && !carriesAllowance && (
            <p className='pt-1 text-[11.5px] text-muted-foreground'>
              {timer
                ? t("rules.allStartOneClock", { count: selected.length })
                : t("rules.hoursApplyAll", { count: selected.length })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function MemberModeChoice({
  selected,
  onSelect,
  title,
  detail,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  detail: string;
}) {
  return (
    <button
      type='button'
      onClick={onSelect}
      aria-pressed={selected}
      className={`cursor-pointer rounded-lg border p-2.5 text-left transition-colors ${
        selected
          ? "border-[color-mix(in_srgb,var(--ink)_45%,transparent)] bg-[color-mix(in_srgb,var(--ink)_8%,transparent)]"
          : "border-border/60 hover:bg-accent"
      }`}
    >
      <span className='block text-[13px] font-medium text-foreground'>{title}</span>
      <span className='mt-0.5 block text-[11.5px] leading-snug text-muted-foreground'>
        {detail}
      </span>
    </button>
  );
}
