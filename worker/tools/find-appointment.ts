import { normalizeDigits } from "../../shared/text.ts";
import { normalizePhone } from "../domain/phone.ts";
import { isReferenceCode } from "../domain/reference-code.ts";
import type { AppointmentDetails, Doctor } from "../scheduling/scheduling-system.ts";
import { ArgReader, invalidArguments } from "./args.ts";
import { invalidPhoneFailure } from "./shared-failures.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolFailure, ToolResult } from "./tool-types.ts";
import { appointmentCard } from "./views.ts";

/**
 * find_appointment(reference, phone)
 *
 * Both must match the same appointment. A phone number alone reveals nothing, and neither does a
 * reference alone. (A real deployment would also verify the phone with a one-time code: INTEGRATION.md.)
 */
export async function findAppointment(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const args = new ArgReader(rawArgs);
  const reference = args.string("reference", 20);
  const phone = args.string("phone", 30);
  if (args.problems.length > 0) return invalidArguments(args.problems);

  const found = await findOwnAppointment(reference, phone, ctx);
  if ("error" in found) return found;
  return { ok: true, appointment: appointmentCard(found.appointment, found.doctor) };
}

/**
 * The appointment with this reference, if the phone number matches the one it was booked with.
 * Shared by find, cancel and reschedule, so all three check ownership the same way.
 */
export async function findOwnAppointment(
  rawReference: string,
  rawPhone: string,
  ctx: ToolContext,
): Promise<{ appointment: AppointmentDetails; doctor: Doctor; phone: string } | ToolFailure> {
  const reference = normalizeDigits(rawReference).trim().toUpperCase().replace(/\s+/g, "");
  if (!isReferenceCode(reference)) {
    return fail("invalid_reference", "Appointment references look like SDC-7K2Q: SDC, a dash, then 4 letters or digits. Ask the patient to check it.");
  }
  const phone = normalizePhone(rawPhone);
  if (!phone) return invalidPhoneFailure();

  const appointment = await ctx.scheduling.findAppointmentByReference(reference);
  // The same answer whether the reference or the phone is wrong: telling them apart would let
  // someone confirm that a reference exists, or guess whose it is.
  if (!appointment || appointment.patient.phone !== phone) {
    return fail(
      "no_match",
      "No appointment matches this reference together with this phone number. Ask the patient to check both. Don't say which one looks wrong, and don't guess any details.",
    );
  }
  const [doctor] = (await ctx.scheduling.findDoctors({})).filter((candidate) => candidate.id === appointment.doctorId);
  if (!doctor) throw new Error(`Appointment ${reference} has a doctor outside the directory`);
  return { appointment, doctor, phone };
}
