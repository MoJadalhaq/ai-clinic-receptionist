// The seed is the starting state of every backend, so its rules are tested here once.
// Today is frozen on Tuesday 8 December 2026, the date the evals will use.

import { describe, expect, it } from "vitest";
import { isReferenceCode } from "../worker/domain/reference-code.ts";
import { addDays, FRIDAY, weekdayOf } from "../worker/domain/dates.ts";
import { DEPARTMENTS, DOCTORS, SHIFTS } from "./clinic.ts";
import { buildClinicSeed, FIXED_APPOINTMENTS, hashToUnit, SEED_DAYS } from "./generate.ts";

const TODAY = "2026-12-08";
const seed = buildClinicSeed(TODAY);
const lastDay = addDays(TODAY, SEED_DAYS - 1);

function minutesOf(instant: string): number {
  const [hours, minutes] = instant.slice(11, 16).split(":").map(Number);
  return hours * 60 + minutes;
}

describe("slots", () => {
  it("cover the 14 days from today and none on a Friday", () => {
    const dates = new Set(seed.slots.map((slot) => slot.date));
    expect(Math.min(...[...dates].map((date) => Date.parse(date)))).toBe(Date.parse(TODAY));
    expect([...dates].every((date) => date >= TODAY && date <= lastDay)).toBe(true);
    expect([...dates].some((date) => weekdayOf(date) === FRIDAY)).toBe(false);
  });

  it("last as long as the department's appointment length", () => {
    for (const slot of seed.slots) {
      const doctor = DOCTORS.find((candidate) => candidate.id === slot.doctorId)!;
      const department = DEPARTMENTS.find((candidate) => candidate.code === doctor.department)!;
      expect(minutesOf(slot.end) - minutesOf(slot.start)).toBe(department.appointmentMinutes);
    }
  });

  it("sit inside a shift the doctor works that weekday", () => {
    for (const slot of seed.slots) {
      const doctor = DOCTORS.find((candidate) => candidate.id === slot.doctorId)!;
      const shifts = (doctor.shifts[weekdayOf(slot.date)] ?? []).map((name) => SHIFTS[name]);
      const inside = shifts.some(
        (shift) => slot.start.slice(11, 16) >= shift.start && slot.end.slice(11, 16) <= shift.end,
      );
      expect(inside, slot.id).toBe(true);
    }
  });

  it("are written as FHIR instants with the Riyadh offset", () => {
    expect(seed.slots[0]?.start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+03:00$/);
  });

  it("stay within the free-tier budget: about 2,000 slots, not tens of thousands", () => {
    expect(seed.slots.length).toBeGreaterThan(1500);
    expect(seed.slots.length).toBeLessThan(2600);
  });
});

describe("seed bookings", () => {
  it("book every busy slot exactly once, and only busy slots", () => {
    const bookedSlotIds = seed.appointments.map((appointment) => appointment.slotId);
    const busySlotIds = seed.slots.filter((slot) => slot.status === "busy").map((slot) => slot.id);
    expect(new Set(bookedSlotIds).size).toBe(bookedSlotIds.length);
    expect(bookedSlotIds.toSorted()).toEqual(busySlotIds.toSorted());
  });

  it("leave most of the clinic free", () => {
    const busyShare = seed.appointments.length / seed.slots.length;
    expect(busyShare).toBeGreaterThan(0.2);
    expect(busyShare).toBeLessThan(0.4);
  });

  it("make the female dermatologist nearly full this week", () => {
    const thisWeek = seed.slots.filter((slot) => slot.doctorId === "dr-derm-1" && slot.date < addDays(TODAY, 7));
    const busy = thisWeek.filter((slot) => slot.status === "busy").length;
    expect(busy / thisWeek.length).toBeGreaterThan(0.8);
    expect(busy).toBeLessThan(thisWeek.length); // nearly, not completely
  });

  it("use unique references shaped like SDC-7K2Q", () => {
    const references = seed.appointments.map((appointment) => appointment.reference);
    expect(new Set(references).size).toBe(references.length);
    expect(references.every(isReferenceCode)).toBe(true);
  });

  it("send only women to OB/GYN and only children to Pediatrics", () => {
    const patients = new Map(seed.patients.map((patient) => [patient.id, patient]));
    for (const appointment of seed.appointments) {
      const doctor = DOCTORS.find((candidate) => candidate.id === appointment.doctorId)!;
      const patient = patients.get(appointment.patientId)!;
      if (doctor.department === "obgyn") expect(patient.gender).toBe("female");
      if (doctor.department === "pediatrics") expect(patient.id).toMatch(/^pat-seed-kid-/);
    }
  });

  it("include the fixed appointments that the evals and docs rely on", () => {
    for (const fixed of FIXED_APPOINTMENTS) {
      const appointment = seed.appointments.find((candidate) => candidate.reference === fixed.reference);
      expect(appointment, fixed.reference).toMatchObject({ patientId: fixed.patient.id, doctorId: fixed.doctorId });
      expect(appointment!.slotId).toContain(fixed.time.replace(":", ""));
    }
  });

  it("give the limit-test patient exactly 2 future appointments", () => {
    expect(seed.appointments.filter((appointment) => appointment.patientId === "pat-seed-fatimah")).toHaveLength(2);
  });
});

describe("ids", () => {
  it("are valid FHIR ids that contain a letter (HAPI's ALPHANUMERIC client id rule)", () => {
    const ids = [
      ...seed.slots.map((slot) => slot.id),
      ...seed.patients.map((patient) => patient.id),
      ...seed.appointments.map((appointment) => appointment.id),
      ...DOCTORS.map((doctor) => doctor.id),
    ];
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z0-9\-.]{1,64}$/);
      expect(id).toMatch(/[A-Za-z]/);
    }
  });
});

describe("hashToUnit", () => {
  // Regression test: the first version used plain FNV-1a, which gave near-identical numbers for keys
  // that differ only at the end ("...-0800", "...-0815"), and the reference generator looped forever.
  const keys = Array.from({ length: 2000 }, (_, index) => `2026-12-08|slot-dr-gp-1-20261208-${index}`);
  const values = keys.map(hashToUnit);

  it("spreads keys that differ only in their last characters across [0, 1)", () => {
    const belowShare = values.filter((value) => value < 0.3).length / values.length;
    expect(belowShare).toBeGreaterThan(0.25);
    expect(belowShare).toBeLessThan(0.35);
  });

  it("gives neighbouring keys unrelated numbers", () => {
    const firstDigits = new Set(values.slice(0, 31).map((value) => Math.floor(value * 31)));
    expect(firstDigits.size).toBeGreaterThan(15);
  });
});

describe("repeatability", () => {
  it("builds the same clinic for the same day", () => {
    expect(buildClinicSeed(TODAY)).toEqual(seed);
  });

  it("builds a different calendar on another day", () => {
    const tomorrow = buildClinicSeed(addDays(TODAY, 1));
    const busyToday = seed.slots.filter((slot) => slot.status === "busy").map((slot) => slot.id);
    const busyTomorrow = new Set(tomorrow.slots.filter((slot) => slot.status === "busy").map((slot) => slot.id));
    const overlap = busyToday.filter((id) => busyTomorrow.has(id)).length;
    expect(overlap).toBeLessThan(busyToday.length * 0.6);
  });
});
