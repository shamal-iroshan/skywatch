import { describe, expect, it } from "vitest";

const { default: i18n, resources } = await import("./index");

describe("i18n setup", () => {
  it("serves the English text", () => {
    expect(i18n.language).toBe("en");
    expect(i18n.t("common.settings")).toBe("Settings");
  });

  it("ships the English catalog only", () => {
    expect(Object.keys(resources)).toEqual(["en"]);
  });
});
