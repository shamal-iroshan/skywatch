// Where the app dials the router.
//
// This row has to keep working when the router does not answer, because a wrong
// address is the most likely reason it doesn't. Nothing here may sit behind a
// reachability check.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SettingRow } from "./settingsChrome";
import { normalizeIpAddress } from "@core/ipAddress";
import { routerAddressHost, type RouterAddress } from "../../lib/routerAddressHost";
import { addressSavable, saveArgument } from "./routerAddressDraft";

export function RouterAddressRow({
  addresses,
  onChanged,
}: {
  addresses: RouterAddress;
  onChanged: (next: RouterAddress) => void;
}) {
  const { t } = useTranslation();
  const stored = addresses.router;
  const fallback = addresses.routerDefault;
  const [draft, setDraft] = useState(stored ?? "");
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);

  // The field follows what the host confirmed it stored, so a save that was
  // normalised on the way in shows the value actually in use.
  const [shownStored, setShownStored] = useState(stored);
  if (shownStored !== stored) {
    setShownStored(stored);
    setDraft(stored ?? "");
    setRefused(false);
  }

  const trimmed = draft.trim();

  const save = () => {
    const host = routerAddressHost();
    if (!host || !addressSavable(draft, stored)) return;
    setSaving(true);
    setRefused(false);
    void host
      .write(saveArgument(draft))
      .then((result) => {
        if (result.ok) onChanged(result.addresses);
        else setRefused(true);
      })
      .finally(() => setSaving(false));
  };

  return (
    <>
      <SettingRow
        title={t("routerAddress.title")}
        info={t("routerAddress.tip", { fallback })}
        infoSeverity='warn'
        caption={t("routerAddress.defaultIs", { fallback })}
        note={
          refused ? (
            <span className='text-destructive'>{t("routerAddress.refusedInvalid")}</span>
          ) : stored ? (
            t("routerAddress.using", { stored, fallback })
          ) : undefined
        }
      >
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
          }}
          placeholder={fallback}
          spellCheck={false}
          autoComplete='off'
          inputMode='numeric'
          aria-label={t("routerAddress.title")}
          aria-invalid={trimmed !== "" && normalizeIpAddress(trimmed) === null}
          className='h-8 w-[168px] font-mono text-[12px] tabular-nums'
        />
        <Button
          size='sm'
          variant='secondary'
          disabled={!addressSavable(draft, stored) || saving}
          onClick={save}
        >
          {saving ? t("common.savingEllipsis") : t("common.save")}
        </Button>
      </SettingRow>
    </>
  );
}
