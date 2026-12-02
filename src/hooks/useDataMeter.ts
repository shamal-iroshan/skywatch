// One device's data-limit rules, for its card in the network panel. Fetched on
// their own (every 10 s) rather than with the roster: rules change when someone
// edits them, not on the router's schedule.

import { useCallback, useEffect, useState } from "react";
import i18n from "../i18n";
import {
  fetchRules,
  removeAllDeviceRules,
  restartDeviceRule,
  saveDeviceRule,
  type DeviceRuleTerms,
  type MeterRuleView,
} from "../lib/meterApi";

export type { DeviceRuleTerms, MeterRuleView } from "../lib/meterApi";

const REFRESH_MS = 10_000;

export interface DataMeter {
  /** Every rule naming this device: its own, plus one per group it's in. */
  rules: MeterRuleView[];
  /** The rule the card leads with (see leadingRule); null when there are none. */
  rule: MeterRuleView | null;
  /** Whether a pause would actually be sent (needs an account session). */
  pauseEnforceable: boolean;
  loading: boolean;
  error: string | null;
  save: (terms: DeviceRuleTerms) => Promise<void>;
  restart: () => Promise<void>;
  remove: () => Promise<void>;
  /** Fetch again now, after a change made elsewhere. */
  reload: () => Promise<void>;
}

/** The rule a card leads with: the one blocking the device (it answers "why is
 *  this off?"), else the device's own (the one the card can edit), else the first. */
export function leadingRule(rules: readonly MeterRuleView[]): MeterRuleView | null {
  return (
    rules.find((rule) => rule.holding) ??
    rules.find((rule) => rule.groupId === undefined) ??
    rules[0] ??
    null
  );
}

export function useDataMeter(clientKey: string | null): DataMeter {
  const [rules, setRules] = useState<MeterRuleView[]>([]);
  const [pauseEnforceable, setPauseEnforceable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!clientKey) return;
    try {
      const reply = await fetchRules(clientKey);
      setRules(reply.rules);
      setPauseEnforceable(reply.pauseEnforceable);
      setError(null);
    } catch {
      setError(i18n.t("errors.recorderNotAnsweringLimits"));
    } finally {
      setLoading(false);
    }
  }, [clientKey]);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (!cancelled) await load();
    };
    void tick();
    const timerId = window.setInterval(tick, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [load]);

  /** Run a write, report a refusal, and re-read either way. */
  const write = useCallback(
    async (run: () => Promise<void>) => {
      try {
        await run();
        setError(null);
      } catch {
        setError(i18n.t("rules.recorderRefused"));
      } finally {
        await load();
      }
    },
    [load],
  );

  const leading = leadingRule(rules);
  const leadingGroupId = leading?.groupId;

  const save = useCallback(
    async (terms: DeviceRuleTerms) => {
      if (clientKey) await write(() => saveDeviceRule(clientKey, terms));
    },
    [clientKey, write],
  );

  // Restarts the rule shown on the card only; other rules are other devices' months.
  const restart = useCallback(async () => {
    if (clientKey) await write(() => restartDeviceRule(clientKey, leadingGroupId));
  }, [clientKey, leadingGroupId, write]);

  const remove = useCallback(async () => {
    if (clientKey) await write(() => removeAllDeviceRules(clientKey));
  }, [clientKey, write]);

  return {
    rules,
    rule: leading,
    pauseEnforceable,
    loading,
    error,
    save,
    restart,
    remove,
    reload: load,
  };
}
