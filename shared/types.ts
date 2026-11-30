// Data shapes used by both the Worker and the browser.
// Field names are camelCase here; D1 columns are snake_case and are mapped where they are read.

/** Which language the patient is writing in. "mixed" = Arabic and English in the same conversation. */
export type Language = "ar" | "en" | "mixed";

export type Urgency = "low" | "normal" | "high";
export type TicketStatus = "open" | "resolved";

export const URGENCIES = ["low", "normal", "high"] as const satisfies readonly Urgency[];

/** Why a conversation was handed to a person. A fixed list so staff can filter and the evals can assert on it. */
export const HANDOFF_REASONS = [
  "emergency",
  "medical_question",
  "complaint",
  "insurance_approval",
  "request_human",
  "other",
] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export interface Ticket {
  id: number;
  /** Chat session that raised it; null when created by hand. */
  sessionId: string | null;
  reason: HandoffReason;
  urgency: Urgency;
  /** Short summaries in both languages, so any staff member can act without reading the chat. */
  summaryEn: string;
  summaryAr: string;
  patientName: string | null;
  phone: string | null;
  appointmentReference: string | null;
  /** Flags added by code, not the AI, e.g. "this phone number belongs to a different name". */
  notes: string | null;
  language: Language;
  status: TicketStatus;
  /** UTC, ISO 8601. */
  createdAt: string;
  resolvedAt: string | null;
}

/** The clinic's six departments, as codes in our local code system (fhir/codes.ts). */
export const DEPARTMENT_CODES = ["general-practice", "pediatrics", "dermatology", "dentistry", "obgyn", "ent"] as const;
export type DepartmentCode = (typeof DEPARTMENT_CODES)[number];

export type Gender = "female" | "male";
