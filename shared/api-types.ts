// The /api contract between the browser and the Worker.

import type { DepartmentCode, Ticket } from "./types.ts";

/** One message in the conversation the browser keeps and sends back each time (the server stores no chat state). */
export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  /**
   * Assistant turns only: the tools called in that turn and what they returned.
   * Sent back so the model remembers what it offered ("Dr. Layla at 10:40 on Thursday").
   * Never shown to the patient.
   */
  toolCalls?: ToolCallSummary[];
}

export interface ToolCallSummary {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface ChatRequest {
  sessionId: string;
  message: string;
  history: ChatTurn[];
}

/** An appointment as the chat card shows it. The same object the tools return to the model. */
export interface AppointmentCard {
  reference: string;
  status: "booked" | "cancelled";
  doctor_id: string;
  doctor_name_en: string;
  doctor_name_ar: string;
  department: DepartmentCode;
  department_en: string;
  department_ar: string;
  /** Riyadh date 'YYYY-MM-DD', weekday names, and 'HH:MM' start and end times. */
  date: string;
  weekday_en: string;
  weekday_ar: string;
  time: string;
  end_time: string;
  patient_name: string;
  reason: string;
}

export interface TicketCard {
  id: number;
  reason: string;
  urgency: string;
  status: string;
}

/** Things that happened during the turn, shown as cards under the reply. */
export type ChatEvent =
  | { type: "appointment_booked"; appointment: AppointmentCard }
  | { type: "appointment_cancelled"; appointment: AppointmentCard }
  | { type: "appointment_rescheduled"; appointment: AppointmentCard }
  | { type: "ticket_created"; ticket: TicketCard };

/**
 * One FHIR call the receptionist made to the hospital system, as the integration log shows it:
 * patient names, phone numbers and visit reasons are masked, long search results shortened.
 */
export interface FhirCall {
  /** When the call started, UTC ISO. */
  at: string;
  /** "search Slot", "read Slot", "transaction: book"... */
  operation: string;
  method: string;
  /** Relative to the FHIR base URL, decoded: "Slot?schedule=Schedule/sched-dr-derm-1&status=free&...". */
  path: string;
  /** HTTP status; null when no answer came back. */
  status: number | null;
  durationMs: number;
  /** Pretty-printed JSON, masked. */
  requestBody: string | null;
  responseBody: string | null;
}

export interface ChatSuccess {
  ok: true;
  reply: string;
  events: ChatEvent[];
  toolCalls: ToolCallSummary[];
  /** The FHIR calls this turn made: the Behind-the-scenes drawer. */
  fhirCalls: FhirCall[];
}

export type ChatErrorCode =
  | "invalid_request"
  | "rate_limited" // this visitor sent too many messages in the last minute
  | "daily_limit" // this visitor used their messages for today
  | "demo_quota_used" // the whole demo used its budget for today
  | "model_busy" // Gemini is overloaded or out of quota
  | "not_configured"
  | "internal_error";

export interface ChatFailure {
  ok: false;
  error: ChatErrorCode;
  /** Present on 429s, so the UI can say "try again in a minute". */
  retryAfterSeconds?: number;
  problems?: string[];
}

export type ChatResponse = ChatSuccess | ChatFailure;

// ---- Staff dashboard (/api/staff) ----
// The dashboard is public in demo mode, so nothing here carries a full phone number or a chat
// session id: phones are masked and conversations are told apart by a short tag.

/** A FHIR call in the dashboard's log list (bodies are fetched one at a time when opened). */
export interface StaffFhirCall extends Omit<FhirCall, "requestBody" | "responseBody"> {
  id: number;
  /** A short tag for the chat it belongs to, e.g. "7F3A"; null outside a chat. */
  chat: string | null;
}

export interface StaffFhirCallDetail extends StaffFhirCall {
  requestBody: string | null;
  responseBody: string | null;
}

export interface StaffFhirStats {
  calls: number;
  /** Calls that failed on the server side (5xx) or got no answer. 4xx answers are the client's business. */
  errors: number;
  /** Median duration of all calls, ms. Null with no calls. */
  medianMs: number | null;
  /** Booking transactions that succeeded, and their median duration. */
  bookings: number;
  medianBookingMs: number | null;
}

export interface StaffTicket extends Omit<Ticket, "sessionId"> {
  /** Short tag of the chat it came from (matches StaffFhirCall.chat); null when not from a chat. */
  chat: string | null;
}

export interface StaffOverview {
  ok: true;
  /** Today in Riyadh, 'YYYY-MM-DD'. */
  today: string;
  /** Chat messages answered today (from the daily usage counter). */
  messagesToday: number;
  fhirToday: StaffFhirStats;
  /** Newest first, at most 100. */
  tickets: StaffTicket[];
  /** The latest FHIR calls, newest first. */
  calls: StaffFhirCall[];
}

/** One doctor's week, from the hospital system. */
export interface StaffDoctorWeek {
  id: string;
  nameEn: string;
  nameAr: string;
  department: DepartmentCode;
  /** One entry per day in StaffSchedule.days: how many slots are free and how many booked. */
  days: { free: number; busy: number }[];
  /** Booked appointments this week, soonest first. Patient names masked. */
  appointments: { reference: string; date: string; time: string; patient: string }[];
}

export interface StaffSchedule {
  ok: true;
  /** The 7 days shown, starting today: 'YYYY-MM-DD'. */
  days: string[];
  /** Which hospital system answered: "Seaside Demo HIS 1.0.0", "HAPI FHIR Server 8.12.0"... */
  hospitalSystem: string;
  doctors: StaffDoctorWeek[];
}

/** One message of the chat behind a ticket. */
export interface TranscriptMessage {
  role: "patient" | "assistant";
  /** Phone numbers are masked. */
  text: string;
  /** UTC, ISO 8601. */
  at: string;
  /** Tools the assistant used before this reply (names only: their arguments hold patient details). */
  tools: string[];
}

export interface TicketConversationSuccess {
  ok: true;
  messages: TranscriptMessage[];
  /** The FHIR calls made during that chat. */
  calls: StaffFhirCall[];
}

export interface FhirCallDetailSuccess {
  ok: true;
  call: StaffFhirCallDetail;
}

export interface ResolveTicketSuccess {
  ok: true;
  ticket: StaffTicket;
}

export interface ResetDemoSuccess {
  ok: true;
  today: string;
  /** What happened to the hospital system: rebuilt (the Demo HIS), or left alone (HAPI: use npm run hapi:reset). */
  hospitalSystem: "rebuilt" | "not_reset";
}

export type StaffErrorCode = "rate_limited" | "reset_limit" | "not_found" | "invalid_request" | "hospital_unavailable" | "internal_error";

export interface StaffFailure {
  ok: false;
  error: StaffErrorCode;
  retryAfterSeconds?: number;
}
