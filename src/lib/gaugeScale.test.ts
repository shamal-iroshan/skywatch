import { expect, test } from "vitest";
import { gaugeScale } from "./gaugeScale";

test("a linear scale maps evenly and clamps at both ends", () => {
  const scale = gaugeScale(100, [0, 50, 100]);
  expect(scale.fraction(25)).toBe(0.25);
  expect(scale.fraction(-5)).toBe(0);
  expect(scale.fraction(250)).toBe(1);
  expect(scale.fraction(Number.NaN)).toBe(0);
  expect(scale.ticks.map((tick) => tick.fraction)).toEqual([0, 0.5, 1]);
});

test("a sqrt scale gives the low end more of the sweep", () => {
  const scale = gaugeScale(400, [0, 100, 400], "sqrt");
  expect(scale.fraction(100)).toBe(0.5);
  expect(scale.ticks.map((tick) => tick.label)).toEqual(["0", "100", "400"]);
});
