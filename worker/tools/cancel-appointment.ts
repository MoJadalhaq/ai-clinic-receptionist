import { ArgReader, invalidArguments } from "./args.ts";
import { findOwnAppointment } from "./find-appointment.ts";
import { riyadhDateAndTime } from "../domain/dates.ts";
import { justGaveDetailsFailure, messageContainsPhone, notConfirmedFailure, readBackFailure, readBackProblem } from "./shared-failures.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolResult } from "./tool-types.ts";
import { appointmentCard } from "./views.ts";

const READ_BACK = "the appointment they want to cancel (doctor, date and time)";

/**
 * cancel_appointment(reference, phone, guest_confirmed)
 *
 * Cancels the appointment and frees its slot, in one step in the hospital system.
 */
export async function cancelAppointment(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const args = new ArgReader(rawArgs);
  const reference = args.string("reference", 20);
  const rawPhone = args.string("phone", 30);
  const confirmed = args.boolean("guest_confirmed");
  if (args.problems.length > 0) return invalidArguments(args.problems);

  const found = await findOwnAppointment(reference, rawPhone, ctx);
  if ("error" in found) return found;
  if (found.appointment.status === "cancelled") {
    return fail("already_cancelled", "This appointment is already cancelled. Tell the patient; nothing else to do.");
  }
  if (Date.parse(found.appointment.start) <= ctx.now.getTime()) {
    return fail("appointment_started", "This appointment has already started or passed, so it can't be cancelled here. Offer to hand the patient to staff.");
  }
  if (!confirmed) return notConfirmedFailure(READ_BACK);
  if (messageContainsPhone(ctx.latestPatientMessage, found.phone)) return justGaveDetailsFailure(READ_BACK);
  const readBack = readBackProblem(ctx, found.appointment.time, [riyadhDateAndTime(found.appointment.end).time]);
  if (readBack) return readBackFailure(readBack, found.appointment.time, READ_BACK);

  const result = await ctx.scheduling.cancelAppointment(found.appointment.id);
  if (result.status === "conflict") {
    return fail("conflict", "The appointment changed while it was being cancelled, and nothing was changed. Call cancel_appointment once more.");
  }
  if (result.status !== "cancelled") {
    return fail(result.status, "The appointment could not be cancelled. Call find_appointment to see its current state.");
  }
  return {
    ok: true,
    appointment: appointmentCard(result.appointment, found.doctor),
    note: "Cancelled in the hospital system, and the time is free for others. Tell the patient, and offer to book another time if they want one.",
  };
}
