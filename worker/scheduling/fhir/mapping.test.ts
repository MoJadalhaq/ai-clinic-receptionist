// FHIR resources in, clinic objects out. The strongest check here is a round trip: the demo clinic
// turned into FHIR (seed/to-fhir.ts) and read back must give exactly what the in-memory system holds.

import { describe, expect, it } from "vitest";
import { APPOINTMENT_REFERENCE_SYSTEM, SNOMED_SYSTEM } from "../../../fhir/codes.ts";
import type { Appointment } from "../../../fhir/types.ts";
import { DEPARTMENTS, DOCTORS } from "../../../seed/clinic.ts";
import { buildClinicSeed } from "../../../seed/generate.ts";
import { appointment, healthcareService, patient, practitioner, practitionerRole, seedLookup } from "../../../seed/to-fhir.ts";
import { MemorySchedulingSystem } from "../memory-scheduling-system.ts";
import { arabicTranslation, idFromReference, newAppointment, toAppointmentDetails, toDoctor } from "./mapping.ts";

const seed = buildClinicSeed("2031-01-04");
const memory = new MemorySchedulingSystem(seed);

describe("idFromReference", () => {
  it("reads the id from relative, absolute and versioned references", () => {
    expect(idFromReference("Schedule/sched-dr-derm-1", "Schedule")).toBe("sched-dr-derm-1");
    expect(idFromReference("http://localhost:8080/fhir/Schedule/sched-dr-derm-1", "Schedule")).toBe("sched-dr-derm-1");
    expect(idFromReference("Appointment/123/_history/1", "Appointment")).toBe("123");
  });

  it("returns null for another type, or no reference", () => {
    expect(idFromReference("Patient/1", "Schedule")).toBeNull();
    expect(idFromReference(undefined, "Schedule")).toBeNull();
  });
});

describe("arabicTranslation", () => {
  it("reads the Arabic text from the translation extension", () => {
    const dermatology = healthcareService(DEPARTMENTS.find((department) => department.code === "dermatology")!);
    expect(arabicTranslation(dermatology._name)).toBe("الجلدية");
  });

  it("returns undefined when there is no Arabic translation", () => {
    expect(arabicTranslation(undefined)).toBeUndefined();
    expect(arabicTranslation({ extension: [] })).toBeUndefined();
  });
});

describe("toDoctor", () => {
  it("reads every demo doctor back exactly as the in-memory system has them", async () => {
    const expected = await memory.findDoctors({});
    expect(DOCTORS.map((doctor) => toDoctor(practitioner(doctor), practitionerRole(doctor)))).toEqual(expected);
  });

  it("returns null for a role in a department we don't know (no code from our department system)", () => {
    const doctor = DOCTORS[0]!;
    const role = { ...practitionerRole(doctor), specialty: [{ coding: [{ system: SNOMED_SYSTEM, code: "394814009" }] }] };
    expect(toDoctor(practitioner(doctor), role)).toBeNull();
  });
});

describe("toAppointmentDetails", () => {
  const lookup = seedLookup(seed);
  const sara = seed.appointments.find((candidate) => candidate.reference === "DFC-K7PX")!;
  const saraPatient = patient(seed.patients.find((candidate) => candidate.id === sara.patientId)!);

  it("reads a demo appointment back exactly as the in-memory system has it", async () => {
    expect(toAppointmentDetails(appointment(sara, lookup), saraPatient)).toEqual(await memory.findAppointmentByReference("DFC-K7PX"));
  });

  it("ignores appointments without our reference, or in states the receptionist doesn't manage", () => {
    const withoutReference: Appointment = { ...appointment(sara, lookup), identifier: [] };
    const fulfilled: Appointment = { ...appointment(sara, lookup), status: "fulfilled" };
    expect(toAppointmentDetails(withoutReference, saraPatient)).toBeNull();
    expect(toAppointmentDetails(fulfilled, saraPatient)).toBeNull();
  });
});

describe("newAppointment", () => {
  it("builds a booked Appointment with our reference, the slot, its length and the participants", () => {
    const doctor = { id: "dr-derm-1", department: "dermatology" as const, nameEn: "Dr. Layla Al-Harbi", nameAr: "", gender: "female" as const, languages: [] };
    const built = newAppointment({
      reference: "DFC-7K2Q",
      reason: "Itchy skin",
      slotId: "slot-1",
      start: "2031-01-06T09:00:00+03:00",
      end: "2031-01-06T09:20:00+03:00",
      patientReference: { reference: "urn:uuid:abc", display: "New Patient" },
      doctor,
      serviceType: [{ text: "Dermatology" }],
      location: { reference: "Location/family-clinic-jeddah" },
      now: new Date("2031-01-04T06:00:00Z"),
    });

    expect(built).toMatchObject({
      resourceType: "Appointment",
      identifier: [{ system: APPOINTMENT_REFERENCE_SYSTEM, value: "DFC-7K2Q" }],
      status: "booked",
      reasonCode: [{ text: "Itchy skin" }],
      minutesDuration: 20,
      slot: [{ reference: "Slot/slot-1" }],
      created: "2031-01-04T06:00:00.000Z",
    });
    expect(built.participant.map((participant) => participant.actor.reference)).toEqual([
      "urn:uuid:abc",
      "Practitioner/dr-derm-1",
      "Location/family-clinic-jeddah",
    ]);
  });
});
