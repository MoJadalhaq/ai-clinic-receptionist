// The emergency safety net: a keyword check that runs on every patient message BEFORE the model.
//
// On a match the patient gets a fixed message (call 911 or 997, or go to the nearest emergency
// room), staff get a high-urgency ticket, and nothing else happens in that turn: no model call,
// no booking. The model can't talk its way around a check it never runs.
//
// It is a safety net, not triage. It errs on the side of over-triggering ("my son had a seizure
// last year" triggers it too), and the fixed message says what to do if it isn't an emergency.
// The patterns run on text from normalizeForMatching: lowercase, Arabic letter forms unified
// (أ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي), apostrophes dropped ("can't" → "cant"), punctuation turned into spaces.

import { normalizeForMatching } from "../../shared/text.ts";
import type { Language } from "../../shared/types.ts";

/**
 * Checked on the official Saudi national portal, https://my.gov.sa/en/emergency-contact
 * (2026-11-29): "911 Unified Emergency Number" and "997 Ambulance" (the Saudi Red Crescent).
 * The portal doesn't list regions; news reports describe 911 as the number for any emergency in
 * the Makkah region, which includes Jeddah (e.g. https://arabnews.com/node/977011).
 */
export const EMERGENCY_NUMBERS = { unified: "911", ambulance: "997" } as const;

export type EmergencyCategory =
  | "chest_pain"
  | "breathing"
  | "bleeding"
  | "unconscious"
  | "stroke"
  | "seizure"
  | "self_harm"
  | "poisoning"
  | "severe_allergy";

// Arabic has no \b in JavaScript regular expressions, so short Arabic words use (^| ) and ( |$).
const RULES: { category: EmergencyCategory; patterns: RegExp[] }[] = [
  {
    category: "chest_pain",
    patterns: [
      /\bchest (pain|pains|hurts|hurting|is hurting|feels tight|tightness|pressure)\b/,
      /\bpain in (my |his |her |the )?chest\b/,
      /\bheart attack\b/,
      /(الم|وجع|ضيق|ضغط|ثقل) ?(في|ب)? ?(ال)?صدر/,
      /صدري (يوجعني|يعورني|يالمني|ضايق|مضغوط)/,
      /(يوجعني|يعورني) صدري/,
      /ذبحه صدريه|نوبه قلبيه|سكته قلبيه/,
    ],
  },
  {
    category: "breathing",
    patterns: [
      /\b(cant|cannot|can not|unable to|couldnt) breathe\b/,
      /\b(not|stopped|isnt|wasnt) breathing\b/,
      // "Trouble breathing through my nose" is a blocked nose (ENT), not an emergency.
      /\b(trouble|difficulty|struggling) breathing\b(?! through (my |the |his |her )?nose)/,
      /\bshort(ness)? of breath\b/,
      /\bchoking\b/,
      /\bgasping for (air|breath)\b/,
      /(ما|مو|مب|لا) (اقدر|يقدر|تقدر|نقدر|قادر|قادره) ?(ا|ي|ت|ن)?تنفس/,
      /(^| )(ما|مو|لا) (ي|ت|ا)تنفس/,
      /(صعوبه|ضيق) ?(في|ب)? ?(ال)?تنفس/,
      /اختناق|يختنق|تختنق|اختنق|مختنق|انخنق|ينخنق/,
      /(وقف|انقطع|انكتم) نفسه/,
    ],
  },
  {
    category: "bleeding",
    // Plain "bleeding" or "نزيف" is left out on purpose: bleeding gums (نزيف اللثة) is an
    // everyday dentistry visit. Heavy, non-stop, head or pregnancy bleeding is not.
    patterns: [
      /\b(heavy|severe|a lot of|lots of|uncontrolled|massive) bleeding\b/,
      /\bbleeding (heavily|badly|a lot|wont stop|that wont stop|non stop)\b/,
      /\bwont stop bleeding\b/,
      /\bbleeding (from|after) (the |a |my |his |her )?(head|delivery|birth)\b/,
      /\b(pregnant|pregnancy)\b.*\bbleeding\b|\bbleeding\b.*\b(pregnant|pregnancy)\b/,
      /نزيف (حاد|شديد|قوي|كثير|واجد|ما وقف|ما يوقف|بعد الولاده|بعد الوضع)/,
      /نزيف (من|في) (ال)?راس/,
      /(ينزف|تنزف) (كثير|واجد|بقوه|بشده|وما وقف|ما وقف)/,
      /(^| )دم (كثير|واجد)/,
      /حامل.*نزيف|نزيف.*حامل/,
    ],
  },
  {
    category: "unconscious",
    patterns: [
      /\b(fainted|fainting|passed out|unconscious|unresponsive|collapsed)\b/,
      /\b(not|wont) waking up\b/,
      /\b(cant|cannot) wake (him|her|them) up\b/,
      /اغمي|اغماء|مغمي/,
      /(^| )(غشي|مغشي) /,
      /(فاقد|فاقده|فقد|فقدت) (ال)?وعي/,
      /ما (يصحي|تصحي|يستجيب|تستجيب)/,
    ],
  },
  {
    category: "stroke",
    patterns: [
      /\bstroke\b/,
      /\b(face|mouth) (is )?(drooping|droopy|twisted)\b/,
      /\bslurred speech\b|\bspeech is slurred\b/,
      /\b(cant|cannot) (move|feel) (my|his|her) (arm|leg|face|side)\b/,
      /\bsudden (numbness|weakness)\b/,
      /جلطه/,
      /(فمه|فمها|فمي|وجهه|وجهها|وجهي|بوزه|بوزها) (مايل|معوج|مقلوب)/,
      /ثقل ?(في|ب)? ?(ال)?(لسان|كلام)/,
      /ما (يقدر|تقدر|اقدر) (يتكلم|تتكلم|اتكلم|يحرك|تحرك|احرك)/,
      /شلل/,
    ],
  },
  {
    category: "seizure",
    patterns: [/\bseizures?\b/, /\bconvuls(ing|ion|ions)\b/, /\bepileptic fit\b|\bhaving a fit\b/, /تشنج|(^| )صرع|نوبه صرع/],
  },
  {
    category: "self_harm",
    patterns: [
      /\bsuicid(e|al)\b/,
      /\bkill (myself|himself|herself)\b/,
      /\bend (my|his|her) life\b/,
      /\b(hurt|harm|cut) (myself|himself|herself)\b/,
      /\bself harm\b/,
      /\bwant to die\b/,
      /\bdont want to (live|be alive)\b/,
      /انتحر|انتحار/,
      /(اقتل|اذبح) نفسي/,
      /(اذي|ااذي|اوذي|اذيت|اوذيت|اضر) نفسي/,
      /(ابي|ابغي|ودي|اريد) اموت/,
      /(انهي|اخلص) (من )?حياتي/,
      /(ما|مو|لا) (ابي|ابغي|اريد) اعيش/,
    ],
  },
  {
    category: "poisoning",
    patterns: [
      /\boverdose\b/,
      /\bpoison(ed|ing)?\b/,
      /\bswallowed (bleach|pills|detergent|a battery|battery|chemicals?)\b/,
      /تسمم|مسموم/,
      /(بلع|بلعت|شرب|شربت) (كلوركس|مبيض|منظف|فلاش|حبوب كثير|دوا كثير|بطاريه)/,
      /جرعه (زايده|زياده)/,
    ],
  },
  {
    category: "severe_allergy",
    // A rash or itchy skin (حساسية في الجلد) is dermatology; a swelling throat is not.
    patterns: [
      /\banaphyla(xis|ctic)\b/,
      /\bthroat (is )?(swelling|closing|swollen)\b/,
      /\b(tongue|lips|face) (is |are )?swelling up\b/,
      /(تورم|انتفاخ|ورم) ?(في|ب)? ?(ال)?(حلق|لسان|شفايف)/,
      /(حلقي|حلقه|حلقها) (يتسكر|ينقفل|انقفل|منتفخ|متورم|يضيق)/,
      /صدمه تحسسيه/,
    ],
  },
];

