// Checks on what the window asks to change. The window names a field and a new
// value, never raw protobuf; anything outside these shapes is refused before
// the account or the devices are touched.

import type { DishConfigJson } from "../core/dishClient";
import type { RouterClientUpdate } from "../core/routerClientUpdate";
import {
  meshNameRefusal,
  normalizeNameservers,
  subnetRefusal,
  type RouterConfigUpdate,
} from "../core/routerConfigUpdate";

/** The four windows the settings UI offers for swupdate_reboot_hour. */
const SWUPDATE_REBOOT_HOURS = [3, 9, 15, 21];
const MAX_CLIENT_ID = 0xffff_ffff;
const MAX_DEVICE_NAME = 64;
const MINUTES_PER_DAY = 1_440;

function validClientId(clientId: unknown): boolean {
  return (
    Number.isInteger(clientId) && (clientId as number) >= 0 && (clientId as number) <= MAX_CLIENT_ID
  );
}

export function validClientUpdate(update: RouterClientUpdate): boolean {
  if (update?.kind === "pause")
    return validClientId(update.clientId) && typeof update.paused === "boolean";
  if (update?.kind === "rename")
    return (
      validClientId(update.clientId) &&
      typeof update.givenName === "string" &&
      update.givenName.trim().length > 0 &&
      update.givenName.length <= MAX_DEVICE_NAME
    );
  return false;
}

export function validDishConfig(changes: DishConfigJson): boolean {
  if (changes === null || typeof changes !== "object") return false;
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return false;
  return entries.every(([field, value]) => {
    switch (field) {
      case "snowMeltMode":
        return value === "AUTO" || value === "ALWAYS_ON" || value === "ALWAYS_OFF";
      case "locationRequestMode":
        return value === "NONE" || value === "LOCAL";
      case "levelDishMode":
        return value === "TILT_LIKE_NORMAL" || value === "FORCE_LEVEL";
      case "powerSaveStartMinutes":
        return (
          Number.isInteger(value) && (value as number) >= 0 && (value as number) < MINUTES_PER_DAY
        );
      case "powerSaveDurationMinutes":
        return (
          Number.isInteger(value) && (value as number) > 0 && (value as number) <= MINUTES_PER_DAY
        );
      case "powerSaveMode":
      case "swupdateThreeDayDeferralEnabled":
        return typeof value === "boolean";
      case "swupdateRebootHour":
        return SWUPDATE_REBOOT_HOURS.includes(value as number);
      default:
        return false;
    }
  });
}

export function validRouterConfig(update: RouterConfigUpdate): boolean {
  switch (update?.kind) {
    case "subnet":
      return (
        typeof update.subnet === "string" &&
        typeof update.password === "string" &&
        subnetRefusal(update.subnet, update.password) === null
      );
    case "bypass":
      return typeof update.enabled === "boolean";
    case "meshName":
      return (
        typeof update.deviceId === "string" &&
        update.deviceId.startsWith("Router-") &&
        typeof update.displayName === "string" &&
        meshNameRefusal(update.displayName) === null
      );
    case "factoryReset":
      return true;
    case "customDns":
      return (
        Array.isArray(update.nameservers) &&
        update.nameservers.every((server) => typeof server === "string") &&
        normalizeNameservers(update.nameservers) !== null
      );
    default:
      return false;
  }
}
