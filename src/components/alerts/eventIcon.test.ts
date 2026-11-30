import { expect, test } from "vitest";
import {
  ActivityIcon,
  CloudRainIcon,
  InfoIcon,
  ThermometerIcon,
  TreePineIcon,
  WifiOffIcon,
} from "lucide-react";
import { eventIcon } from "./eventIcon";

test("a known cause gets its own picture, whatever spelling reached us", () => {
  expect(eventIcon("EVENT_REASON_OUTAGE_OBSTRUCTED", "outage")).toBe(TreePineIcon);
  expect(eventIcon("OBSTRUCTED", "outage")).toBe(TreePineIcon);
  expect(eventIcon("EVENT_REASON_OUTAGE_RAIN_SNR_PERSISTENTLY_LOW", "outage")).toBe(CloudRainIcon);
  expect(eventIcon("EVENT_REASON_OUTAGE_NO_PINGS", "degraded")).toBe(WifiOffIcon);
  expect(eventIcon("EVENT_REASON_HIGH_DOWNLINK_PACKET_LOSS", "degraded")).toBe(ActivityIcon);
});

test("thermal episodes, titled in plain words, get the thermometer", () => {
  expect(eventIcon("Thermal throttle", "degraded")).toBe(ThermometerIcon);
});

test("anything else falls back to its kind", () => {
  expect(eventIcon("EVENT_REASON_SOMETHING_NEW", "info")).toBe(InfoIcon);
  expect(eventIcon("EVENT_REASON_OUTAGE_SOMETHING_NEW", "outage")).toBe(WifiOffIcon);
  expect(eventIcon("", "info")).toBe(InfoIcon);
});
