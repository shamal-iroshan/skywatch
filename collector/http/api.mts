// The recorder's HTTP API. The dev server proxies /api here; the Electron app
// calls handleRequest directly through its app:// protocol (no port is opened).

import type { IncomingMessage, ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { resolveRows, foldMinuteCollisions } from "../../core/clientHistory.ts";
import { sharedUsageByGroup } from "../../core/dataMeter.ts";
import { RANGES, type Range } from "../../core/energySummary.ts";
import { PORT } from "../config.mts";
import { pauseEnforceable } from "../meters/host.mts";
import {
  retireMeterAlert,
  retireProjectedOut,
  standDownAllMeterRules,
  standDownGroup,
} from "../meters/announcements.mts";
import { ruleView, upsertGroupFrom, upsertMeterFrom } from "../meters/ruleRequests.mts";
import { selfDeviceIdentified } from "../recording/clients.mts";
import { radioSnapshot } from "../recording/radio.mts";
import {
  alertStore,
  clientStore,
  clientTotals,
  clientWindow,
  deviceGroups,
  energyStore,
  eventStore,
  meters,
  obstructionStore,
  postmortemStore,
  thermalStore,
} from "../recording/stores.mts";
import {
  compactSample,
  energySummary,
  latencySummary,
  recentSamples,
} from "../recording/telemetry.mts";
import { isLocalOrigin } from "./localOrigin.mts";

interface Request {
  url: URL;
  method: string;
  params: URLSearchParams;
  raw: IncomingMessage;
}

/** A route's answer: a JSON body (status 200 unless given), or null for 404. */
type Reply = { status?: number; body: unknown } | null;
type Route = (request: Request) => Reply | Promise<Reply>;

const json = (body: unknown, status?: number): Reply => ({ body, status });

function rangeParam(params: URLSearchParams): Range {
  const range = params.get("range") as Range | null;
  return range && RANGES.includes(range) ? range : "today";
}

// ---- Telemetry ----

const telemetryRoutes: Record<string, Route> = {
  // Energy and data usage come from the same per-minute buckets.
  "/api/energy": ({ params }) => json(energySummary(rangeParam(params), new Date())),
  "/api/usage": ({ params }) => json(energySummary(rangeParam(params), new Date())),
  "/api/latency": ({ params }) => json(latencySummary(rangeParam(params), new Date())),

  // The 1 s window, so charts refill after a page reload.
  "/api/samples": ({ params }) => {
    const minutes = Math.min(360, Math.max(1, Number(params.get("minutes") ?? 360)));
    const cutoffMs = Date.now() - minutes * 60_000;
    return json({
      samples: recentSamples()
        .filter((sample) => sample.timestampMs >= cutoffMs)
        .map(compactSample),
    });
  },

  "/api/radio": async () => {
    const radio = await radioSnapshot();
    return json({ current: radio?.readings ?? [], atMs: radio?.atMs ?? null });
  },

  "/api/outages": () => json({ events: eventStore.all() }),
  /** Outage reports, newest first, each frozen when it was written. */
  "/api/outages/reports": () => json({ reports: postmortemStore.all() }),
  "/api/obstruction/snapshots": () => json({ snapshots: obstructionStore.list() }),
  "/api/thermal": () => json({ episodes: thermalStore.all() }),
  "/api/alerts": () => json({ episodes: alertStore.all() }),
  "/api/health": () => json({ ok: true, lastWrittenMinute: energyStore.lastWrittenMinute }),
};

// ---- Devices on the network ----

/**
 * The key a recorded row belongs to now, following merges and re-anchors. Old
 * rows carry only a MAC: kept when that MAC was one device, dropped (undefined)
 * when it was a vendor group whose traffic was summed. Memoized per request.
 */
function rowKeyResolver() {
  const legacyByMac = new Map<string, string | undefined>();
  return (row: { key?: string; macAddress: string }): string | undefined => {
    if (row.key !== undefined) return clientTotals.resolveKey(row.key);
    if (!legacyByMac.has(row.macAddress))
      legacyByMac.set(row.macAddress, clientTotals.resolveLegacyMac(row.macAddress));
    return legacyByMac.get(row.macAddress);
  };
}

const clientRoutes: Record<string, Route> = {
  /**
   * Per-device history. `history` is per-minute (6 h), `samples` the 1 s window
   * (opt in, it's large). Callers tailing with `since` already have the history
   * and only ask for totals now and then.
   */
  "/api/clients": ({ params }) => {
    const hours = Math.min(6, Math.max(1, Number(params.get("hours") ?? 6)));
    const client = params.get("client") ?? undefined;
    const sinceMs = Number(params.get("since") ?? 0) || undefined;
    const resolveRowKey = rowKeyResolver();
    return json({
      // Filtered after keys resolve, so a merged device gets its old rows too.
      history: sinceMs
        ? []
        : foldMinuteCollisions(resolveRows(clientStore.history(hours), resolveRowKey, client)),
      ...(params.get("samples") === "1"
        ? { samples: resolveRows(clientWindow.samples(undefined, sinceMs), resolveRowKey, client) }
        : {}),
      ...(params.get("totals") === "1" || !sinceMs ? { totals: clientTotals.totals(client) } : {}),
    });
  },

  /** Monthly totals: list them, or DELETE one device (?client=) or all. */
  "/api/clients/totals": ({ method, params }) => {
    if (method === "DELETE") {
      const client = params.get("client");
      if (!client) {
        clientTotals.clear();
        clientTotals.snapshot();
        standDownAllMeterRules();
        return json({ cleared: true });
      }
      const removed = clientTotals.remove(client);
      clientTotals.snapshot();
      // The device's rules go too: a rule for a deleted record could never be
      // reached, and would meter silently if the device came back.
      const going = meters.forDevice(client);
      deviceGroups.removeMember(client);
      meters.remove(client);
      for (const rule of going) retireMeterAlert(rule, Date.now());
      return json({ removed });
    }
    return json({
      totals: clientTotals.totals(),
      mergeCandidates: clientTotals.mergeCandidates(Date.now()),
      // Old ids of merged devices, so the live roster isn't read as two devices.
      aliases: clientTotals.resolvedAliases(),
      selfDeviceIdentified: selfDeviceIdentified(),
    });
  },

  /** Zero one device's total but keep it listed. */
  "/api/clients/totals/reset": ({ method, params }) => {
    if (method !== "POST") return null;
    const client = params.get("client");
    const reset = client ? clientTotals.reset(client, Date.now()) : false;
    if (reset) clientTotals.snapshot();
    // Rules are anchored to the counter, so restart them from the new zero.
    if (reset && client) meters.restartForCounterReset(client, Date.now());
    return json({ reset });
  },

  /** Join two identities the router gave one device, or mark them as different
   *  devices (`distinct=1`). Saved at once so the prompt doesn't come back. */
  "/api/clients/totals/merge": ({ method, params }) => {
    if (method !== "POST") return null;
    const from = params.get("from");
    const to = params.get("to");
    const distinct = params.get("distinct") === "1";
    let applied = false;
    if (from && to)
      applied = distinct ? clientTotals.rejectMerge(from, to) : clientTotals.merge(from, to);
    if (applied) clientTotals.snapshot();
    return json(distinct ? { rejected: applied } : { merged: applied });
  },
};

// ---- Data allowances ----

const meterRoutes: Record<string, Route> = {
  /** Rules with their usage. POST creates/edits a device's own rule; DELETE
   *  removes all the device's rules, or only its own with `scope=own`. */
  "/api/clients/meters": ({ method, params }) => {
    const client = params.get("client");
    if (method === "DELETE") {
      const ownOnly = params.get("scope") === "own";
      const all = client ? meters.forDevice(client) : [];
      const going = ownOnly ? all.filter((rule) => rule.groupId === undefined) : all;
      // A group rule would be projected straight back, so unmetering a device
      // also takes it out of every group.
      if (client && !ownOnly && going.some((rule) => rule.groupId !== undefined))
        deviceGroups.removeMember(client);
      const removed = client ? (ownOnly ? meters.removeOwn(client) : meters.remove(client)) : false;
      if (removed) for (const rule of going) retireMeterAlert(rule, Date.now());
      return json({ removed });
    }
    if (method === "POST") {
      const rule = client ? upsertMeterFrom(client, params) : null;
      return rule ? json({ rule: ruleView(rule) }) : json({ error: "bad_request" }, 400);
    }
    const rules = client ? meters.all().filter((rule) => rule.clientKey === client) : meters.all();
    const sharedUsage = sharedUsageByGroup(meters.all());
    return json({
      rules: rules.map((rule) => ruleView(rule, sharedUsage)),
      pauseEnforceable: pauseEnforceable(),
    });
  },

  /** Start one rule's cycle over (by group, or the device's own rule). */
  "/api/clients/meters/reset": ({ method, params }) => {
    if (method !== "POST") return null;
    const client = params.get("client");
    const group = params.get("group");
    let restarted: ReturnType<typeof meters.restart> = [];
    if (group !== null) restarted = meters.restart({ groupId: group }, Date.now());
    else if (client) restarted = meters.restart({ clientKey: client }, Date.now());
    return json({
      rules: restarted
        .filter((rule) => client === null || rule.clientKey === client)
        .map((rule) => ruleView(rule)),
    });
  },

  /** Group allowances. Members get their rules on the next poll, or right away
   *  after a POST so the UI doesn't briefly show them as unmetered. */
  "/api/clients/groups": ({ method, params }) => {
    if (method === "DELETE") {
      const groupId = params.get("group");
      const removed = groupId !== null && deviceGroups.find(groupId) !== undefined;
      if (groupId !== null && removed) standDownGroup(groupId);
      return json({ removed });
    }
    if (method === "POST") {
      const group = upsertGroupFrom(params);
      if (!group) return json({ error: "bad_request" }, 400);
      const groups = deviceGroups.all();
      retireProjectedOut(meters.project(groups, clientTotals.lifetimes(), Date.now()), groups);
      return json({ group });
    }
    return json({ groups: deviceGroups.all(), pauseEnforceable: pauseEnforceable() });
  },
};

// ---- Who is viewing ----

/**
 * The viewer's addresses, so the network list can mark "This device". A LAN
 * viewer is identified by its IP (x-forwarded-for first, set by Vite). A
 * loopback viewer is this machine, so its own interfaces (with MACs) are used.
 */
const whoami: Route = ({ raw }) => {
  const forwarded = raw.headers["x-forwarded-for"];
  const firstHop = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  const remote = (firstHop || raw.socket.remoteAddress || "").replace(/^::ffff:/i, "");
  const loopback = remote === "" || remote === "::1" || remote === "127.0.0.1";
  if (!loopback) return json({ ips: [remote], macs: [] });
  const own = Object.values(networkInterfaces())
    .flat()
    .filter((iface) => iface && !iface.internal);
  const macs = own.map((iface) => iface!.mac).filter((mac) => mac && mac !== "00:00:00:00:00:00");
  return json({ ips: own.map((iface) => iface!.address), macs: [...new Set(macs)] });
};

const routes: Record<string, Route> = {
  ...telemetryRoutes,
  ...clientRoutes,
  ...meterRoutes,
  "/api/whoami": whoami,
};

function send(response: ServerResponse, reply: Reply): void {
  if (reply === null) {
    response.statusCode = 404;
    response.end("not found");
    return;
  }
  if (reply.status !== undefined) response.statusCode = reply.status;
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(reply.body));
}

/** Handle one /api request. */
export function handleRequest(request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? "/", `http://localhost:${PORT}`);
  const origin = request.headers.origin;
  const local = isLocalOrigin(origin);
  // The data names every device on the network, so only local origins may read it.
  if (local && origin) response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Vary", "Origin");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  if (request.method === "OPTIONS") {
    response.statusCode = 204;
    response.end();
    return;
  }
  // Browsers enforce the header above; curl doesn't, and DELETE wipes history.
  if (request.method !== "GET" && !local) {
    send(response, json({ error: "cross-origin write refused" }, 403));
    return;
  }
  const route = routes[url.pathname];
  const reply = route
    ? route({ url, method: request.method ?? "GET", params: url.searchParams, raw: request })
    : null;
  if (reply instanceof Promise) void reply.then((settled) => send(response, settled));
  else send(response, reply);
}

/** Whether a request was addressed to this machine by a loopback name. */
export function isLocalHost(host?: string): boolean {
  if (!host) return false;
  const hostname = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}
