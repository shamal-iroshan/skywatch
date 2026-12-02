// Every store the recorder writes, created once against the data directory.

import { FILES } from "../config.mts";
import { AlertStore } from "../stores/alertStore.mts";
import { ClientStore } from "../stores/clientStore.mts";
import { ClientTotalsStore } from "../stores/clientTotalsStore.mts";
import { ClientWindow } from "../stores/clientWindow.mts";
import { EnergyStore } from "../stores/energyStore.mts";
import { EventStore } from "../stores/eventStore.mts";
import { DeviceGroupStore } from "../stores/groupStore.mts";
import { LatencyStore } from "../stores/latencyStore.mts";
import { MeterStore } from "../stores/meterStore.mts";
import { ObstructionStore } from "../stores/obstructionStore.mts";
import { PostmortemStore } from "../stores/postmortemStore.mts";
import { ThermalStore } from "../stores/thermalStore.mts";

/** Per-device monthly usage odometer; survives the router zeroing its counters. */
export const clientTotals = new ClientTotalsStore(FILES.clientTotals);
/** Per-device data allowances (including those projected from groups). */
export const meters = new MeterStore(FILES.meters);
/** Allowances set across several devices at once. */
export const deviceGroups = new DeviceGroupStore(FILES.deviceGroups);

/** Per-minute dish energy and traffic. */
export const energyStore = new EnergyStore(FILES.energy);
/** Per-minute latency histograms. */
export const latencyStore = new LatencyStore(FILES.latency);
export const thermalStore = new ThermalStore(FILES.thermal);
/** Dish and router event logs, kept after the devices roll them over. */
export const eventStore = new EventStore(FILES.events);
export const obstructionStore = new ObstructionStore(FILES.obstruction);
/** Per-device per-minute rates (6 h). */
export const clientStore = new ClientStore(FILES.clients);
/** Per-device 1 s rates for the 15-minute detail chart. */
export const clientWindow = new ClientWindow(FILES.clientSamples);
export const alertStore = new AlertStore(FILES.alerts);
/** Outage reports written when an outage ends. */
export const postmortemStore = new PostmortemStore(FILES.postmortems);
