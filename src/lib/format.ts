import { SHIFTS } from "../../seed/clinic.ts";
import type { UiLanguage } from "../i18n/strings.ts";

/**
 * "08:00–13:00": a shift from the clinic's own data, the same data the hospital system is seeded from.
 * Word joiners (U+2060) around the dash keep the range on one line: phones otherwise wrap after it.
 */
export function shiftRange(shift: keyof typeof SHIFTS): string {
  return `${SHIFTS[shift].start}⁠–⁠${SHIFTS[shift].end}`;
}

// Arabic dates in the Gregorian calendar with Western digits, matching what the assistant writes.
// (Plain "ar-SA" would default to the Hijri calendar and Arabic-Indic digits.)
const LOCALES: Record<UiLanguage, string> = { ar: "ar-SA-u-ca-gregory-nu-latn", en: "en-GB" };

/** A UTC timestamp shown in clinic time: "10 Dec, 14:05" or "10 ديسمبر، 14:05". */
export function formatDateTime(iso: string, language: UiLanguage): string {
  return new Intl.DateTimeFormat(LOCALES[language], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Riyadh",
  }).format(new Date(iso));
}

/** Just the clinic time of a UTC timestamp: "14:05:09", for the log. */
export function formatClock(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "Asia/Riyadh" }).format(new Date(iso));
}

/** Column header for the schedule grid: "Thu" over "10", or "الخميس" over "10". */
export function formatDayHeader(date: string, language: UiLanguage): { weekday: string; day: string } {
  const at = new Date(`${date}T00:00:00Z`);
  return {
    weekday: new Intl.DateTimeFormat(LOCALES[language], { weekday: "short", timeZone: "UTC" }).format(at),
    day: new Intl.DateTimeFormat(LOCALES[language], { day: "numeric", timeZone: "UTC" }).format(at),
  };
}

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
