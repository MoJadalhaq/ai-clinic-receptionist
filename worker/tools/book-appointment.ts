import { riyadhDateAndTime, riyadhToday } from "../domain/dates.ts";
import { sameName } from "../domain/names.ts";
import { maskPhone, normalizePhone } from "../domain/phone.ts";
import { generateReferenceCode } from "../domain/reference-code.ts";
import type { Doctor, PatientRecord } from "../scheduling/scheduling-system.ts";
import { ArgReader, invalidArguments } from "./args.ts";
import {
  invalidPhoneFailure,
  justGaveDetailsFailure,
  messageContainsPhone,
  notConfirmedFailure,
  readBackFailure,
  readBackProblem,
} from "./shared-failures.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolResult } from "./tool-types.ts";
import { alternatives, appointmentCard, groupByDoctor } from "./views.ts";

/** The demo's abuse limit: one phone number can hold at most this many upcoming appointments. */
export const MAX_UPCOMING_PER_PHONE = 2;
// About 900,000 references exist, so a clash is rare and one retry is almost always enough.
const MAX_REFERENCE_ATTEMPTS = 3;
const READ_BACK = "the doctor, the date and time, the patient's name, phone number and reason for the visit";

/**
 * book_appointment(slot_id, patient_name, phone, visit_reason, guest_confirmed)
 *
 * Books the slot in the hospital system and returns the reference. Every rule is checked again
 * here, even though find_free_slots ran earlier: the model may skip steps, and another patient
 * may have taken the slot in the meantime.
 */
export async function bookAppointment(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const args = new ArgReader(rawArgs);
  const slotId = args.string("slot_id", 80);
  const patientName = args.string("patient_name", 80);
  const rawPhone = args.string("phone", 30);
  const reason = args.string("visit_reason", 200);
  const confirmed = args.boolean("guest_confirmed");
  if (args.problems.length > 0) return invalidArguments(args.problems);

  // The model has to state that the patient said yes. Having to set this flag makes it stop and
  // read the details back first, instead of booking on the first mention of a time.
  if (!confirmed) return notConfirmedFailure(READ_BACK);
  const phone = normalizePhone(rawPhone);
  if (!phone) return invalidPhoneFailure();
  if (messageContainsPhone(ctx.latestPatientMessage, phone)) return justGaveDetailsFailure(READ_BACK);

  const slot = await ctx.scheduling.getSlot(slotId);
  if (!slot) return fail("slot_not_found", "There is no slot with that id. Call find_free_slots again and use a slot_id from its result.");
  const doctors = await ctx.scheduling.findDoctors({});
  const doctor = doctors.find((candidate) => candidate.id === slot.doctorId);
  if (!doctor) return fail("slot_not_found", "That slot belongs to no doctor this clinic can book. Call find_free_slots again.");
  if (Date.parse(slot.start) <= ctx.now.getTime()) {
    return fail("slot_in_past", "That slot has already started. Call find_free_slots again for a later time.");
  }
  const readBack = readBackProblem(ctx, slot.time, [endTime(slot.end)]);
  if (readBack) return readBackFailure(readBack, slot.time, READ_BACK);
  if (slot.status !== "free") return slotTaken(ctx, doctor, slot.slotId, slot.date, doctors);

  const patients = await ctx.scheduling.findPatientsByPhone(phone);
  const upcoming = await ctx.scheduling.countUpcomingAppointments(
    patients.map((record) => record.id),
    ctx.now,
  );
  if (upcoming >= MAX_UPCOMING_PER_PHONE) {
    return fail(
      "appointment_limit",
      `This phone number already has ${upcoming} upcoming appointments, the most this demo allows. Tell the patient. They can cancel or move one (find_appointment needs its reference and this phone number), or you can hand them to staff.`,
    );
  }

  // Reuse a patient record only when the name matches too. A different name on the same phone is a
  // new patient (a relative, often): never merge or overwrite, but tell staff so they can check.
  const existing = patients.find((record) => sameName(record.name, patientName));
  const sharesPhoneWithOthers = !existing && patients.length > 0;

  const reference = await unusedReference(ctx);
  const result = await ctx.scheduling.bookAppointment({
    slotId,
    patient: existing ? { kind: "existing", record: existing } : { kind: "new", name: patientName, phone },
    reference,
    reason,
  });
  if (result.status === "slot_not_found") {
    return fail("slot_not_found", "There is no slot with that id. Call find_free_slots again and use a slot_id from its result.");
  }
  if (result.status === "slot_taken") return slotTaken(ctx, doctor, slot.slotId, slot.date, doctors);

  if (sharesPhoneWithOthers) await flagSharedPhone(ctx, result.appointment.patient, patients, reference);

  return {
    ok: true,
    appointment: appointmentCard(result.appointment, doctor),
    note: "Booked in the hospital system. Give the patient the reference, the doctor, and the date and time. Ask them to arrive 15 minutes early; get_clinic_info with topic \"what_to_bring\" has the rest.",
  };
}

/** 'HH:MM' in Riyadh of a FHIR instant: a read-back may give the end time too ("9:20 to 9:40"). */
function endTime(instant: string): string {
  return riyadhDateAndTime(instant).time;
}

/** The slot went to someone else. Never claim success: offer the nearest alternatives instead. */
async function slotTaken(ctx: ToolContext, doctor: Doctor, slotId: string, date: string, doctors: Doctor[]): Promise<ToolResult> {
  const fromDate = date > riyadhToday(ctx.now) ? date : riyadhToday(ctx.now);
  const options = await alternatives(ctx.scheduling, { doctorId: doctor.id, department: doctor.department }, fromDate, ctx.now, slotId);
  return fail(
    "slot_taken",
    "Another patient booked this slot a moment ago. Nothing was booked. Apologise, and offer the alternatives below. Do not say the appointment is booked.",
    { alternatives: groupByDoctor(options, doctors) },
  );
}

/** A reference such as SDC-7K2Q that the hospital system doesn't know yet. */
async function unusedReference(ctx: ToolContext): Promise<string> {
  const newReference = ctx.newReferenceCode ?? generateReferenceCode;
  for (let attempt = 1; attempt <= MAX_REFERENCE_ATTEMPTS; attempt++) {
    const reference = newReference();
    if (!(await ctx.scheduling.findAppointmentByReference(reference))) return reference;
  }
  throw new Error(`No unused appointment reference after ${MAX_REFERENCE_ATTEMPTS} attempts`);
}

/** A low-urgency ticket telling staff that a new patient record shares its phone with other names. */
async function flagSharedPhone(ctx: ToolContext, created: PatientRecord, others: PatientRecord[], reference: string): Promise<void> {
  const masked = maskPhone(created.phone);
  const otherNames = others.map((record) => record.name).join(", ");
  await ctx.tickets.createTicket({
    sessionId: ctx.sessionId,
    reason: "other",
    urgency: "low",
    summaryEn: `New patient record for ${created.name} (appointment ${reference}). The phone number ${masked} already belongs to: ${otherNames}. Check whether it is the same person.`,
    summaryAr: `سجل مريض جديد باسم ${created.name} (الموعد ${reference}). رقم الجوال ${masked} مسجل مسبقاً باسم: ${otherNames}. يرجى التحقق إن كان نفس الشخص.`,
    patientName: created.name,
    phone: created.phone,
    appointmentReference: reference,
    notes: "phone_shared_with_different_name",
    language: ctx.language,
    createdAt: ctx.now.toISOString(),
  });
}
