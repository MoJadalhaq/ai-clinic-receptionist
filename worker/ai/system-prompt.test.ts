import { describe, expect, it } from "vitest";
import { buildCalendar, buildSystemPrompt, resolvedDatePhrases } from "./system-prompt.ts";

describe("buildCalendar", () => {
  it("starts today, labels the first three days, names weekdays in both languages and marks Fridays closed", () => {
    const lines = buildCalendar("2026-12-08").split("\n");
    expect(lines).toHaveLength(15);
    expect(lines[0]).toBe("2026-12-08  Tuesday / الثلاثاء  (today / اليوم)");
    expect(lines[1]).toContain("(tomorrow / بكرة)");
    expect(lines[2]).toBe("2026-12-10  Thursday / الخميس  (day after tomorrow / بعد بكرة)");
    expect(lines[3]).toBe("2026-12-11  Friday / الجمعة  (clinic closed / العيادة مغلقة)");
  });
});

describe("resolvedDatePhrases", () => {
  const phrases = resolvedDatePhrases("2026-12-08"); // a Tuesday

  it("maps every weekday name to the first one after today, never today itself", () => {
    expect(phrases).toContain("Sunday / الأحد = 2026-12-13");
    expect(phrases).toContain("Tuesday / الثلاثاء = 2026-12-15");
  });

  it("knows the Saudi week runs Sunday to Saturday", () => {
    expect(phrases).toContain('"this week", "هالأسبوع", "هذا الأسبوع" = 2026-12-08 to 2026-12-12');
    expect(phrases).toContain('"next week", "الأسبوع الجاي", "الأسبوع القادم" = 2026-12-13 to 2026-12-19');
  });

  it("reads 'the weekend' as the Saturday, since the clinic is closed on Friday", () => {
    expect(phrases).toContain("Saturday 2026-12-12");
  });

  it("on a Saturday, this week is just today and next week starts tomorrow", () => {
    const saturday = resolvedDatePhrases("2026-12-12");
    expect(saturday).toContain("= 2026-12-12 to 2026-12-12");
    expect(saturday).toContain("= 2026-12-13 to 2026-12-19");
  });
});

describe("buildSystemPrompt", () => {
  const now = new Date("2026-12-08T07:00:00Z");

  it("tells the model which language to reply in, based on the patient's latest message", () => {
    expect(buildSystemPrompt(now, "en")).toContain("reply in English only");
    expect(buildSystemPrompt(now, "ar")).toContain("reply in Arabic");
    expect(buildSystemPrompt(now, "mixed")).toContain("keeping the English words");
  });

  it("includes the time in Riyadh, the booking horizon and the parts of the day", () => {
    const prompt = buildSystemPrompt(now, "en");
    expect(prompt).toContain("Tuesday 2026-12-08, 10:00");
    expect(prompt).toContain("booked up to 2026-12-21");
    expect(prompt).toContain('العصر، بعد العصر، afternoon → part_of_day "afternoon" (16:00 to 18:00)');
  });

  it("forbids medical advice and gives the emergency numbers", () => {
    const prompt = buildSystemPrompt(now, "en");
    expect(prompt).toContain("never recommend or name a medicine");
    expect(prompt).toContain("911");
    expect(prompt).toContain("997");
  });
});
