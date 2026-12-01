// Turns the demo clinic (seed/clinic.ts + seed/generate.ts) into FHIR R4 resources, and those into
// transaction Bundles that load them into a FHIR server (HAPI now, the Demo HIS in Phase 4).
//
// How the resources fit together:
//   Organization (the clinic) ← Location (its building)
//   HealthcareService (a department) → provided by the Organization
//   Practitioner (the doctor as a person) ← PractitionerRole (the doctor in a department, with hours)
//   Schedule (the doctor's calendar, actor = PractitionerRole) ← Slot (one bookable time box)
//   Appointment → Slot, Patient, Practitioner, Location

import {
  APPOINTMENT_REFERENCE_SYSTEM,
  DEPARTMENT_SYSTEM,
  LANGUAGE_NAMES,
  LANGUAGE_SYSTEM,
  PRACTICE_SETTING_CODES,
  TRANSLATION_EXTENSION,
} from "../fhir/codes.ts";
import type {
  Appointment,
  AvailableTime,
  Bundle,
  ClinicResource,
  CodeableConcept,
  DayOfWeek,
  HealthcareService,
  Location,
  Organization,
  Patient,
  Practitioner,
  PractitionerRole,
  PrimitiveExtensions,
  Reference,
  Schedule,
  Slot,
} from "../fhir/types.ts";
import { addDays, riyadhInstant } from "../worker/domain/dates.ts";
import { CLINIC, DEPARTMENTS, DOCTORS, doctorNameEn, findDepartment, SHIFTS } from "./clinic.ts";
import type { Department, Doctor, ShiftName } from "./clinic.ts";
import { SEED_DAYS } from "./generate.ts";
import type { ClinicSeed, SeedAppointment, SeedPatient, SeedSlot } from "./generate.ts";

// ---- Ids and references --------------------------------------------------------------------------
// Readable, client-assigned ids. HAPI accepts them because each one contains a letter.

export const roleId = (doctorId: string) => `role-${doctorId}`;
export const scheduleId = (doctorId: string) => `sched-${doctorId}`;

const ORGANIZATION: Reference = { reference: `Organization/${CLINIC.organizationId}` };
const LOCATION: Reference = { reference: `Location/${CLINIC.locationId}` };

// ---- Shared pieces -------------------------------------------------------------------------------

/**
 * The Arabic version of a text field, using FHIR's standard translation extension.
 * It goes in the field's underscore sibling: { name: "Dermatology", _name: arabic("الجلدية") }.
 */
export function arabic(text: string): PrimitiveExtensions {
  return {
    extension: [
      {
        url: TRANSLATION_EXTENSION,
        extension: [
          { url: "lang", valueCode: "ar" },
          { url: "content", valueString: text },
        ],
      },
    ],
  };
}

/** The department as a concept: our local code, plus the verified SNOMED CT code when one exists. */
export function departmentConcept(department: Department): CodeableConcept {
  const snomed = PRACTICE_SETTING_CODES[department.code];
  return {
    coding: [{ system: DEPARTMENT_SYSTEM, code: department.code, display: department.nameEn }, ...(snomed ? [snomed] : [])],
    text: department.nameEn,
  };
}

// ---- Resource builders ---------------------------------------------------------------------------

export function organization(): Organization {
  return {
    resourceType: "Organization",
    id: CLINIC.organizationId,
    active: true,
    name: CLINIC.nameEn,
    _name: arabic(CLINIC.nameAr),
    telecom: [{ system: "phone", value: CLINIC.phone, use: "work" }],
  };
}

export function location(): Location {
  return {
    resourceType: "Location",
    id: CLINIC.locationId,
    status: "active",
    name: CLINIC.nameEn,
    _name: arabic(CLINIC.nameAr),
    address: { text: "Fictional address, Jeddah", city: "Jeddah", country: "SA" },
    managingOrganization: ORGANIZATION,
  };
}

export function healthcareService(department: Department): HealthcareService {
  const snomed = PRACTICE_SETTING_CODES[department.code];
  return {
    resourceType: "HealthcareService",
    id: department.code,
    active: true,
    providedBy: ORGANIZATION,
    location: [LOCATION],
    name: department.nameEn,
    _name: arabic(department.nameAr),
    // `type` says what kind of service this is (our department code); `specialty` uses the
    // standard SNOMED CT practice-setting code that FHIR prefers, where one exists.
    type: [{ coding: [{ system: DEPARTMENT_SYSTEM, code: department.code, display: department.nameEn }] }],
    ...(snomed && { specialty: [{ coding: [snomed] }] }),
  };
}

