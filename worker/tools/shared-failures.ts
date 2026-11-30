// Failure results and checks used by more than one tool.
// Each `message` is written for the model: it says what went wrong and what to do about it.

import { normalizeDigits } from "../../shared/text.ts";
import { lastBookableDay } from "../domain/clinic-hours.ts";
import type { DateRangeProblem } from "../domain/clinic-hours.ts";
import { fail } from "./tool-types.ts";
import type { ToolFailure } from "./tool-types.ts";

export function invalidPhoneFailure(): ToolFailure {
  return fail(
    "invalid_phone",
    "That phone number is not valid. Ask the patient to give it again. A Saudi mobile has 10 digits and starts with 05; a number from another country needs its country code.",
  );
}

export function dateRangeFailure(problem: DateRangeProblem, today: string, extra: Record<string, unknown> = {}): ToolFailure {
  const messages: Record<DateRangeProblem, string> = {
    from_in_past: `from_date is before today. Today in Riyadh is ${today}. Work the date out again from the calendar in your instructions, or ask the patient which date they mean.`,
    to_before_from: "to_date is before from_date. For a single day, pass the same date in both, or leave to_date out.",
    beyond_calendar: `Appointments can be booked up to ${lastBookableDay(today)} (14 days ahead). Tell the patient, and offer a date up to then.`,
    friday_only: "The clinic is closed on Fridays. Tell the patient, and offer the next open times listed in next_open_options.",
  };
  return fail(problem, messages[problem], { today, ...extra });
}

/**
 * True when the patient's message contains this phone number in any common form (spaces, dashes,
 * Arabic digits, with or without the country code).
 *
 * Booking, cancelling and rescheduling all need `guest_confirmed`, which the model sets itself, so
 * on its own it proves nothing: in the hotel demo the model booked in the same message the guest
 * gave their number. If the number is in the message being answered, the patient has only just
 * given it, so the details can't have been read back yet.
 */
export function messageContainsPhone(message: string | undefined, normalizedPhone: string): boolean {
  if (!message) return false;
  const messageDigits = normalizeDigits(message).replace(/\D/g, "");
  const lastNineDigits = normalizedPhone.replace(/\D/g, "").slice(-9);
  return messageDigits.includes(lastNineDigits);
}

export function justGaveDetailsFailure(whatToReadBack: string): ToolFailure {
  return fail(
    "not_confirmed",
    `The patient has only just given these details. Read back ${whatToReadBack}, and wait for a clear yes in their next message before calling this tool again.`,
  );
}

export function notConfirmedFailure(whatToReadBack: string): ToolFailure {
  return fail(
    "not_confirmed",
    `Read back ${whatToReadBack} and wait for a clear yes. Then call this tool again with guest_confirmed set to true.`,
  );
}
