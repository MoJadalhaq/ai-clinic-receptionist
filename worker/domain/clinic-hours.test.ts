import { describe, expect, it } from "vitest";
import { findDateRangeProblem, isClosedDay, lastBookableDay, nextOpenDay } from "./clinic-hours.ts";
import { isInPartOfDay, partOfDayIsOver } from "./parts-of-day.ts";

// Tuesday 8 December 2026; Friday is the 11th, and the calendar reaches the 21st.
const TODAY = "2026-12-08";

describe("open days", () => {
  it("closes on Fridays only", () => {
    expect(isClosedDay("2026-12-11")).toBe(true);
    expect(isClosedDay("2026-12-12")).toBe(false); // Saturday
    expect(isClosedDay("2026-12-10")).toBe(false); // Thursday
  });

  it("moves a Friday to the Saturday after it", () => {
    expect(nextOpenDay("2026-12-11")).toBe("2026-12-12");
    expect(nextOpenDay("2026-12-10")).toBe("2026-12-10");
  });

  it("lets patients book 14 days ahead, today included", () => {
    expect(lastBookableDay(TODAY)).toBe("2026-12-21");
  });
});

describe("findDateRangeProblem", () => {
  it("accepts a normal range, including today", () => {
    expect(findDateRangeProblem(TODAY, TODAY, TODAY)).toBeNull();
    expect(findDateRangeProblem("2026-12-13", "2026-12-19", TODAY)).toBeNull();
  });

  it("accepts a range with a Friday in it, as long as it has open days too", () => {
    expect(findDateRangeProblem("2026-12-10", "2026-12-12", TODAY)).toBeNull();
  });

  it("refuses a range made only of a Friday", () => {
    expect(findDateRangeProblem("2026-12-11", "2026-12-11", TODAY)).toBe("friday_only");
  });

  it("refuses past dates and back-to-front ranges", () => {
    expect(findDateRangeProblem("2026-12-07", "2026-12-09", TODAY)).toBe("from_in_past");
    expect(findDateRangeProblem("2026-12-10", "2026-12-09", TODAY)).toBe("to_before_from");
  });

  it("refuses a start past the calendar, but lets a range run past its end", () => {
    expect(findDateRangeProblem("2026-12-22", "2026-12-23", TODAY)).toBe("beyond_calendar");
    expect(findDateRangeProblem("2026-12-20", "2026-12-30", TODAY)).toBeNull();
  });
});

describe("parts of day", () => {
  it("puts a slot in a part of the day by its start time, end excluded", () => {
    expect(isInPartOfDay("08:00", "morning")).toBe(true);
    expect(isInPartOfDay("11:45", "morning")).toBe(true);
    expect(isInPartOfDay("12:00", "morning")).toBe(false);
    expect(isInPartOfDay("16:20", "afternoon")).toBe(true);
    expect(isInPartOfDay("18:00", "afternoon")).toBe(false);
  });

  it("keeps every part inside clinic hours: 'after work' starts at 17:00 and the evening ends at 22:00", () => {
    expect(isInPartOfDay("16:40", "after_work")).toBe(false);
    expect(isInPartOfDay("21:40", "evening")).toBe(true);
    expect(isInPartOfDay("22:00", "night")).toBe(false);
  });

  it("knows when a part of today is over", () => {
    expect(partOfDayIsOver("morning", "12:00")).toBe(true);
    expect(partOfDayIsOver("morning", "11:59")).toBe(false);
    expect(partOfDayIsOver("evening", "10:00")).toBe(false);
  });
});
