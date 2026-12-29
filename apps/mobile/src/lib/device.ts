import { getCalendars, getLocales } from "expo-localization";
import { resolveCurrency, resolveLanguage } from "./locale";

export function deviceDefaults() {
  const locale = getLocales()[0];
  return {
    language: resolveLanguage(locale?.languageCode),
    currency: resolveCurrency(locale?.currencyCode),
    timeZone: getCalendars()[0]?.timeZone ?? "UTC",
  };
}
