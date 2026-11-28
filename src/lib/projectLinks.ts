// Opens one of the project's links (repo, donation page). On desktop the sandboxed
// renderer has no shell, so main opens it in the default browser; in a browser tab
// a new tab does the same job.

import { PROJECT_LINKS, type ProjectLinkKey } from "@core/projectLinks";

export function openProjectLink(key: ProjectLinkKey): void {
  if (window.skywatch?.openProjectLink) {
    window.skywatch.openProjectLink(key);
    return;
  }
  window.open(PROJECT_LINKS[key], "_blank", "noopener,noreferrer");
}
