import { describe, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "@vitest/browser/context";
import type { AlertState } from "@core/alertDefinitions";
import type { DeviceAlerts } from "../../hooks/useDeviceAlerts";
import { TooltipProvider } from "../ui/tooltip";
import { WeatherStatus } from "./WeatherStatus";
import { activeWeatherAlert } from "./weatherAlert";

const weatherAlert: AlertState = {
  key: "lowerSignalThanPredicted",
  ok: "alerts.dish.lowerSignalThanPredicted.ok",
  firing: "alerts.dish.lowerSignalThanPredicted.firing",
  advice: "alerts.dish.lowerSignalThanPredicted.advice",
  severity: "warning",
  active: true,
  source: "dish",
};

function alerts(overrides: Partial<DeviceAlerts> = {}): DeviceAlerts {
  return {
    active: [],
    statusList: [],
    history: [],
    routerReachable: true,
    historianUp: true,
    dishReachable: true,
    firstSeen: new Map(),
    ...overrides,
  };
}

describe("activeWeatherAlert", () => {
  test("finds the dish's weather alert while it fires", () => {
    expect(activeWeatherAlert(alerts({ active: [weatherAlert] }))).toBe(weatherAlert);
  });

  test("ignores other alerts", () => {
    const other: AlertState = { ...weatherAlert, key: "thermalThrottle" };
    expect(activeWeatherAlert(alerts({ active: [other] }))).toBeNull();
  });

  test("shows nothing while the dish is unreachable", () => {
    expect(activeWeatherAlert(alerts({ active: [weatherAlert], dishReachable: false }))).toBeNull();
  });
});

describe("WeatherStatus", () => {
  test("shows the weather badge in the header", async () => {
    render(
      <TooltipProvider>
        <WeatherStatus alerts={alerts({ active: [weatherAlert] })} />
      </TooltipProvider>,
    );
    await expect.element(page.getByText("Weather interference")).toBeInTheDocument();
  });

  test("renders nothing in clear weather", async () => {
    const { container } = await render(
      <TooltipProvider>
        <WeatherStatus alerts={alerts()} />
      </TooltipProvider>,
    );
    expect(container.querySelector("[data-slot='weather-status']")).toBeNull();
  });
});
