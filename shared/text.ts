import type { Language } from "./types.ts";

const ARABIC_INDIC_ZERO = 0x0660; // ٠  (Arabic keyboards)
const EASTERN_ARABIC_INDIC_ZERO = 0x06f0; // ۰  (Persian and Urdu keyboards; they look almost the same)
const ANY_ARABIC_DIGIT = /[٠-٩۰-۹]/g;

/**
 * Turns Arabic-script digits into 0-9 and leaves everything else alone.
 * "٢٠٢٦-١١-١٣" becomes "2026-11-13".
 */
export function normalizeDigits(text: string): string {
  return text.replace(ANY_ARABIC_DIGIT, (digit) => {
    const code = digit.charCodeAt(0);
    const zero = code >= EASTERN_ARABIC_INDIC_ZERO ? EASTERN_ARABIC_INDIC_ZERO : ARABIC_INDIC_ZERO;
    return String(code - zero);
  });
}

/**
 * normalizeDigits for every string inside a JSON-like value.
 * Tool arguments arrive as nested objects, and a digit can hide in any field.
 */
export function normalizeDigitsDeep(value: unknown): unknown {
  if (typeof value === "string") return normalizeDigits(value);
  if (Array.isArray(value)) return value.map(normalizeDigitsDeep);
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizeDigitsDeep(item)]));
  }
  return value;
}

// Harakat (short vowel marks), shadda, sukun and the superscript alef change how a word is read
// aloud, not which word it is. Tatweel (ـ) only stretches letters.
const ARABIC_MARKS = /[ً-ْٰـ]/g;

/**
 * Text reduced to a form that's easy to compare: lowercase, Western digits, Arabic letter forms
 * that people use interchangeably unified (أ إ آ ٱ → ا, ى → ي, ة → ه, ؤ → و, ئ → ي), marks and
 * apostrophes removed ("can't" → "cant"), every other non-letter turned into a single space.
 * Used for keyword checks and name comparisons, never for text shown to anyone.
 */
export function normalizeForMatching(text: string): string {
  return normalizeDigits(text)
    .toLowerCase()
    .replace(ARABIC_MARKS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Letters only (hamza to yeh). Digits and punctuation are left out on purpose:
// "2 nights؟" should not count as Arabic just because of the question mark.
const ARABIC_LETTER = /[ء-ي]/;
const LATIN_LETTER = /[A-Za-z]/;

/**
 * Which language a piece of patient text is in.
 * Worked out in code, not asked from the model: it is cheap, repeatable and can't be talked out of the answer.
 */
export function detectLanguage(text: string): Language {
  const hasArabic = ARABIC_LETTER.test(text);
  const hasLatin = LATIN_LETTER.test(text);
  if (hasArabic && hasLatin) return "mixed";
  return hasArabic ? "ar" : "en";
}
