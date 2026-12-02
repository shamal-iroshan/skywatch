import { app } from "electron";
import { feedbackUrl, PROJECT_LINKS } from "../core/projectLinks";

/** The address for a project link key. Feedback gets this build's version and OS
 *  so the form arrives pre-filled. Built here so the window never supplies a URL. */
export function projectLinkUrl(key: keyof typeof PROJECT_LINKS): string {
  return key === "feedback" ? feedbackUrl(app.getVersion(), process.platform) : PROJECT_LINKS[key];
}
