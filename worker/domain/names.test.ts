import { describe, expect, it } from "vitest";
import { nameContains, normalizeName, sameName } from "./names.ts";

describe("normalizeName", () => {
  it("lowercases, drops punctuation and titles, and keeps single spaces", () => {
    expect(normalizeName("Dr. Layla  Al-Harbi")).toBe("layla al harbi");
    expect(normalizeName("د. ليلى الحربي")).toBe("ليلي الحربي");
  });

  it("unifies Arabic letter forms that people use interchangeably", () => {
    expect(normalizeName("إيمان")).toBe(normalizeName("ايمان"));
    expect(normalizeName("فاطمة")).toBe(normalizeName("فاطمه"));
    expect(normalizeName("ليلى")).toBe(normalizeName("ليلي"));
  });

  it("ignores short-vowel marks and tatweel", () => {
    expect(normalizeName("مُحَمَّد")).toBe("محمد");
    expect(normalizeName("محـــمد")).toBe("محمد");
  });
});

describe("nameContains", () => {
  it("finds a doctor by part of the name, in either language and any spelling", () => {
    expect(nameContains("Dr. Layla Al-Harbi", "layla")).toBe(true);
    expect(nameContains("Dr. Layla Al-Harbi", "alharbi")).toBe(true);
    expect(nameContains("Dr. Layla Al-Harbi", "Al Harbi")).toBe(true);
    expect(nameContains("د. ليلى الحربي", "ليلي")).toBe(true);
    expect(nameContains("د. ليلى الحربي", "دكتورة ليلى")).toBe(true);
  });

  it("does not match other names, or an empty query", () => {
    expect(nameContains("Dr. Layla Al-Harbi", "Omar")).toBe(false);
    expect(nameContains("Dr. Layla Al-Harbi", "  ")).toBe(false);
  });
});

describe("sameName", () => {
  it("treats spelling variants of the same name as the same person", () => {
    expect(sameName("Sara Al-Mutairi", "sara almutairi")).toBe(true);
    expect(sameName("فاطمة الشهري", "فاطمه الشهري")).toBe(true);
  });

  it("treats a partial name, or an Arabic and a Latin spelling, as different", () => {
    expect(sameName("Sara Al-Mutairi", "Sara")).toBe(false);
    expect(sameName("Sara Al-Mutairi", "سارة المطيري")).toBe(false);
  });
});
