import { describe, expect, test } from "vitest";
import { isNewerVersion, latestReleaseVersion, parseVersion } from "./updateCheck";

describe("parseVersion", () => {
  test("reads tags with or without a leading v", () => {
    expect(parseVersion("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("1.0.10")).toEqual([1, 0, 10]);
    expect(parseVersion("2.0.0-beta.1")).toEqual([2, 0, 0]);
  });

  test("rejects anything that isn't a version", () => {
    expect(parseVersion("latest")).toBeNull();
    expect(parseVersion("1.2")).toBeNull();
  });
});

describe("isNewerVersion", () => {
  test("compares numerically, not as text", () => {
    expect(isNewerVersion("1.0.10", "1.0.9")).toBe(true);
    expect(isNewerVersion("1.1.0", "1.0.99")).toBe(true);
    expect(isNewerVersion("2.0.0", "1.9.9")).toBe(true);
  });

  test("the same or an older version is not an update", () => {
    expect(isNewerVersion("1.0.1", "1.0.1")).toBe(false);
    expect(isNewerVersion("v1.0.1", "1.0.1")).toBe(false);
    expect(isNewerVersion("1.0.0", "1.0.1")).toBe(false);
  });

  test("an unreadable version never claims an update", () => {
    expect(isNewerVersion("nightly", "1.0.1")).toBe(false);
  });
});

describe("latestReleaseVersion", () => {
  test("takes the version from a published release", () => {
    expect(latestReleaseVersion({ tag_name: "v1.1.0", draft: false, prerelease: false })).toBe(
      "1.1.0",
    );
  });

  test("ignores drafts, pre-releases and malformed answers", () => {
    expect(latestReleaseVersion({ tag_name: "v1.1.0", draft: true })).toBeNull();
    expect(latestReleaseVersion({ tag_name: "v1.1.0", prerelease: true })).toBeNull();
    expect(latestReleaseVersion({ message: "Not Found" })).toBeNull();
    expect(latestReleaseVersion(null)).toBeNull();
  });
});
