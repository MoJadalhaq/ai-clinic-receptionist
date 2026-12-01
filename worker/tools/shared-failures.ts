// Failure results and checks used by more than one tool.
// Each `message` is written for the model: it says what went wrong and what to do about it.

import { normalizeDigits } from "../../shared/text.ts";
import { lastBookableDay } from "../domain/clinic-hours.ts";
import type { DateRangeProblem } from "../domain/clinic-hours.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolFailure } from "./tool-types.ts";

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

/** The ways a clock time 'HH:MM' is written: "16:40" and "4:40", "09:00" and "9:00". */
function clockForms(time: string): Set<string> {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const mm = String(minutes).padStart(2, "0");
  return new Set([`${hours}:${mm}`, `${String(hours).padStart(2, "0")}:${mm}`, `${hours % 12 || 12}:${mm}`]);
}

/** Every clock time written in `text` ("4:40", "16:40", "٤:٤٠"), as 'H:MM' without a leading zero. */
function clockTimesIn(text: string): string[] {
  return [...normalizeDigits(text).matchAll(/(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])/g)].map((match) => `${Number(match[1])}:${match[2]}`);
}

/**
 * True when `text` mentions the clock time `time` ('HH:MM') as people write it: "16:40" or "4:40"
 * (with PM or مساءً around it), "09:00" or "9:00", in any digits. "19:00" doesn't count as "9:00".
 */
export function mentionsTime(text: string, time: string): boolean {
  const forms = clockForms(time);
  return clockTimesIn(text).some((found) => forms.has(found));
}

/**
 * Booking, cancelling and rescheduling act on the patient's yes to a read-back: the assistant's
 * previous message, naming that one appointment. So that message must mention the time the tool acts
 * on, and no other time except that appointment's own (its end, and for a move the old appointment's).
 *
 * Found by the evals. Asked "Is 16:40 free too?", the model moved an appointment to 16:40, a time it
 * had never read back; and when its previous message listed 16:00, 16:20 and 16:40, it took the
 * patient's pick from the list as the yes. Not checked outside a conversation (unit tests,
 * `npm run tool`), where there is no previous message.
 */
export function readBackProblem(ctx: ToolContext, time: string, alsoAllowed: string[] = []): "missing" | "several_times" | null {
  if (ctx.previousReply === undefined) return null;
  const found = clockTimesIn(ctx.previousReply);
  if (!found.some((written) => clockForms(time).has(written))) return "missing";
  const allowed = [time, ...alsoAllowed].map(clockForms);
  return found.every((written) => allowed.some((forms) => forms.has(written))) ? null : "several_times";
}

export function readBackFailure(problem: "missing" | "several_times", time: string, whatToReadBack: string): ToolFailure {
  const why =
    problem === "missing"
      ? `Your previous message did not read back ${time}, so the patient hasn't confirmed it yet.`
      : "Your previous message offered several times, so the patient's answer chose one but didn't confirm it.";
  return fail("not_confirmed", `${why} Read back ${whatToReadBack} for just that one appointment, and wait for a clear yes in their next message before calling this tool again.`);
}

export function notConfirmedFailure(whatToReadBack: string): ToolFailure {
  return fail(
    "not_confirmed",
    `Read back ${whatToReadBack} and wait for a clear yes. Then call this tool again with guest_confirmed set to true.`,
  );
}
