// The /api contract between the browser and the Worker.

import type { DepartmentCode } from "./types.ts";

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

export interface ChatSuccess {
  ok: true;
  reply: string;
  events: ChatEvent[];
  toolCalls: ToolCallSummary[];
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
