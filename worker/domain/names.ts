// Comparing names the way people write them.
//
// The same name arrives in many shapes: "Al-Harbi", "al harbi", "ALHARBI"; "ليلى" and "ليلي";
// "إيمان" and "ايمان"; with or without "Dr." or "د.". These helpers reduce a name to a plain key,
// so comparisons ignore those differences. Used to filter doctors by name, and (Phase 3) to decide
// whether a patient record with the same phone number is the same person.
//
// Deliberately NOT handled: an Arabic and a Latin spelling of the same name ("سارة" vs "Sara").
// Transliteration is guesswork; the receptionist treats them as different people and flags it
// for staff instead (docs/PLAN.md, decision 15).

import { normalizeDigits } from "../../shared/text.ts";

// Harakat (short vowel marks), shadda, sukun and the superscript alef: they change how a name is
// read aloud, not who it belongs to. Tatweel (ـ) only stretches letters.
const ARABIC_MARKS = /[ً-ْٰـ]/g;
// Titles at the start of a name ("Dr.", "د.", "دكتور", "دكتورة"), as they look after the steps above:
// lowercase, dots gone, ة already turned into ه. Longest first, so "دكتوره" isn't read as "د" + "كتوره".
const TITLE = /^(دكتوره|دكتور|dr|د)\s+/;

/** Lowercase, Arabic letter forms unified, titles and punctuation removed, single spaces. */
export function normalizeName(name: string): string {
  return normalizeDigits(name)
    .toLowerCase()
    .replace(ARABIC_MARKS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(TITLE, "");
}

/** The name with every space removed too, so "Al Harbi", "Al-Harbi" and "Alharbi" all compare equal. */
export function nameKey(name: string): string {
  return normalizeName(name).replace(/\s+/g, "");
}

/** True when `query` appears inside `name`, ignoring spelling variants: "ليلى" matches "د. ليلى الحربي". */
export function nameContains(name: string, query: string): boolean {
  const queryKey = nameKey(query);
  return queryKey !== "" && nameKey(name).includes(queryKey);
}

/** True when two names are the same name, ignoring spelling variants. */
export function sameName(a: string, b: string): boolean {
  const key = nameKey(a);
  return key !== "" && key === nameKey(b);
}
