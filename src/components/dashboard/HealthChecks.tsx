// Every check the dish and router run, under the terminal's facts. Each device
// opens with a one-line verdict ("All 19 checks passing" / "2 need attention")
// and anything firing is listed straight under it, so a problem reads without
// a click. The long list of passing checks waits behind "Show all checks".

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AlertState } from "@core/alertDefinitions";
import type { RouterPresence } from "@core/routerPresence";
import type { DeviceAlerts } from "../../hooks/useDeviceAlerts";
import { CheckIcon } from "../../assets/icons/CheckIcon";
import { DishIcon } from "../../assets/icons/DishIcon";
import { RouterIcon } from "../../assets/icons/RouterIcon";
import { InfoDot } from "../shared/InfoDot";
import { SEVERITY_COLOR, SEVERITY_LABEL, deviceLabel } from "../alerts/alertFormat";
import { deviceHealth, healthTone, problemCount, type DeviceHealth } from "./deviceHealth";

export type HealthChecksData = Pick<
  DeviceAlerts,
  "statusList" | "dishReachable" | "routerReachable"
>;

const TONE_COLOR: Record<ReturnType<typeof healthTone>, string> = {
  critical: SEVERITY_COLOR.critical,
  warning: SEVERITY_COLOR.warning,
  good: "var(--status-good)",
  unknown: "var(--ink-muted)",
};

function Summary({ health }: { health: DeviceHealth }) {
  const { t } = useTranslation();
  switch (health.state) {
    case "checking":
      return t("health.checking");
    case "bypassed":
      return t("health.bypassed");
    case "absent":
      return t("health.absent");
    case "stale":
      return t("health.notAnswering");
    case "live": {
      const problems = problemCount(health);
      if (problems > 0) return t("health.needAttention", { count: problems });
      // Only advisories firing: nothing is wrong, but not every check is "passing".
      if (health.issues.length > 0) return t("health.noProblems");
      return t("health.allPassing", { count: health.passing.length });
    }
  }
}

function IssueRow({ check }: { check: AlertState }) {
  const { t } = useTranslation();
  return (
    <li className='flex items-start gap-2.5 py-1'>
      <span className='flex h-[1.375em] shrink-0 items-center text-[13px]'>
        <span
          className='size-2 rounded-full'
          style={{ background: SEVERITY_COLOR[check.severity] }}
        />
      </span>
      <span className='min-w-0 flex-1 text-[13px] leading-snug text-ink'>
        {t(check.firing, check.vars)}
        {check.advice && (
          <span className='ml-1.5 inline-flex translate-y-[1px] align-middle'>
            <InfoDot tip={t(check.advice)} />
          </span>
        )}
      </span>
      <span className='shrink-0 text-[11.5px] leading-[1.375rem] text-ink-muted'>
        {t(SEVERITY_LABEL[check.severity])}
      </span>
    </li>
  );
}

function DevicePanel({ health, showPassing }: { health: DeviceHealth; showPassing: boolean }) {
  const { t } = useTranslation();
  const tone = TONE_COLOR[healthTone(health)];
  const Icon = health.source === "dish" ? DishIcon : RouterIcon;
  const checks = health.state === "live" || health.state === "stale" ? health : null;
  // A silent device's flags are its last word, not a current all-clear: dimmed,
  // with no green ticks to vouch for them.
  const stale = health.state === "stale";

  return (
    <div
      data-slot='health-device'
      data-tone={healthTone(health)}
      className='min-w-0 rounded-md border border-hairline px-3 py-2.5'
    >
      <div className='flex items-center justify-between gap-3'>
        <span className='flex items-center gap-2 text-[13px] font-semibold text-ink'>
          <Icon size={18} className='text-ink-secondary' />
          {deviceLabel(health.source, t)}
        </span>
        <span
          className='flex items-center gap-1.5 text-[12.5px] font-medium'
          style={{ color: tone }}
        >
          {healthTone(health) === "good" && <CheckIcon />}
          <Summary health={health} />
        </span>
      </div>

      {checks && checks.issues.length > 0 && (
        <ul className='mt-2 list-none p-0' style={stale ? { opacity: 0.5 } : undefined}>
          {checks.issues.map((check) => (
            <IssueRow key={check.key} check={check} />
          ))}
        </ul>
      )}

      {checks && showPassing && checks.passing.length > 0 && (
        <ul
          className='mt-2 grid list-none grid-cols-2 gap-x-4 gap-y-1 border-t border-hairline p-0 pt-2 max-[1280px]:grid-cols-1'
          style={stale ? { opacity: 0.5 } : undefined}
        >
          {checks.passing.map((check) => (
            <li
              key={check.key}
              className='flex min-w-0 items-center gap-2 text-[12.5px] text-ink-secondary'
            >
              <CheckIcon
                size={11}
                className='shrink-0'
                style={{ color: stale ? "var(--ink-muted)" : "var(--status-good)" }}
              />
              <span className='truncate'>{t(check.ok, check.vars)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HealthChecks({
  data,
  routerPresence,
  defaultShowAll = false,
}: {
  data: HealthChecksData;
  routerPresence: RouterPresence | null;
  /** The expanded terminal view has the room to list every check up front. */
  defaultShowAll?: boolean;
}) {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(defaultShowAll);
  const devices = [
    deviceHealth(data.statusList, "dish", data.dishReachable),
    deviceHealth(data.statusList, "router", data.routerReachable, routerPresence),
  ];
  const anyPassing = devices.some(
    (health) => (health.state === "live" || health.state === "stale") && health.passing.length > 0,
  );

  return (
    <section className='mt-4' data-slot='health-checks'>
      <div className='mb-2 flex items-center justify-between gap-3'>
        <span className='text-[11px] font-semibold tracking-wider text-ink-muted uppercase'>
          {t("health.title")}
        </span>
        {anyPassing && (
          <button
            className='cursor-pointer appearance-none border-0 bg-transparent p-0 text-[12px] text-ink-muted transition-colors hover:text-ink'
            aria-expanded={showAll}
            onClick={() => setShowAll((open) => !open)}
          >
            {showAll ? t("health.hidePassing") : t("health.showAll")}
          </button>
        )}
      </div>
      <div className='grid grid-cols-2 items-start gap-3 max-[1080px]:grid-cols-1'>
        {devices.map((health) => (
          <DevicePanel key={health.source} health={health} showPassing={showAll} />
        ))}
      </div>
    </section>
  );
}
