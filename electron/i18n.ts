// The main process's own copy of the interface text. It words the tray menu and
// the notifications the recorder posts with no window open, so it cannot borrow
// the renderer's instance.

import { createI18n } from "../core/i18n/resources";

const instance = createI18n();

export const t = instance.t.bind(instance);
