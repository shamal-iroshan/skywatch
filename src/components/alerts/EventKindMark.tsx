import { createElement } from "react";
import type { EventKind } from "@core/telemetry";
import { eventIcon } from "./eventIcon";

// The same rating the event's detail shows as its Outage / Degraded / Info tag,
// so a row and its detail can never disagree. The device's own severity stamp
// is not used here: the dish stamps its ping and downlink interruptions, where
// service stopped, as warnings. Red, amber and grey keep the three apart.
const KIND_COLOR_VAR: Record<EventKind, string> = {
  outage: "--status-critical",
  degraded: "--status-warn",
  info: "--ink-muted",
};

/** The tinted icon chip an event carries in its row: colour for how bad it was,
 *  picture for what it was. */
export function EventKindMark({ kind, cause }: { kind: EventKind; cause: string }) {
  const color = `var(${KIND_COLOR_VAR[kind]})`;
  return (
    <span
      aria-hidden
      data-kind={kind}
      className='inline-flex size-[22px] shrink-0 items-center justify-center rounded-md'
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
    >
      {createElement(eventIcon(cause, kind), { className: "size-3.5", strokeWidth: 2 })}
    </span>
  );
}
