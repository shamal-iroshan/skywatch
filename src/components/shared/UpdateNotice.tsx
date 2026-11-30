// "A new version is out": the popup, and the header button that reopens it.
// Detection happens in the desktop main process; this only shows the result and
// sends the user to the download page, which picks their installer.

import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownToLineIcon } from "lucide-react";
import type { UpdateState } from "@core/updateCheck";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { openProjectLink } from "../../lib/projectLinks";

interface UpdateDialogProps {
  state: UpdateState;
  open: boolean;
  /** "Later": closed for now; the header button can bring it back. */
  onClose: () => void;
  onSkip: (version: string) => void;
}

export function UpdateDialog({ state, open, onClose, onSkip }: UpdateDialogProps) {
  const { t } = useTranslation();
  const downloadRef = useRef<HTMLButtonElement>(null);
  if (!state.latest) return null;
  const latest = state.latest;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className='sm:max-w-md'
        data-slot='update-dialog'
        // Start on Download, not the first button: Enter should never skip a release.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          downloadRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className='text-[16px]'>
            {t("update.title", { version: `v${latest}` })}
          </DialogTitle>
          <DialogDescription className='text-[13.5px] leading-relaxed'>
            {t("update.body", { current: `v${state.current}` })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className='gap-2 sm:justify-between'>
          <Button
            variant='ghost'
            onClick={() => {
              onSkip(latest);
              onClose();
            }}
          >
            {t("update.skip")}
          </Button>
          <div className='flex gap-2'>
            <Button variant='outline' onClick={onClose}>
              {t("update.later")}
            </Button>
            <Button
              ref={downloadRef}
              onClick={() => {
                openProjectLink("download");
                onClose();
              }}
            >
              <ArrowDownToLineIcon />
              {t("update.download")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The header's quiet reminder while an update waits; opens the popup. */
export function UpdateButton({ state, onOpen }: { state: UpdateState; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type='button'
      onClick={onOpen}
      aria-label={t("update.buttonAria", { version: `v${state.latest}` })}
      title={t("update.buttonAria", { version: `v${state.latest}` })}
      className='inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-transparent px-2.5 text-[12px] font-medium text-accent-ink transition-colors hover:bg-fill-subtle'
    >
      <ArrowDownToLineIcon className='size-3.5' strokeWidth={2} aria-hidden />
      {t("update.button")}
    </button>
  );
}
