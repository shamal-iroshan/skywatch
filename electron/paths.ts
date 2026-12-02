// Where the main process finds its files. Everything is resolved from the bundled
// main.js, which sits in dist-electron/ next to dist/ and build/.

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

export const rendererRoot = join(here, "../dist");
export const preloadPath = join(here, "preload.mjs");
export const iconPath = join(here, "../build/icon.png");
export const trayTemplatePath = join(here, "../build/trayTemplate.png");
export const trayOutlinePath = join(here, "../build/trayTemplateOutline.png");

/** Set by vite-plugin-electron while serving; absent in a packaged build. */
export const devServerUrl = process.env.VITE_DEV_SERVER_URL;
