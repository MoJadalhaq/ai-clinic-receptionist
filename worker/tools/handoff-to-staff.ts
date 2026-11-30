import { isRecord, normalizeDigitsDeep } from "../../shared/text.ts";
import { HANDOFF_REASONS, URGENCIES } from "../../shared/types.ts";
import { normalizePhone } from "../domain/phone.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolResult } from "./tool-types.ts";

const MAX_SUMMARY_LENGTH = 600;
const MAX_DETAIL_LENGTH = 120;

/**
 * handoff_to_staff(reason, urgency, summary_en, summary_ar, patient_details?)
 *
 * Opens a ticket for the clinic team.
 *
 * Unlike the booking tools, this one forgives almost any mistake in its arguments.
 * A handoff is the safety net: it is called when a patient is upset, has a medical question,
 * or the assistant is out of its depth, and the worst outcome is for that request to bounce over
 * a formatting detail. So unknown values fall back to safe defaults, long text is cut, and only a
 * ticket with no summary at all is refused.
 */
export async function handoffToStaff(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const normalized = normalizeDigitsDeep(rawArgs);
  const args = isRecord(normalized) ? normalized : {};
  const details = isRecord(args.patient_details) ? args.patient_details : {};

  // If the model wrote the summary in one language only, staff still get that text in both fields.
  const summaryEn = cleanText(args.summary_en, MAX_SUMMARY_LENGTH) ?? cleanText(args.summary_ar, MAX_SUMMARY_LENGTH);
  const summaryAr = cleanText(args.summary_ar, MAX_SUMMARY_LENGTH) ?? cleanText(args.summary_en, MAX_SUMMARY_LENGTH);
  if (!summaryEn || !summaryAr) {
    return fail(
      "missing_summary",
      "Write one or two sentences saying what the patient needs, in summary_en (English) and summary_ar (Arabic), then call this tool again.",
    );
  }

  const phoneAsGiven = cleanText(details.phone, MAX_DETAIL_LENGTH);
  const ticket = await ctx.tickets.createTicket({
    sessionId: ctx.sessionId,
    reason: pickFrom(HANDOFF_REASONS, args.reason) ?? "other",
    urgency: pickFrom(URGENCIES, args.urgency) ?? "normal",
    summaryEn,
    summaryAr,
    patientName: cleanText(details.name, MAX_DETAIL_LENGTH),
    // A number that doesn't pass validation is kept as the patient gave it: staff can still read it.
    phone: phoneAsGiven ? (normalizePhone(phoneAsGiven) ?? phoneAsGiven) : null,
    appointmentReference: cleanText(details.appointment_reference, MAX_DETAIL_LENGTH),
    notes: null,
    language: ctx.language,
    createdAt: ctx.now.toISOString(),
  });

  return {
    ok: true,
    ticket: { id: ticket.id, reason: ticket.reason, urgency: ticket.urgency, status: ticket.status },
    note: "The clinic team has the request. Tell the patient a member of staff will follow up. Do not promise a specific time.",
  };
}

/** Trimmed text cut to a maximum length, or null when there is nothing usable. */
function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" ? null : text.slice(0, maxLength);
}

function pickFrom<T extends string>(allowed: readonly T[], value: unknown): T | null {
  return allowed.find((item) => item === value) ?? null;
}
