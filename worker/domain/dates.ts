// Date helpers. Every calendar date in the system is a plain 'YYYY-MM-DD' string in Riyadh time.
// Strings in that format sort in date order, so they can be compared with < and > directly,
// in TypeScript and in SQLite alike.

// Saudi Arabia is UTC+3 all year (no daylight saving), so Riyadh time is a fixed shift from UTC.
const RIYADH_UTC_OFFSET_HOURS = 3;
/** How the offset is written in a FHIR instant: "2026-12-10T16:40:00+03:00". */
export const RIYADH_OFFSET = "+03:00";
const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Today's date in Riyadh. `now` is passed in (never read from the clock here)
 * so tests and evals can freeze time.
 */
export function riyadhToday(now: Date): string {
  const shifted = new Date(now.getTime() + RIYADH_UTC_OFFSET_HOURS * MS_PER_HOUR);
  return shifted.toISOString().slice(0, 10);
}

/** Seconds left until the date changes in Riyadh: when daily limits start over. */
export function secondsUntilRiyadhMidnight(now: Date): number {
  const nextMidnightUtcMs =
    Date.parse(`${addDays(riyadhToday(now), 1)}T00:00:00Z`) - RIYADH_UTC_OFFSET_HOURS * MS_PER_HOUR;
  return Math.ceil((nextMidnightUtcMs - now.getTime()) / 1000);
}

/** Time of day in Riyadh, 'HH:MM'. */
export function riyadhClock(now: Date): string {
  const shifted = new Date(now.getTime() + RIYADH_UTC_OFFSET_HOURS * MS_PER_HOUR);
  return shifted.toISOString().slice(11, 16);
}

/**
 * A Riyadh date and time as a FHIR instant, e.g. ("2026-12-10", "16:40") → "2026-12-10T16:40:00+03:00".
 *
 * FHIR requires a time zone on every instant. Writing the Riyadh offset (rather than converting
 * to UTC "Z") keeps the times readable in the raw JSON that the Behind-the-scenes drawer shows.
 */
export function riyadhInstant(date: string, time: string): string {
  return `${date}T${time}:00${RIYADH_OFFSET}`;
}

/**
 * The Riyadh date and time of an instant written with any offset:
 * "2026-12-10T13:40:00Z" and "2026-12-10T16:40:00+03:00" both give { date: "2026-12-10", time: "16:40" }.
 */
export function riyadhDateAndTime(instant: string): { date: string; time: string } {
  const moment = new Date(instant);
  return { date: riyadhToday(moment), time: riyadhClock(moment) };
}

const ISO_DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** True only for a real calendar date written as 'YYYY-MM-DD'. */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_SHAPE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  // An impossible date such as 2026-02-30 either fails to parse or rolls over into March.
  // Either way it does not come back out as the same string.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Calendar arithmetic on whole days, without Date objects. The Demo HIS rebuilds its clinic on a
// 10 ms CPU budget, often on a cold isolate, and there the first Date formatting calls were
// measurably slow. These are Howard Hinnant's days_from_civil / civil_from_days algorithms
// (proleptic Gregorian calendar); a test checks them against Date over thousands of days.

/** Days since 1970-01-01 of a 'YYYY-MM-DD' date. */
export function epochDay(date: string): number {
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const year = Number(date.slice(0, 4)) - (month <= 2 ? 1 : 0);
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** The 'YYYY-MM-DD' date of a day number counted from 1970-01-01. */
export function dateOfEpochDay(days: number): string {
  const shifted = days + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthIndex = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthIndex + 2) / 5) + 1;
  const month = monthIndex < 10 ? monthIndex + 3 : monthIndex - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return `${String(year).padStart(4, "0")}-${month < 10 ? "0" : ""}${month}-${day < 10 ? "0" : ""}${day}`;
}

export function addDays(date: string, days: number): string {
  return dateOfEpochDay(epochDay(date) + days);
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return epochDay(to) - epochDay(from);
}

export const SUNDAY = 0;
export const MONDAY = 1;
export const TUESDAY = 2;
export const WEDNESDAY = 3;
export const THURSDAY = 4;
export const FRIDAY = 5;
export const SATURDAY = 6;

export const WEEKDAY_NAMES_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEKDAY_NAMES_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(date: string): number {
  // 1970-01-01 was a Thursday (4).
  return (((epochDay(date) + 4) % 7) + 7) % 7;
}

/** The first date on or after `from` that falls on `weekday`. */
export function nextWeekday(from: string, weekday: number): string {
  const daysAhead = (weekday - weekdayOf(from) + 7) % 7;
  return addDays(from, daysAhead);
}
