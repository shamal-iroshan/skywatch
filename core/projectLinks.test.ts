import { describe, expect, test } from "vitest";
import { PROJECT_LINKS, feedbackUrl, isProjectLinkKey } from "./projectLinks";

describe("project links", () => {
  test("accepts only the known keys", () => {
    expect(isProjectLinkKey("repo")).toBe(true);
    expect(isProjectLinkKey("donate")).toBe(true);
    expect(isProjectLinkKey("download")).toBe(true);
    expect(isProjectLinkKey("feedback")).toBe(true);
    expect(isProjectLinkKey("toString")).toBe(false);
    expect(isProjectLinkKey("https://example.com")).toBe(false);
    expect(isProjectLinkKey(undefined)).toBe(false);
  });

  test("every link is https", () => {
    for (const url of Object.values(PROJECT_LINKS)) expect(url.startsWith("https://")).toBe(true);
  });

  test("the feedback link carries the version and a readable OS name", () => {
    expect(feedbackUrl("1.0.2", "darwin")).toBe(
      "https://shamal-iroshan.github.io/skywatch/feedback.html?version=1.0.2&os=macOS",
    );
    expect(feedbackUrl("1.0.2", "win32")).toContain("os=Windows");
    expect(feedbackUrl("1.0.2", "linux")).toContain("os=Linux");
  });
});
