// "الصبح", "العصر", "after work"...: the words patients use for a time of day, mapped to time
// ranges inside clinic hours (docs/PLAN.md, decision 13).
//
// Split of work: the model recognises the words (language is its strength) and passes one of these
// names to find_free_slots; code owns the times, so "العصر" means the same thing on every request.

export const PARTS_OF_DAY = ["morning", "midday", "afternoon", "sunset", "night", "evening", "after_work"] as const;
export type PartOfDay = (typeof PARTS_OF_DAY)[number];

interface TimeRange {
  /** 'HH:MM', Riyadh time. A slot belongs to the range when it starts at or after `start` and before `end`. */
  start: string;
  end: string;
  /** What patients say, for the system prompt. */
  words: string;
}

/**
 * Clinic hours are 08:00–13:00 and 16:00–22:00 (seed/clinic.ts), so every range is clipped to them:
 * "afternoon" is when the evening shift starts, not 13:00, when the clinic is closed.
 */
export const PART_OF_DAY_RANGES: Record<PartOfDay, TimeRange> = {
  morning: { start: "08:00", end: "12:00", words: "الصبح، الصباح، الضحى، morning" },
  midday: { start: "12:00", end: "13:00", words: "الظهر، noon, midday" },
  afternoon: { start: "16:00", end: "18:00", words: "العصر، بعد العصر، afternoon" },
  // Maghrib moves with the sun through the year; a fixed range keeps the answer predictable.
  sunset: { start: "17:30", end: "19:30", words: "المغرب، بعد المغرب" },
  night: { start: "19:30", end: "22:00", words: "بالليل، الليل، العشا، late evening, night" },
  evening: { start: "16:00", end: "22:00", words: "المسا، المساء، الفترة المسائية، evening" },
  after_work: { start: "17:00", end: "22:00", words: "بعد الدوام، after work" },
};

/** True when a slot starting at `time` ('HH:MM') falls in that part of the day. */
export function isInPartOfDay(time: string, part: PartOfDay): boolean {
  const range = PART_OF_DAY_RANGES[part];
  return time >= range.start && time < range.end;
}

/** True when that part of today is already over at `clock` ('HH:MM'). */
export function partOfDayIsOver(part: PartOfDay, clock: string): boolean {
  return clock >= PART_OF_DAY_RANGES[part].end;
}
