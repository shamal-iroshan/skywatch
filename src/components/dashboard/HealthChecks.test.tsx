import { describe, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "@vitest/browser/context";
import { DISH_ALERTS, ROUTER_ALERTS, resolveAlerts } from "@core/alertDefinitions";
import { TooltipProvider } from "../ui/tooltip";
import { HealthChecks, type HealthChecksData } from "./HealthChecks";

function data(overrides: Partial<HealthChecksData> = {}): HealthChecksData {
  return {
    statusList: [
      ...resolveAlerts(DISH_ALERTS, { lowerSignalThanPredicted: true }, "dish"),
      ...resolveAlerts(ROUTER_ALERTS, {}, "router"),
    ],
    dishReachable: true,
    routerReachable: true,
    ...overrides,
  };
}

function renderChecks(checks: HealthChecksData, defaultShowAll = false) {
  return render(
    <TooltipProvider>
      <HealthChecks data={checks} routerPresence='present' defaultShowAll={defaultShowAll} />
    </TooltipProvider>,
  );
}

describe("HealthChecks", () => {
  test("states each device's verdict and lists problems without a click", async () => {
    await renderChecks(data());
    await expect.element(page.getByText("1 needs attention")).toBeInTheDocument();
    await expect.element(page.getByText("Weather interference")).toBeInTheDocument();
    await expect
      .element(page.getByText(`All ${ROUTER_ALERTS.length} checks passing`))
      .toBeInTheDocument();
    // Passing checks wait behind the toggle.
    await expect.element(page.getByText("Motors healthy")).not.toBeInTheDocument();
  });

  test("the toggle reveals every passing check", async () => {
    await renderChecks(data());
    await page.getByRole("button", { name: "Show all checks" }).click();
    await expect.element(page.getByText("Motors healthy")).toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Hide passing checks" })).toBeVisible();
  });

  test("a silent dish is never shown as a live all-clear", async () => {
    const { container } = await renderChecks(data({ dishReachable: false }));
    await expect.element(page.getByText("Not answering · last known")).toBeInTheDocument();
    const dish = container.querySelector("[data-slot='health-device']");
    expect(dish?.getAttribute("data-tone")).toBe("unknown");
  });

  test("the router reads as checking until its feed answers", async () => {
    await renderChecks(data({ routerReachable: null }));
    await expect.element(page.getByText("Checking…")).toBeInTheDocument();
  });
});
