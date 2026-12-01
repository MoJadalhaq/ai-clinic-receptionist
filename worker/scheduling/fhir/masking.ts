// What the integration log may show of a FHIR exchange.
//
// The log is the demo's showpiece: patients see their own FHIR calls in the chat's Behind-the-scenes
// drawer, and anyone can see every call on the public staff dashboard. So before anything is logged,
// patient details are masked: names, phone numbers, and the visit reason (health information).
// Doctors' names stay: they are public directory data.

import { maskPhone, maskPhonesInText } from "../../domain/phone.ts";

const MASK = "•••";
export const HIDDEN_REASON = "(visit reason hidden in the log)";

/** "Sara Al-Mutairi" → "S••• A•••", "نورة السبيعي" → "ن••• ا•••": enough to tell entries apart, not to identify anyone. */
export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${Array.from(word)[0]}${MASK}`)
    .join(" ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A reference to a patient, or to a resource created in the same transaction (in our bookings, the new Patient). */
function pointsAtPatient(reference: unknown): boolean {
  return typeof reference === "string" && (/(^|\/)Patient\//.test(reference) || reference.startsWith("urn:uuid:"));
}

/**
 * Fields that hold free text, where a phone number could turn up (in an error message, say).
 * Only these are searched for phone numbers: ids such as "slot-dr-derm-1-20261210-0900" also look
 * like long runs of digits, and must stay readable.
 */
const FREE_TEXT_FIELDS = new Set(["display", "text", "diagnostics", "valueString", "description", "comment"]);

/** A copy of any FHIR JSON with patient details masked. Works on single resources and on Bundles. */
export function maskFhir(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskFhir);
  if (!isRecord(value)) return value;

  const masked: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    masked[key] = typeof item === "string" && FREE_TEXT_FIELDS.has(key) ? maskPhonesInText(item) : maskFhir(item);
  }

  if (value.resourceType === "Patient") {
    if (Array.isArray(value.name)) {
      masked.name = value.name.map((name) => {
        const text = isRecord(name) ? [name.text, ...(Array.isArray(name.given) ? name.given : []), name.family].find((part) => typeof part === "string") : null;
        return { text: typeof text === "string" ? maskName(text) : MASK };
      });
    }
    if (Array.isArray(value.telecom)) {
      masked.telecom = value.telecom.map((contact) => (isRecord(contact) && typeof contact.value === "string" ? { ...contact, value: maskPhone(contact.value) } : contact));
    }
  }
  // { reference: "Patient/123", display: "Sara Al-Mutairi" }: the display is the patient's name.
  if ("reference" in value && typeof value.display === "string" && pointsAtPatient(value.reference)) {
    masked.display = maskName(value.display);
  }
  if (Array.isArray(value.reasonCode)) masked.reasonCode = [{ text: HIDDEN_REASON }];
  return masked;
}

/** A search Bundle can hold 100 slots; the log keeps the first few and says how many it left out. */
const ENTRIES_KEPT = 3;

export function shortenForLog(value: unknown): unknown {
  if (!isRecord(value) || value.resourceType !== "Bundle" || !Array.isArray(value.entry) || value.entry.length <= ENTRIES_KEPT) return value;
  return { ...value, entry: value.entry.slice(0, ENTRIES_KEPT), _log_note: `${value.entry.length - ENTRIES_KEPT} more entries not shown in this log` };
}

/** Longest body kept, in characters. Longer ones are cut, so one call can't fill the database. */
const MAX_BODY_CHARACTERS = 6000;

/** A request or response body as the log stores it: masked, shortened, pretty-printed. */
export function bodyForLog(text: string | null | undefined): string | null {
  if (!text) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // Not JSON (a proxy's error page, say): keep a short, masked excerpt.
    return maskPhonesInText(text).slice(0, 500);
  }
  const pretty = JSON.stringify(shortenForLog(maskFhir(json)), null, 2);
  return pretty.length <= MAX_BODY_CHARACTERS ? pretty : `${pretty.slice(0, MAX_BODY_CHARACTERS)}\n… (cut: ${pretty.length} characters in total)`;
}
