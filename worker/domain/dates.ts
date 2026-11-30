// Date helpers. Every calendar date in the system is a plain 'YYYY-MM-DD' string in Riyadh time.
// Strings in that format sort in date order, so they can be compared with < and > directly,
// in TypeScript and in SQLite alike.

// Saudi Arabia is UTC+3 all year (no daylight saving), so Riyadh time is a fixed shift from UTC.
const RIYADH_UTC_OFFSET_HOURS = 3;
/** How the offset is written in a FHIR instant: "2026-12-10T16:40:00+03:00". */
export const RIYADH_OFFSET = "+03:00";
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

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

function toUtcMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

export function addDays(date: string, days: number): string {
  return new Date(toUtcMs(date) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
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
  return new Date(toUtcMs(date)).getUTCDay();
}

/** The first date on or after `from` that falls on `weekday`. */
export function nextWeekday(from: string, weekday: number): string {
  const daysAhead = (weekday - weekdayOf(from) + 7) % 7;
  return addDays(from, daysAhead);
}