export function practitioner(doctor: Doctor): Practitioner {
  return {
    resourceType: "Practitioner",
    id: doctor.id,
    active: true,
    name: [
      {
        use: "official",
        text: doctorNameEn(doctor),
        _text: arabic(doctor.nameAr),
        family: doctor.familyEn,
        given: [doctor.givenEn],
        prefix: ["Dr."],
      },
    ],
    gender: doctor.gender,
    communication: doctor.languages.map((code) => ({
      coding: [{ system: LANGUAGE_SYSTEM, code, display: LANGUAGE_NAMES[code] ?? code }],
    })),
  };
}

const FHIR_DAYS: DayOfWeek[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** The weekly timetable as FHIR availableTime entries: one per shift, listing the days it is worked. */
export function availableTimes(doctor: Doctor): AvailableTime[] {
  const shiftNames: ShiftName[] = ["morning", "evening"];
  return shiftNames.flatMap((shift) => {
    // Saturday first, the way a Saudi week is read.
    const days = [6, 0, 1, 2, 3, 4, 5].filter((weekday) => doctor.shifts[weekday]?.includes(shift));
    if (days.length === 0) return [];
    return [
      {
        daysOfWeek: days.map((weekday) => FHIR_DAYS[weekday]),
        availableStartTime: `${SHIFTS[shift].start}:00`,
        availableEndTime: `${SHIFTS[shift].end}:00`,
      },
    ];
  });
}

export function practitionerRole(doctor: Doctor): PractitionerRole {
  const department = findDepartment(doctor.department);
  return {
    resourceType: "PractitionerRole",
    id: roleId(doctor.id),
    active: true,
    practitioner: { reference: `Practitioner/${doctor.id}`, display: doctorNameEn(doctor) },
    organization: ORGANIZATION,
    location: [LOCATION],
    healthcareService: [{ reference: `HealthcareService/${department.code}`, display: department.nameEn }],
    specialty: [departmentConcept(department)],
    availableTime: availableTimes(doctor),
  };
}

export function schedule(doctor: Doctor, today: string): Schedule {
  return {
    resourceType: "Schedule",
    id: scheduleId(doctor.id),
    active: true,
    actor: [{ reference: `PractitionerRole/${roleId(doctor.id)}`, display: doctorNameEn(doctor) }],
    serviceType: [departmentConcept(findDepartment(doctor.department))],
    planningHorizon: { start: riyadhInstant(today, "00:00"), end: riyadhInstant(addDays(today, SEED_DAYS), "00:00") },
  };
}

export function slot(seedSlot: SeedSlot): Slot {
  return {
    resourceType: "Slot",
    id: seedSlot.id,
    schedule: { reference: `Schedule/${scheduleId(seedSlot.doctorId)}` },
    status: seedSlot.status,
    start: seedSlot.start,
    end: seedSlot.end,
  };
}

export function patient(seedPatient: SeedPatient): Patient {
  return {
    resourceType: "Patient",
    id: seedPatient.id,
    active: true,
    name: [{ text: seedPatient.name }],
    telecom: [{ system: "phone", value: seedPatient.phone, use: "mobile" }],
    gender: seedPatient.gender,
  };
}

/** The seed looked up by id, built once: the Demo HIS reseeds on a tight CPU budget. */
export interface SeedLookup {
  slots: Map<string, SeedSlot>;
  patients: Map<string, SeedPatient>;
  doctors: Map<string, Doctor>;
}

export function seedLookup(seed: ClinicSeed): SeedLookup {
  return {
    slots: new Map(seed.slots.map((entry) => [entry.id, entry])),
    patients: new Map(seed.patients.map((entry) => [entry.id, entry])),
    doctors: new Map(DOCTORS.map((entry) => [entry.id, entry])),
  };
}

export function appointment(seedAppointment: SeedAppointment, lookup: SeedLookup): Appointment {
  const bookedSlot = lookup.slots.get(seedAppointment.slotId);
  const bookedBy = lookup.patients.get(seedAppointment.patientId);
  const doctor = lookup.doctors.get(seedAppointment.doctorId);
  if (!bookedSlot || !bookedBy || !doctor) throw new Error(`Inconsistent seed appointment ${seedAppointment.id}`);
  const department = findDepartment(doctor.department);

  return {
    resourceType: "Appointment",
    id: seedAppointment.id,
    identifier: [{ system: APPOINTMENT_REFERENCE_SYSTEM, value: seedAppointment.reference }],
    status: "booked",
    serviceType: [departmentConcept(department)],
    reasonCode: [{ text: seedAppointment.reason }],
    start: bookedSlot.start,
    end: bookedSlot.end,
    minutesDuration: department.appointmentMinutes,
    slot: [{ reference: `Slot/${bookedSlot.id}` }],
    created: seedAppointment.created,
    participant: [
      { actor: { reference: `Patient/${bookedBy.id}`, display: bookedBy.name }, required: "required", status: "accepted" },
      { actor: { reference: `Practitioner/${doctor.id}`, display: doctorNameEn(doctor) }, required: "required", status: "accepted" },
      { actor: LOCATION, required: "required", status: "accepted" },
    ],
  };
}

// ---- The whole clinic ----------------------------------------------------------------------------

/**
 * Every resource of the demo clinic, in an order where each resource only points at resources
 * listed before it. Servers that check references on write (HAPI does) then accept them in batches.
 */
export function clinicResources(seed: ClinicSeed): ClinicResource[] {
  return clinicResourceSlice(seed, 0, clinicResourceCount(seed));
}

/** The clinic as consecutive runs of resources: how many, and how to build the i-th one. */
function clinicSections(seed: ClinicSeed): [count: number, build: (index: number) => ClinicResource][] {
  let lookup: SeedLookup | undefined;
  return [
    [1, () => organization()],
    [1, () => location()],
    [DEPARTMENTS.length, (index) => healthcareService(DEPARTMENTS[index]!)],
    [DOCTORS.length, (index) => practitioner(DOCTORS[index]!)],
    [DOCTORS.length, (index) => practitionerRole(DOCTORS[index]!)],
    [DOCTORS.length, (index) => schedule(DOCTORS[index]!, seed.today)],
    [seed.slots.length, (index) => slot(seed.slots[index]!)],
    [seed.patients.length, (index) => patient(seed.patients[index]!)],
    // The lookup is built only if this slice has appointments in it.
    [seed.appointments.length, (index) => appointment(seed.appointments[index]!, (lookup ??= seedLookup(seed)))],
  ];
}

/** How many resources `clinicResources` returns, without building any. */
export function clinicResourceCount(seed: ClinicSeed): number {
  return clinicSections(seed).reduce((total, [count]) => total + count, 0);
}

/** Where the Slots sit in `clinicResources`' order, as [from, to): they come after the directory. */
export function clinicSlotRange(seed: ClinicSeed): [from: number, to: number] {
  const from = 2 + DEPARTMENTS.length + 3 * DOCTORS.length;
  return [from, from + seed.slots.length];
}

/**
 * `clinicResources(seed).slice(from, to)`, building only those resources. Each part of a Demo HIS
 * reset writes one share of the clinic: building all ~3,000 objects to keep a third of them was a
 * large part of its CPU time on a cold isolate.
 */
export function clinicResourceSlice(seed: ClinicSeed, from: number, to: number): ClinicResource[] {
  const resources: ClinicResource[] = [];
  let first = 0;
  for (const [count, build] of clinicSections(seed)) {
    for (let index = Math.max(from - first, 0); index < Math.min(to - first, count); index++) resources.push(build(index));
    first += count;
  }
  return resources;
}

/**
 * Wraps resources in transaction Bundles of at most `maxEntries` each.
 *
 * Each entry is a PUT to the resource's own id ("update as create"): it creates the resource
 * with our readable id, or replaces it if it is already there, so loading twice is harmless.
 */
export function toTransactionBundles(resources: ClinicResource[], maxEntries = 250): Bundle<ClinicResource>[] {
  const bundles: Bundle<ClinicResource>[] = [];
  for (let start = 0; start < resources.length; start += maxEntries) {
    bundles.push({
      resourceType: "Bundle",
      type: "transaction",
      entry: resources.slice(start, start + maxEntries).map((resource) => ({
        resource,
        request: { method: "PUT", url: `${resource.resourceType}/${resource.id}` },
      })),
    });
  }
  return bundles;
}
