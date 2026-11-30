import type { UiLanguage } from "../i18n/strings.ts";

// Arabic dates in the Gregorian calendar with Western digits, matching what the assistant writes.
// (Plain "ar-SA" would default to the Hijri calendar and Arabic-Indic digits.)
const LOCALES: Record<UiLanguage, string> = { ar: "ar-SA-u-ca-gregory-nu-latn", en: "en-GB" };

/** '2026-12-10' becomes "Thu 10 Dec" or "الخميس 10 ديسمبر". */
export function formatDate(date: string, language: UiLanguage): string {
  const format = new Intl.DateTimeFormat(LOCALES[language], {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return format.format(new Date(`${date}T00:00:00Z`));
}
