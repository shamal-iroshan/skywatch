// The small flat controls that float over a sky scene.
//
// Shared by both surfaces that draw a dome — the dashboard card and the full sky
// view — so the same setting cannot end up wearing two slightly different
// buttons. Sized like the modal close button elsewhere.

import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

/** A held state lights in the accent, the same way the rest of the app marks "on". */
const roundControl =
  "inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-md " +
  "border border-hairline bg-surface text-[13px] text-ink-secondary transition-colors " +
  "duration-[120ms] hover:text-foreground " +
  "aria-pressed:border-[color-mix(in_srgb,var(--accent)_45%,transparent)] " +
  "aria-pressed:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] aria-pressed:text-(--accent)";

/** One of the round controls over the sky. The label is both the tooltip and the
 *  accessible name, so the two can never drift apart; `pressed` marks a control
 *  that holds a state rather than firing an action, and lights it while on. */
export function SkyControl({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type='button'
          aria-label={label}
          aria-pressed={pressed}
          className={roundControl}
          onClick={onClick}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side='bottom'>{label}</TooltipContent>
    </Tooltip>
  );
}
