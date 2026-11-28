// The heart at the foot of the sidebar: a small popover with the two ways to back
// the project, starring the repo and a Ko-fi donation. Both open in the browser.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CoffeeIcon, HeartIcon, StarIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { openProjectLink } from "../../lib/projectLinks";
import type { ProjectLinkKey } from "@core/projectLinks";

function SupportRow({
  icon,
  title,
  caption,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  caption: string;
  onClick: () => void;
}) {
  return (
    <button
      type='button'
      onClick={onClick}
      className='flex w-full cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent px-2.5 py-2 text-left transition-colors hover:bg-fill-subtle'
    >
      <span className='inline-flex size-8 flex-none items-center justify-center rounded-md border border-hairline text-ink-secondary'>
        {icon}
      </span>
      <span className='flex min-w-0 flex-col'>
        <span className='text-[13px] font-medium text-ink'>{title}</span>
        <span className='text-[11.5px] text-ink-muted'>{caption}</span>
      </span>
    </button>
  );
}

export function SupportButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const go = (key: ProjectLinkKey) => {
    openProjectLink(key);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type='button'
          aria-label={t("support.title")}
          title={t("support.title")}
          className={cn(
            "flex size-10 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-muted transition-colors hover:bg-fill-subtle hover:text-ink",
            open && "bg-fill-subtle text-ink",
          )}
        >
          <HeartIcon className='size-[19px]' strokeWidth={1.75} />
        </button>
      </PopoverTrigger>
      <PopoverContent side='right' align='end' sideOffset={12} className='w-72 p-2'>
        <div className='px-2.5 pt-1.5 pb-2'>
          <div className='text-[13.5px] font-semibold text-ink'>{t("support.title")}</div>
          <p className='mt-0.5 text-[12px] leading-snug text-ink-muted'>{t("support.intro")}</p>
        </div>
        <SupportRow
          icon={<StarIcon className='size-4' strokeWidth={1.75} />}
          title={t("support.starRepo")}
          caption={t("support.starRepoDesc")}
          onClick={() => go("repo")}
        />
        <SupportRow
          icon={<CoffeeIcon className='size-4' strokeWidth={1.75} />}
          title={t("support.donate")}
          caption={t("support.donateDesc")}
          onClick={() => go("donate")}
        />
        <div className='mx-2.5 mt-1.5 border-t border-hairline pt-2 pb-1 text-[11px] text-ink-muted'>
          {t("support.inspiredBy")}
        </div>
      </PopoverContent>
    </Popover>
  );
}
