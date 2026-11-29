// Turning FHIR resources into the clinic's own objects (Doctor, PatientRecord, AppointmentDetails),
// and building the few resources the receptionist writes (a new Patient, a new Appointment).
//
// This is where "map local codes" from INTEGRATION.md happens: we find the department by its code
// in our department code system, never by assuming what the server named its resources.

import { APPOINTMENT_REFERENCE_SYSTEM, DEPARTMENT_SYSTEM, LANGUAGE_SYSTEM, TRANSLATION_EXTENSION } from "../../../fhir/codes.ts";
import type {
  Appointment,
  AppointmentParticipant,
  CodeableConcept,
  Patient,
  Practitioner,
  PractitionerRole,
  PrimitiveExtensions,
  Reference,
} from "../../../fhir/types.ts";
import { DEPARTMENT_CODES } from "../../../shared/types.ts";
import type { DepartmentCode } from "../../../shared/types.ts";
import { riyadhDateAndTime } from "../../domain/dates.ts";
import type { AppointmentDetails, Doctor, PatientRecord } from "../scheduling-system.ts";

/**
 * The id inside a reference: ("Schedule/sched-dr-derm-1", "Schedule") → "sched-dr-derm-1".
 * Also works for absolute references ("http://host/fhir/Schedule/x") and versioned ones
 * ("Slot/x/_history/2"), which servers are allowed to return. Null when it isn't that type.
 */
export function idFromReference(reference: string | undefined, type: string): string | null {
  const match = reference?.match(new RegExp(`(?:^|/)${type}/([^/]+)`));
  return match?.[1] ?? null;
}

/** The Arabic text from a translation extension (the `_name`, `_text`... next to a text field). */
export function arabicTranslation(extensions: PrimitiveExtensions | undefined): string | undefined {
  const translation = extensions?.extension?.find(
    (extension) =>
      extension.url === TRANSLATION_EXTENSION &&
      extension.extension?.some((part) => part.url === "lang" && part.valueCode === "ar"),
  );
  return translation?.extension?.find((part) => part.url === "content")?.valueString;
}

/** Our department code, found by its code system in any of the concepts. */
export function departmentFrom(concepts: CodeableConcept[] | undefined): DepartmentCode | null {
  for (const concept of concepts ?? []) {
    for (const coding of concept.coding ?? []) {
      const code = DEPARTMENT_CODES.find((candidate) => candidate === coding.code);
      if (coding.system === DEPARTMENT_SYSTEM && code) return code;
    }
  }
  return null;
}

/** A doctor from their Practitioner (the person) and PractitionerRole (the job). Null when the role isn't in one of our departments. */
export function toDoctor(practitioner: Practitioner, role: PractitionerRole): Doctor | null {
  const department = departmentFrom(role.specialty);
  if (!department || !practitioner.id) return null;
  const name = practitioner.name[0];
  const nameEn = name?.text ?? [name?.prefix?.join(" "), name?.given?.join(" "), name?.family].filter(Boolean).join(" ");
  return {
    id: practitioner.id,
    department,
    nameEn,
    nameAr: arabicTranslation(name?._text) ?? nameEn,
    gender: practitioner.gender === "female" ? "female" : "male",
    languages: (practitioner.communication ?? [])
      .flatMap((language) => language.coding ?? [])
      .filter((coding) => coding.system === LANGUAGE_SYSTEM)
      .map((coding) => coding.code),
  };
}

export function toPatientRecord(patient: Patient): PatientRecord {
  return {
    id: patient.id ?? "",
    name: patient.name[0]?.text ?? [patient.name[0]?.given?.join(" "), patient.name[0]?.family].filter(Boolean).join(" "),
    phone: patient.telecom?.find((contact) => contact.system === "phone")?.value ?? "",
  };
}

/**
 * The receptionist's view of an Appointment. Null for appointments it doesn't manage: one
 * without our reference, or in a state other than booked or cancelled (arrived, fulfilled...).
 */
export function toAppointmentDetails(appointment: Appointment, patient: Patient): AppointmentDetails | null {
  const reference = appointment.identifier?.find((identifier) => identifier.system === APPOINTMENT_REFERENCE_SYSTEM)?.value;
  const slotId = idFromReference(appointment.slot?.[0]?.reference, "Slot");
  const doctorId = appointment.participant.map((participant) => idFromReference(participant.actor.reference, "Practitioner")).find(Boolean);
  if (!appointment.id || !reference || !slotId || !doctorId || !appointment.start || !appointment.end) return null;
  if (appointment.status !== "booked" && appointment.status !== "cancelled") return null;
  return {
    id: appointment.id,
    reference,
    status: appointment.status,
    slotId,
    doctorId,
    start: appointment.start,
    end: appointment.end,
    ...riyadhDateAndTime(appointment.start),
    reason: appointment.reasonCode?.[0]?.text ?? "",
    patient: toPatientRecord(patient),
  };
}

// ---- Resources the receptionist writes ---------------------------------------------------------

export function newPatient(name: string, phone: string): Patient {
  return {
    resourceType: "Patient",
    active: true,
    name: [{ text: name }],
    telecom: [{ system: "phone", value: phone, use: "mobile" }],
  };
}

export interface NewAppointmentInput {
  reference: string;
  reason: string;
  slotId: string;
  start: string;
  end: string;
  /** "Patient/123", or the urn:uuid of a Patient created in the same transaction. */
  patientReference: Reference;
  doctor: Doctor;
  /** The department as the hospital codes it, copied from the doctor's PractitionerRole. */
  serviceType: CodeableConcept[];
  location?: Reference;
  now: Date;
}

export function newAppointment(input: NewAppointmentInput): Appointment {
  return {
    resourceType: "Appointment",
    identifier: [{ system: APPOINTMENT_REFERENCE_SYSTEM, value: input.reference }],
    status: "booked",
    serviceType: input.serviceType,
    reasonCode: [{ text: input.reason }],
    start: input.start,
    end: input.end,
    minutesDuration: minutesBetween(input.start, input.end),
    slot: [{ reference: `Slot/${input.slotId}` }],
    created: input.now.toISOString(),
    participant: participants(input.patientReference, input.doctor, input.location),
  };
}

/** The participants of an appointment: patient, doctor and (when known) the place. */
export function participants(patient: Reference, doctor: Doctor, location: Reference | undefined): AppointmentParticipant[] {
  return [
    { actor: patient, required: "required", status: "accepted" },
    { actor: { reference: `Practitioner/${doctor.id}`, display: doctor.nameEn }, required: "required", status: "accepted" },
    ...(location ? [{ actor: location, required: "required" as const, status: "accepted" as const }] : []),
  ];
}

export function minutesBetween(start: string, end: string): number {
  return Math.round((Date.parse(end) - Date.parse(start)) / 60_000);
}

/** A copy of a resource without `meta`, ready to PUT back: the server keeps versions, not us. */
export function withoutMeta<T extends { meta?: unknown }>(resource: T): Omit<T, "meta"> {
  const { meta: _ignored, ...rest } = resource;
  return rest;
}
