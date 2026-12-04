import { expect, test } from "vitest";
import { DISH_ALERTS, ROUTER_ALERTS, resolveAlerts } from "@core/alertDefinitions";
import { deviceHealth, healthTone, problemCount } from "./deviceHealth";

const statusList = [
  ...resolveAlerts(DISH_ALERTS, { roaming: true, motorsStuck: true }, "dish"),
  ...resolveAlerts(ROUTER_ALERTS, {}, "router"),
];

test("splits a device's checks into problems, worst first, and passes", () => {
  const health = deviceHealth(statusList, "dish", true);
  if (health.state !== "live") throw new Error("expected live");
  expect(health.issues.map((check) => check.key)).toEqual(["motorsStuck", "roaming"]);
  expect(health.passing).toHaveLength(DISH_ALERTS.length - 2);
  expect(health.passing.every((check) => check.source === "dish")).toBe(true);
  expect(healthTone(health)).toBe("critical");
  expect(problemCount(health)).toBe(1);
});

test("an advisory alone is listed but is not a problem", () => {
  const list = resolveAlerts(DISH_ALERTS, { isHeating: true }, "dish");
  const health = deviceHealth(list, "dish", true);
  if (health.state !== "live") throw new Error("expected live");
  expect(health.issues.map((check) => check.key)).toEqual(["isHeating"]);
  expect(problemCount(health)).toBe(0);
  expect(healthTone(health)).toBe("good");
});

test("a device with nothing firing reads as good", () => {
  const health = deviceHealth(statusList, "router", true);
  expect(healthTone(health)).toBe("good");
});

test("a silent device keeps its last known checks but is not judged", () => {
  const health = deviceHealth(statusList, "dish", false);
  expect(health.state).toBe("stale");
  expect(healthTone(health)).toBe("unknown");
});

test("a router still being probed has nothing to show yet", () => {
  expect(deviceHealth(statusList, "router", null).state).toBe("checking");
});

test("a bypassed or missing router is not reported as stale", () => {
  expect(deviceHealth(statusList, "router", false, "bypassed").state).toBe("bypassed");
  expect(deviceHealth(statusList, "router", false, "absent").state).toBe("absent");
  expect(deviceHealth(statusList, "router", false, "present").state).toBe("stale");
  expect(deviceHealth(statusList, "router", false, null).state).toBe("stale");
});
