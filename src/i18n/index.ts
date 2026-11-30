import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { resources } from "@core/i18n/resources";

export type { TranslationKey } from "@core/i18n/resources";
export { resources };

// English only. The catalog stays the single home for the interface text.
void i18n.use(initReactI18next).init({
  resources,
  lng: "en",
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

if (typeof document !== "undefined") {
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
}

export default i18n;
