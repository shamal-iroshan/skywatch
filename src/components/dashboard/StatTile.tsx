// Stat tile, in two sizes. "lg" is a headline figure in the Live panel: label,
// big number, and a full-width sparkline beneath it. "sm" is one of the compact
// bordered tiles under it: label, number, a short sparkline at the right.

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Sparkline } from "../../assets/icons/Sparkline";

export interface StatTileProps {
  label: string;
  value: string;
  unit?: string;
  caption?: ReactNode;
  sparkValues?: (number | null)[];
  sparkColorVar?: string;
  /** Opens the stat's detail panel; renders the tile as a button with a chevron. */
  onOpenDetail?: () => void;
  size?: "lg" | "sm";
}

// The clickable variant is a real <button>, so it has to undo what the browser
// gives buttons — appearance, font and text alignment — to sit flush with the
// static tiles beside it.
const tileClickable =
  "cursor-pointer text-left text-inherit [appearance:none] [font:inherit] [transition:background_120ms_ease] hover:bg-fill-subtle";

export function StatTile({
  label,
  value,
  unit,
  caption,
  sparkValues,
  sparkColorVar,
  onOpenDetail,
  size = "sm",
}: StatTileProps) {
  const TileElement = onOpenDetail ? "button" : "div";
  const large = size === "lg";
  return (
    <TileElement
      className={cn(
        "flex min-w-0 flex-col",
        large
          ? "gap-1 -mx-2 rounded-md border-0 px-2 py-3"
          : "gap-0.5 rounded-md border border-hairline px-3 py-2.5",
        onOpenDetail && tileClickable,
      )}
      onClick={onOpenDetail}
      type={onOpenDetail ? "button" : undefined}
    >
      <span
        className={cn(
          "flex items-center justify-between font-medium text-ink-muted",
          large ? "text-[12.5px]" : "text-[11.5px]",
        )}
      >
        {label}
        {onOpenDetail && <span className='text-[14px] leading-none text-ink-muted'>›</span>}
      </span>
      <div className='flex items-center gap-1.5'>
        <span
          className={cn(
            "font-semibold leading-none tracking-[-0.01em]",
            large ? "text-[34px]" : "text-[20px]",
          )}
        >
          {value}
        </span>
        {unit && (
          <span
            className={cn(
              "self-end text-ink-muted",
              large ? "pb-1 text-[13px]" : "pb-[2px] text-[11px]",
            )}
          >
            {unit}
          </span>
        )}
        {!large && sparkValues && (
          <Sparkline
            values={sparkValues}
            colorVar={sparkColorVar}
            className='ml-auto block h-4 w-12 flex-none'
          />
        )}
      </div>
      {large && sparkValues && (
        <Sparkline
          values={sparkValues}
          colorVar={sparkColorVar}
          className='mt-1 block h-9 w-full'
        />
      )}
      {caption && (
        <span className={cn("truncate text-ink-muted", large ? "text-[11.5px]" : "text-[11px]")}>
          {caption}
        </span>
      )}
    </TileElement>
  );
}
