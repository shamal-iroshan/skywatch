// The project's own outbound links. The desktop renderer asks main to open one by
// key, never by URL, so a compromised page can't use the bridge to open anything
// else with the OS's privileges.

export const PROJECT_LINKS = {
  repo: "https://github.com/shamal-iroshan/skywatch",
  donate: "https://ko-fi.com/shamaliroshan",
  // The download page picks the right installer for the visitor's system and
  // always points at the latest release, so it is where an update sends people.
  download: "https://shamal-iroshan.github.io/skywatch/",
} as const;

/** GitHub's answer for the newest published (non-draft, non-pre-release) release. */
export const LATEST_RELEASE_API =
  "https://api.github.com/repos/shamal-iroshan/skywatch/releases/latest";

export type ProjectLinkKey = keyof typeof PROJECT_LINKS;

export function isProjectLinkKey(value: unknown): value is ProjectLinkKey {
  return typeof value === "string" && Object.hasOwn(PROJECT_LINKS, value);
}
