// The two panes of the alerts menu. They answer different questions and are
// deliberately kept from speaking for each other: Active is what is firing now,
// History is what is over. What every check currently says is the terminal
// card's health section.

import { useTranslation } from "react-i18next";
import type { AlertHistoryEntry } from "../../hooks/useDeviceAlerts";
import type { AlertState } from "@core/alertDefinitions";
import { EmptyState } from "../ui/empty-state";
import { AlertRow } from "./AlertRow";
import {
  SEVERITY_COLOR,
  SEVERITY_LABEL,
  deviceLabel,
  formatSpan,
  relativeTime,
} from "./alertFormat";

export function ActiveTab({
  active,
  history,
  firstSeen,
}: {
  active: AlertState[];
  history: AlertHistoryEntry[];
  firstSeen: Map<string, number>;
}) {
  const { t } = useTranslation();
  // Live alerts are bare booleans — the device sends no timestamp. The real
  // onset lives in the historian's still-open episode ("started 2h ago"); with
  // no episode (recorder down, or a client-raised alert) fall back to when this
  // tab first saw it, worded "seen" so it never overstates what we know.
  const openedAt = new Map(
    history.filter((e) => e.endMs === null).map((e) => [`${e.source}:${e.key}`, e.startMs]),
  );
  // Active is a feed of alerts, not a report on the hardware. Empty means there
  // is nothing to tell you — what the devices' checks currently say is the
  // terminal card's job, and claiming it here would speak for it.
  if (active.length === 0)
    return <EmptyState className='px-4 py-8'>{t("alerts.noActive")}</EmptyState>;
  return (
    <>
      {active.map((a) => {
        const id = `${a.source}:${a.key}`;
        const startedMs = openedAt.get(id);
        const seenMs = firstSeen.get(id);
        const when = startedMs
          ? t("alerts.startedAgo", { when: relativeTime(startedMs, t) })
          : seenMs
            ? t("alerts.seenAgo", { when: relativeTime(seenMs, t) })
            : null;
        return (
          <AlertRow
            key={id}
            color={SEVERITY_COLOR[a.severity]}
            title={t(a.firing, a.vars)}
            advice={a.advice && t(a.advice)}
            meta={[deviceLabel(a.source, t), t(SEVERITY_LABEL[a.severity]), when]
              .filter(Boolean)
              .join(" · ")}
          />
        );
      })}
    </>
  );
}

export function HistoryTab({
  history,
  historianUp,
}: {
  history: AlertHistoryEntry[];
  historianUp: boolean | null;
}) {
  const { t } = useTranslation();
  // History is what is over. An episode that is still open is the live state —
  // it belongs in Active, and showing it here too would list the same alert
  // twice at once. Only cleared episodes are history, newest first.
  const past = history.filter((e) => e.endMs !== null);
  if (historianUp === false)
    return <EmptyState className='px-4 py-8'>{t("alerts.historyUnavailable")}</EmptyState>;
  if (past.length === 0)
    return <EmptyState className='px-4 py-8'>{t("alerts.noneCleared")}</EmptyState>;
  return (
    <>
      {past.map((e) => (
        <AlertRow
          key={`${e.source}:${e.key}:${e.startMs}`}
          color={SEVERITY_COLOR[e.severity]}
          title={e.label}
          meta={[
            deviceLabel(e.source, t),
            t("alerts.lastedCleared", {
              span: formatSpan(e.startMs, e.endMs!, t),
              when: relativeTime(e.endMs!, t),
            }),
          ].join(" · ")}
        />
      ))}
    </>
  );
}
