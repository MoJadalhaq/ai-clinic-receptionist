import { describe, expect, it } from "vitest";
import {
  addDays,
  dateOfEpochDay,
  daysBetween,
  epochDay,
  FRIDAY,
  isIsoDate,
  nextWeekday,
  riyadhDateAndTime,
  riyadhInstant,
  riyadhToday,
  THURSDAY,
  weekdayOf,
} from "./dates.ts";

describe("riyadhToday", () => {
  it("is three hours ahead of UTC, so the date changes at 21:00 UTC", () => {
    expect(riyadhToday(new Date("2026-11-11T20:59:59Z"))).toBe("2026-11-11");
    expect(riyadhToday(new Date("2026-11-11T21:00:00Z"))).toBe("2026-11-12");
  });

  it("rolls over the year correctly", () => {
    expect(riyadhToday(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
  });
});

describe("isIsoDate", () => {
  it("accepts real dates written as YYYY-MM-DD", () => {
    expect(isIsoDate("2026-11-13")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true); // leap year
  });

  it("rejects dates that do not exist", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-02-29")).toBe(false); // not a leap year
    expect(isIsoDate("2026-13-01")).toBe(false);
  });

  it("rejects other formats", () => {
    expect(isIsoDate("13/11/2026")).toBe(false);
    expect(isIsoDate("2026-1-5")).toBe(false);
    expect(isIsoDate("next Thursday")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });
});

describe("date arithmetic", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2026-11-29", 3)).toBe("2026-12-02");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-11-11", -11)).toBe("2026-10-31");
  });

  it("counts the days between two dates", () => {
    expect(daysBetween("2026-11-12", "2026-11-14")).toBe(2);
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-11-14", "2026-11-12")).toBe(-2);
  });

  it("knows the day of the week", () => {
    expect(weekdayOf("2026-11-12")).toBe(THURSDAY);
    expect(weekdayOf("2026-11-13")).toBe(FRIDAY);
  });

  it("agrees with Date on every day from 2023 to 2032 (the arithmetic uses no Date objects)", () => {
    const start = Date.UTC(2023, 0, 1);
    for (let day = 0; day < 3653; day++) {
      const moment = new Date(start + day * 86_400_000);
      const date = moment.toISOString().slice(0, 10);
      expect(epochDay(date)).toBe(Math.round(moment.getTime() / 86_400_000));
      expect(dateOfEpochDay(epochDay(date))).toBe(date);
      expect(weekdayOf(date)).toBe(moment.getUTCDay());
      expect(addDays(date, 1)).toBe(new Date(moment.getTime() + 86_400_000).toISOString().slice(0, 10));
      expect(addDays(date, -400)).toBe(new Date(moment.getTime() - 400 * 86_400_000).toISOString().slice(0, 10));
    }
  });
});

describe("nextWeekday", () => {
  it("finds the coming Thursday", () => {
    expect(nextWeekday("2026-11-11", THURSDAY)).toBe("2026-11-12"); // from a Wednesday
  });

  it("returns the same day when it already is that weekday", () => {
    expect(nextWeekday("2026-11-12", THURSDAY)).toBe("2026-11-12");
  });

  it("goes to next week when the weekday has just passed", () => {
    expect(nextWeekday("2026-11-13", THURSDAY)).toBe("2026-11-19"); // from a Friday
  });
});

describe("riyadhDateAndTime", () => {
  it("reads an instant in any offset as Riyadh date and time", () => {
    expect(riyadhDateAndTime("2026-12-10T16:40:00+03:00")).toEqual({ date: "2026-12-10", time: "16:40" });
    expect(riyadhDateAndTime("2026-12-10T13:40:00Z")).toEqual({ date: "2026-12-10", time: "16:40" });
  });

  it("moves late UTC evenings to the next Riyadh day", () => {
    expect(riyadhDateAndTime("2026-12-10T22:15:00Z")).toEqual({ date: "2026-12-11", time: "01:15" });
  });
});

describe("riyadhInstant", () => {
  it("writes a Riyadh date and time as a FHIR instant with the +03:00 offset", () => {
    expect(riyadhInstant("2026-12-10", "16:40")).toBe("2026-12-10T16:40:00+03:00");
  });

  it("is the same moment as the UTC time three hours earlier", () => {
    expect(Date.parse(riyadhInstant("2026-12-10", "02:00"))).toBe(Date.parse("2026-12-09T23:00:00Z"));
  });
});
