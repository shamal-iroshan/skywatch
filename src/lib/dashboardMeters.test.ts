import { expect, test } from "vitest";
import { parseChartMode, parseChartWindow, parseMeterStyles } from "./dashboardMeters";

test("chart mode defaults to charts and remembers live", () => {
  expect(parseChartMode(null)).toBe("chart");
  expect(parseChartMode('"live"')).toBe("live");
  expect(parseChartMode('"chart"')).toBe("chart");
  expect(parseChartMode("not json")).toBe("chart");
});

test("each card keeps its own meter style; anything unknown is analog", () => {
  expect(parseMeterStyles(null)).toEqual({
    throughput: "analog",
    latency: "analog",
    power: "analog",
  });
  expect(parseMeterStyles('{"latency":"digital","power":"sideways"}')).toEqual({
    throughput: "analog",
    latency: "digital",
    power: "analog",
  });
  expect(parseMeterStyles('"digital"').latency).toBe("analog");
});

test("only an offered chart window is restored", () => {
  expect(parseChartWindow("60")).toBe(60);
  expect(parseChartWindow("360")).toBe(360);
  expect(parseChartWindow("42")).toBe(15);
  expect(parseChartWindow(null)).toBe(15);
});
