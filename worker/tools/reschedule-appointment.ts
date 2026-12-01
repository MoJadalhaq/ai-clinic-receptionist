import { riyadhDateAndTime, riyadhToday } from "../domain/dates.ts";
import { ArgReader, invalidArguments } from "./args.ts";
import { findOwnAppointment } from "./find-appointment.ts";
import { justGaveDetailsFailure, messageContainsPhone, notConfirmedFailure, readBackFailure, readBackProblem } from "./shared-failures.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolResult } from "./tool-types.ts";
import { alternatives, appointmentCard, groupByDoctor } from "./views.ts";

const READ_BACK = "the current appointment and the new one (doctor, date and time of each)";

/**
 * reschedule_appointment(reference, phone, new_slot_id, guest_confirmed)
 *
 * Moves the appointment to another free slot and frees the old one, in one step in the hospital
 * system. The reference stays the same. A move stays within the department: a different kind of
 * visit is a new booking.
 */
export async function rescheduleAppointment(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const args = new ArgReader(rawArgs);
  const reference = args.string("reference", 20);
  const rawPhone = args.string("phone", 30);
  const newSlotId = args.string("new_slot_id", 80);
  const confirmed = args.boolean("guest_confirmed");
  if (args.problems.length > 0) return invalidArguments(args.problems);

  const found = await findOwnAppointment(reference, rawPhone, ctx);
  if ("error" in found) return found;
  const { appointment, doctor } = found;
  if (appointment.status !== "booked") {
    return fail("not_booked", "This appointment is cancelled, so it can't be moved. Offer to book a new one.");
  }
  if (Date.parse(appointment.start) <= ctx.now.getTime()) {
    return fail("appointment_started", "This appointment has already started or passed, so it can't be moved here. Offer to hand the patient to staff.");
  }

  const newSlot = await ctx.scheduling.getSlot(newSlotId);
  if (!newSlot) return fail("slot_not_found", "There is no slot with that id. Call find_free_slots again and use a slot_id from its result.");
  const doctors = await ctx.scheduling.findDoctors({});
  const newDoctor = doctors.find((candidate) => candidate.id === newSlot.doctorId);
  if (!newDoctor || newDoctor.department !== doctor.department) {
    return fail(
      "different_department",
      "A move must stay in the same department. Search find_free_slots in this appointment's department, or, for a different kind of visit, book a new appointment and cancel this one.",
    );
  }
  if (Date.parse(newSlot.start) <= ctx.now.getTime()) {
    return fail("slot_in_past", "That slot has already started. Call find_free_slots again for a later time.");
  }
  if (!confirmed) return notConfirmedFailure(READ_BACK);
  if (messageContainsPhone(ctx.latestPatientMessage, found.phone)) return justGaveDetailsFailure(READ_BACK);
  // The read-back names the old appointment and the new time, so both may appear in it.
  const allowed = [riyadhDateAndTime(newSlot.end).time, appointment.time, riyadhDateAndTime(appointment.end).time];
  const readBack = readBackProblem(ctx, newSlot.time, allowed);
  if (readBack) return readBackFailure(readBack, newSlot.time, READ_BACK);

  const result = newSlot.status === "free" ? await ctx.scheduling.rescheduleAppointment(appointment.id, newSlotId) : ({ status: "slot_taken" } as const);
  if (result.status === "slot_taken") {
    const fromDate = newSlot.date > riyadhToday(ctx.now) ? newSlot.date : riyadhToday(ctx.now);
    const options = await alternatives(ctx.scheduling, { doctorId: newDoctor.id, department: newDoctor.department }, fromDate, ctx.now, newSlotId);
    return fail(
      "slot_taken",
      "Another patient booked that time a moment ago. The appointment was NOT moved: it is still at its old time. Apologise, and offer the alternatives below.",
      { alternatives: groupByDoctor(options, doctors) },
    );
  }
  if (result.status === "conflict") {
    return fail("conflict", "The appointment changed while it was being moved, and nothing was changed. Call reschedule_appointment once more.");
  }
  if (result.status !== "rescheduled") {
    return fail(result.status, "The appointment could not be moved. Call find_appointment to see its current state.");
  }
  return {
    ok: true,
    appointment: appointmentCard(result.appointment, newDoctor),
    previous: { date: appointment.date, time: appointment.time, doctor_id: doctor.id },
    note: "Moved in the hospital system; the old time is free for others. The reference is unchanged. Tell the patient the new doctor, date and time.",
  };
}
