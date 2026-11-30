import { describe, expect, test } from "vitest";
import { PROJECT_LINKS, isProjectLinkKey } from "./projectLinks";

describe("project links", () => {
  test("accepts only the known keys", () => {
    expect(isProjectLinkKey("repo")).toBe(true);
    expect(isProjectLinkKey("donate")).toBe(true);
    expect(isProjectLinkKey("download")).toBe(true);
    expect(isProjectLinkKey("toString")).toBe(false);
    expect(isProjectLinkKey("https://example.com")).toBe(false);
    expect(isProjectLinkKey(undefined)).toBe(false);
  });

  test("every link is https", () => {
    for (const url of Object.values(PROJECT_LINKS)) expect(url.startsWith("https://")).toBe(true);
  });
});
