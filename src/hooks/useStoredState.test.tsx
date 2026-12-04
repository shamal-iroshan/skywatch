import { afterEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "@vitest/browser/context";
import { CHART_MODE_KEY, parseChartMode } from "../lib/dashboardMeters";
import { useStoredState } from "./useStoredState";

function ModeProbe() {
  const [mode, setMode] = useStoredState(CHART_MODE_KEY, parseChartMode);
  return <button onClick={() => setMode(mode === "chart" ? "live" : "chart")}>{mode}</button>;
}

afterEach(() => localStorage.removeItem(CHART_MODE_KEY));

test("a choice is still there after the app is reopened", async () => {
  const first = await render(<ModeProbe />);
  await page.getByRole("button", { name: "chart" }).click();
  await expect.element(page.getByRole("button", { name: "live" })).toBeInTheDocument();
  first.unmount();

  await render(<ModeProbe />);
  await expect.element(page.getByRole("button", { name: "live" })).toBeInTheDocument();
});

test("a corrupt entry falls back to the default", async () => {
  localStorage.setItem(CHART_MODE_KEY, "{oops");
  await render(<ModeProbe />);
  await expect.element(page.getByRole("button", { name: "chart" })).toBeInTheDocument();
});
