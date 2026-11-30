// The interface text, and an i18next instance for hosts without React.
//
// Skywatch is English-only. The text still lives in one catalog, read through
// t(), so wording stays in one place: the desktop main process posts
// notifications and builds the tray menu with no window open, and words them
// from this same file as the window does.

import i18next, { type i18n, type ParseKeys } from "i18next";
import en from "./locales/en.json";

export const resources = {
  en: { translation: en },
} as const;

/** A key into the catalog, for tables that map a code value to its copy and
 *  resolve it with t() at render time. */
export type TranslationKey = ParseKeys;

/**
 * An instance for a host with no React tree: the desktop main process.
 * Initialised synchronously — the catalog is inline, so no load is pending —
 * and `t` is usable on return.
 */
export function createI18n(): i18n {
  const instance = i18next.createInstance();
  void instance.init({
    resources,
    lng: "en",
    fallbackLng: "en",
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}
