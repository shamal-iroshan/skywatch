// The project's own outbound links. The desktop renderer asks main to open one by
// key, never by URL, so a compromised page can't use the bridge to open anything
// else with the OS's privileges.

export const PROJECT_LINKS = {
  repo: "https://github.com/shamal-iroshan/Skywatch",
  donate: "https://ko-fi.com/shamaliroshan",
} as const;

export type ProjectLinkKey = keyof typeof PROJECT_LINKS;

export function isProjectLinkKey(value: unknown): value is ProjectLinkKey {
  return typeof value === "string" && Object.hasOwn(PROJECT_LINKS, value);
}
