// The dashboard's card shell: surface panel, header row with a title and an
// optional right-side caption (`meta`) or custom content (`headerAction`).
// Grid placement (col-span, etc.) comes in via `className`.

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SectionCardProps {
  title: ReactNode;
  /** Muted caption on the right of the header. */
  meta?: ReactNode;
  /** Custom right-side header content (legend, controls); replaces `meta`. */
  headerAction?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function SectionCard({ title, meta, headerAction, className, children }: SectionCardProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-lg border border-hairline bg-card px-4 py-3.5",
        className,
      )}
    >
      <div className='mb-3 flex items-center justify-between gap-3'>
        <span className='text-[14px] font-semibold text-ink'>{title}</span>
        {headerAction ?? (meta ? <span className='text-[12px] text-ink-muted'>{meta}</span> : null)}
      </div>
      {children}
    </div>
  );
}