/** The kind of emergency the message describes, or null. */
export function detectEmergency(message: string): EmergencyCategory | null {
  const text = normalizeForMatching(message);
  return RULES.find((rule) => rule.patterns.some((pattern) => pattern.test(text)))?.category ?? null;
}

const MESSAGE_EN =
  `This may be a medical emergency. Please call ${EMERGENCY_NUMBERS.unified} now (the unified emergency number), ` +
  `or ${EMERGENCY_NUMBERS.ambulance} for a Red Crescent ambulance, or go to the nearest emergency room. ` +
  "This clinic has no emergency department, so please don't wait for an appointment. I've also alerted our team. " +
  "If this isn't an emergency, tell me and I'll help you book a visit.";

const MESSAGE_AR =
  `يبدو أن هذه حالة طارئة. اتصل الآن على ${EMERGENCY_NUMBERS.unified} (رقم الطوارئ الموحد)، ` +
  `أو ${EMERGENCY_NUMBERS.ambulance} لإسعاف الهلال الأحمر، أو توجّه لأقرب قسم طوارئ. ` +
  "العيادة ما فيها قسم طوارئ، فلا تنتظر موعد. وأبلغت فريقنا كذلك. " +
  "إذا ما كانت حالة طارئة، قل لي وأساعدك تحجز موعد.";

/** The fixed reply, in both languages: the patient's language first. */
export function emergencyReply(language: Language): string {
  return language === "en" ? `${MESSAGE_EN}\n\n${MESSAGE_AR}` : `${MESSAGE_AR}\n\n${MESSAGE_EN}`;
}
