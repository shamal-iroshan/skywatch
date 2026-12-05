import { describe, expect, test } from "vitest";
import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "@vitest/browser/context";
import i18next from "i18next";
import type { ChartMode, MeterStyle } from "../../lib/dashboardMeters";
import { latencySeries, throughputSeries } from "../../lib/statDetails";
import { LatencyCard, ThroughputCard } from "./ChartCards";

function Harness({ onOpenDetail = () => {} }: { onOpenDetail?: (id: string) => void }) {
  const [mode, setMode] = useState<ChartMode>("chart");
  const [throughputStyle, setThroughputStyle] = useState<MeterStyle>("analog");
  const [latencyStyle, setLatencyStyle] = useState<MeterStyle>("analog");
  return (
    <>
      <ThroughputCard
        mode={mode}
        onModeChange={setMode}
        meterStyle={throughputStyle}
        onMeterStyleChange={setThroughputStyle}
        samples={[]}
        series={throughputSeries(i18next.t)}
        windowMinutes={15}
        onWindowMinutesChange={() => {}}
        outageEvents={[]}
        downlinkBps={123_400_000}
        uplinkBps={18_200_000}
        onOpenDetail={onOpenDetail}
      />
      <div data-testid='latency'>
        <LatencyCard
          mode={mode}
          meterStyle={latencyStyle}
          onMeterStyleChange={setLatencyStyle}
          samples={[]}
          series={latencySeries(i18next.t)}
          windowMinutes={15}
          outageEvents={[]}
          latencyMs={38}
          onOpenDetail={onOpenDetail}
        />
      </div>
    </>
  );
}

const meters = () => document.querySelectorAll("[data-slot='live-meter']");

describe("chart cards", () => {
  test("Chart mode draws charts and offers the time window", async () => {
    await render(<Harness />);
    expect(meters()).toHaveLength(0);
    await expect.element(page.getByRole("radio", { name: "15M" })).toBeInTheDocument();
  });

  test("Live mode swaps every card to its current reading", async () => {
    await render(<Harness />);
    await page.getByRole("radio", { name: "Live" }).click();
    // Download + upload + latency.
    expect(meters()).toHaveLength(3);
    await expect.element(page.getByText("123.4").first()).toBeInTheDocument();
    await expect.element(page.getByRole("radio", { name: "15M" })).not.toBeInTheDocument();
  });

  test("each card switches between analog and digital on its own", async () => {
    await render(<Harness />);
    await page.getByRole("radio", { name: "Live" }).click();
    await page.getByTestId("latency").getByRole("radio", { name: "Digital" }).click();
    const styles = [...meters()].map((meter) => meter.getAttribute("data-style"));
    expect(styles).toEqual(["analog", "analog", "digital"]);
  });

  test("a live meter opens the same detail panel as the Live card's tile", async () => {
    const opened: string[] = [];
    await render(<Harness onOpenDetail={(id) => opened.push(id)} />);
    await page.getByRole("radio", { name: "Live" }).click();
    await page.getByRole("button", { name: "Upload details" }).click();
    await page.getByRole("button", { name: "Latency details" }).click();
    expect(opened).toEqual(["upload", "latency"]);
  });
});
