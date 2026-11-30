// When the clinic can be booked: closed Fridays, and a calendar that only reaches 14 days ahead.
// These rules are checked by the tools, in code, before anything is searched.

import { addDays, daysBetween, FRIDAY, weekdayOf } from "./dates.ts";

/**
 * How many days ahead, today included, the hospital system has slots. The demo seed creates
 * 14 days (seed/generate.ts, SEED_DAYS); a real hospital would publish its own horizon.
 */
export const BOOKING_HORIZON_DAYS = 14;

/** Saturday to Thursday, morning and evening shifts. Friday: closed. */
export function isClosedDay(date: string): boolean {
  return weekdayOf(date) === FRIDAY;
}

/** The date itself if the clinic is open that day, otherwise the next open day. */
export function nextOpenDay(date: string): string {
  return isClosedDay(date) ? addDays(date, 1) : date;
}

/** The last date anyone can book, counting today as day 1. */
export function lastBookableDay(today: string): string {
  return addDays(today, BOOKING_HORIZON_DAYS - 1);
}

export type DateRangeProblem = "from_in_past" | "to_before_from" | "beyond_calendar" | "friday_only";

/**
 * Checks a date range a patient asked for. Both dates must already be valid 'YYYY-MM-DD'.
 * A range that runs past the calendar is fine (the search simply stops at its end); one that
 * starts after it isn't. A range made only of Fridays can never have a free slot.
 */
export function findDateRangeProblem(from: string, to: string, today: string): DateRangeProblem | null {
  if (from < today) return "from_in_past";
  if (to < from) return "to_before_from";
  if (from > lastBookableDay(today)) return "beyond_calendar";
  const lastDay = to < lastBookableDay(today) ? to : lastBookableDay(today);
  const days = Array.from({ length: daysBetween(from, lastDay) + 1 }, (_, offset) => addDays(from, offset));
  if (days.every(isClosedDay)) return "friday_only";
  return null;
}
