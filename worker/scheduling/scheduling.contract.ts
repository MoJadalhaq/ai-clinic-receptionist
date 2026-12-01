// One set of tests that every SchedulingSystem must pass.
//
// It runs against MemorySchedulingSystem (memory-scheduling-system.test.ts), against HAPI FHIR
// (test/hapi/hapi-contract.test.ts), and from Phase 4 against the Demo HIS. Passing the same suite
// is what lets us say "pointing the receptionist at another FHIR server is a config change".
//
// Every backend starts from the full demo clinic, dated Saturday 4 January 2031, so the expected
// results don't depend on today's date. Tests that write take slots no other test touches
// (freshFreeSlot), so they can share one loaded clinic and run in any order.

import { beforeAll, describe, expect, it } from "vitest";
import { buildClinicSeed } from "../../seed/generate.ts";
import type { ClinicSeed, SeedSlot } from "../../seed/generate.ts";
import { addDays, riyadhDateAndTime, riyadhInstant } from "../domain/dates.ts";
import type { BookingRequest, FreeSlot, SchedulingSystem } from "./scheduling-system.ts";

export const CONTRACT_TODAY = "2031-01-04"; // a Saturday: the clinic is open
const NOW = new Date("2031-01-04T06:00:00Z"); // 09:00 in Riyadh
const FRIDAY = "2031-01-10";

export interface ContractBackend {
  name: string;
  /** Wipes the backend, loads this seed into it, and returns a SchedulingSystem talking to it. */
  load(seed: ClinicSeed): Promise<SchedulingSystem>;
}

export function describeSchedulingContract(backend: ContractBackend): void {
  describe(`${backend.name}: scheduling contract`, () => {
    const seed = buildClinicSeed(CONTRACT_TODAY);
    let system: SchedulingSystem;

    beforeAll(async () => {
      system = await backend.load(seed);
    }, 180_000);

    // ---- Helpers ----------------------------------------------------------------------------------

    const usedSlots = new Set<string>();
    /** A slot that is free in the seed and that no other test has used yet. */
    function freshFreeSlot(doctorId: string): SeedSlot {
      const slot = seed.slots.find((candidate) => candidate.doctorId === doctorId && candidate.status === "free" && !usedSlots.has(candidate.id));
      if (!slot) throw new Error(`No unused free slot left for ${doctorId}`);
      usedSlots.add(slot.id);
      return slot;
    }

    const busySlot = (doctorId: string) => seed.slots.find((slot) => slot.doctorId === doctorId && slot.status === "busy")!;

    function asFreeSlot(slot: SeedSlot): FreeSlot {
      return { slotId: slot.id, doctorId: slot.doctorId, start: slot.start, end: slot.end, ...riyadhDateAndTime(slot.start) };
    }

    /** The seed's free slots matching `keep`, nearest first, as findFreeSlots should return them. */
    function expectedFreeSlots(keep: (slot: SeedSlot) => boolean): FreeSlot[] {
      return seed.slots
        .filter((slot) => slot.status === "free" && keep(slot))
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
        .map(asFreeSlot);
    }

    const wholeDay = (date: string) => ({ from: riyadhInstant(date, "00:00"), to: riyadhInstant(addDays(date, 1), "00:00") });

    // References with a 0 or 1 in them: the seed never makes those, so they can't clash with it.
    let referenceCount = 0;
    const testReference = () => `SDC-1${String(++referenceCount).padStart(3, "0")}`;
    let phoneCount = 0;
    const testPhone = () => `+9665000090${String(++phoneCount).padStart(2, "0")}`;

    function newPatientBooking(slotId: string, name = "Contract Test Patient"): BookingRequest {
      return { slotId, patient: { kind: "new", name, phone: testPhone() }, reference: testReference(), reason: "Contract test visit" };
    }

    const sortedIds = (items: { id: string }[]) => items.map((item) => item.id).sort();

    // ---- Doctors ----------------------------------------------------------------------------------

    describe("findDoctors", () => {
      it("lists every doctor with both names, gender, department and languages", async () => {
        const doctors = await system.findDoctors({});
        expect(doctors).toHaveLength(12);
        expect(doctors.find((doctor) => doctor.id === "dr-derm-1")).toEqual({
          id: "dr-derm-1",
          department: "dermatology",
          nameEn: "Dr. Layla Al-Harbi",
          nameAr: "د. ليلى الحربي",
          gender: "female",
          languages: ["ar", "en"],
        });
      });

      it("filters by department, and combines filters", async () => {
        expect(sortedIds(await system.findDoctors({ department: "dermatology" }))).toEqual(["dr-derm-1", "dr-derm-2"]);
        expect(sortedIds(await system.findDoctors({ department: "dermatology", gender: "female" }))).toEqual(["dr-derm-1"]);
      });

      it("filters by a language the doctor speaks", async () => {
        expect(sortedIds(await system.findDoctors({ language: "ur" }))).toEqual(["dr-dent-2", "dr-gp-3"]);
      });

      it("finds a doctor by part of the name, in English or Arabic", async () => {
        for (const name of ["layla", "ليلى", "Al Harbi"]) {
          expect(sortedIds(await system.findDoctors({ name })), name).toEqual(["dr-derm-1"]);
        }
      });

      it("returns nothing when no doctor matches", async () => {
        expect(await system.findDoctors({ department: "pediatrics", language: "tl" })).toEqual([]);
      });
    });

    // ---- Free slots --------------------------------------------------------------------------------

    describe("findFreeSlots", () => {
      it("lists one doctor's free slots for a day, nearest first", async () => {
        const sunday = addDays(CONTRACT_TODAY, 1);
        const slots = await system.findFreeSlots({ doctorId: "dr-peds-2", ...wholeDay(sunday) });
        expect(slots.length).toBeGreaterThan(3);
        expect(slots).toEqual(expectedFreeSlots((slot) => slot.doctorId === "dr-peds-2" && slot.date === sunday));
      });

      it("lists a department's free slots across its doctors", async () => {
        const monday = addDays(CONTRACT_TODAY, 2);
        const slots = await system.findFreeSlots({ department: "dermatology", ...wholeDay(monday) });
        expect(new Set(slots.map((slot) => slot.doctorId))).toEqual(new Set(["dr-derm-1", "dr-derm-2"]));
        expect(slots).toEqual(
          expectedFreeSlots((slot) => (slot.doctorId === "dr-derm-1" || slot.doctorId === "dr-derm-2") && slot.date === monday),
        );
      });

      it("keeps to the window: a slot starting at `from` is in, one starting at `to` is out", async () => {
        const [first] = expectedFreeSlots((slot) => slot.doctorId === "dr-peds-2" && slot.date === addDays(CONTRACT_TODAY, 3));
        const slots = await system.findFreeSlots({ doctorId: "dr-peds-2", from: first!.start, to: first!.end });
        expect(slots).toEqual([first]);
      });

      it("returns at most `limit` slots, the nearest ones", async () => {
        const week = { from: riyadhInstant(CONTRACT_TODAY, "00:00"), to: riyadhInstant(addDays(CONTRACT_TODAY, 7), "00:00") };
        const slots = await system.findFreeSlots({ department: "general-practice", ...week, limit: 5 });
        const all = expectedFreeSlots(
          (slot) => slot.doctorId.startsWith("dr-gp-") && Date.parse(slot.start) >= Date.parse(week.from) && Date.parse(slot.start) < Date.parse(week.to),
        );
        expect(slots).toEqual(all.slice(0, 5));
      });

      it("returns nothing on a Friday, when the clinic is closed", async () => {
        expect(await system.findFreeSlots({ ...wholeDay(FRIDAY) })).toEqual([]);
      });
    });

    describe("getSlot", () => {
      it("describes a free slot and a busy one", async () => {
        const free = seed.slots.find((slot) => slot.doctorId === "dr-ent-1" && slot.status === "free")!;
        expect(await system.getSlot(free.id)).toEqual({ ...asFreeSlot(free), status: "free" });
        const busy = busySlot("dr-ent-1");
        expect(await system.getSlot(busy.id)).toEqual({ ...asFreeSlot(busy), status: "busy" });
      });

      it("returns null for a slot that doesn't exist", async () => {
        expect(await system.getSlot("slot-that-does-not-exist")).toBeNull();
      });
    });

    // ---- Patients and appointments ------------------------------------------------------------

    describe("findPatientsByPhone", () => {
      it("finds the patient records with that phone number", async () => {
        expect(await system.findPatientsByPhone("+966500000123")).toEqual([{ id: "pat-seed-sara", name: "Sara Al-Mutairi", phone: "+966500000123" }]);
      });

      it("returns nothing for an unknown number", async () => {
        expect(await system.findPatientsByPhone("+966500009999")).toEqual([]);
      });
    });

    describe("findAppointmentByReference", () => {
      it("finds an appointment with its doctor, time in Riyadh, reason and patient", async () => {
        const seeded = seed.appointments.find((appointment) => appointment.reference === "SDC-K7PX")!;
        const slot = seed.slots.find((candidate) => candidate.id === seeded.slotId)!;
        expect(await system.findAppointmentByReference("SDC-K7PX")).toMatchObject({
          reference: "SDC-K7PX",
          status: "booked",
          slotId: slot.id,
          doctorId: "dr-derm-2",
          start: slot.start,
          end: slot.end,
          date: slot.date,
          time: "17:00",
          reason: "Skin rash on both arms",
          patient: { id: "pat-seed-sara", name: "Sara Al-Mutairi", phone: "+966500000123" },
        });
      });

      it("returns null for an unknown reference", async () => {
        expect(await system.findAppointmentByReference("SDC-ZZZZ")).toBeNull();
      });
    });

    describe("countUpcomingAppointments", () => {
      it("counts a patient's booked appointments from now on", async () => {
        expect(await system.countUpcomingAppointments(["pat-seed-fatimah"], NOW)).toBe(2);
      });

      it("leaves out appointments that started before `now`", async () => {
        const first = seed.appointments.find((appointment) => appointment.reference === "SDC-W9TB")!;
        const firstStart = seed.slots.find((slot) => slot.id === first.slotId)!.start;
        const justAfter = new Date(Date.parse(firstStart) + 60_000);
        expect(await system.countUpcomingAppointments(["pat-seed-fatimah"], justAfter)).toBe(1);
      });

      it("is zero for no patients, or a patient with no appointments", async () => {
        expect(await system.countUpcomingAppointments([], NOW)).toBe(0);
        expect(await system.countUpcomingAppointments(["pat-seed-nobody"], NOW)).toBe(0);
      });
    });

    // ---- Staff views (before any test changes the clinic) ------------------------------------------

    /** Several doctors start at the same minute; servers may order those any way, so tests compare by (start, id). */
    const byStartThenId = <T extends { start: string }>(id: (item: T) => string) => (a: T, b: T) =>
      Date.parse(a.start) - Date.parse(b.start) || id(a).localeCompare(id(b));

    describe("listAppointments", () => {
      it("lists the booked appointments of a period with their patients, soonest first", async () => {
        const from = riyadhInstant(addDays(CONTRACT_TODAY, 1), "00:00");
        const to = riyadhInstant(addDays(CONTRACT_TODAY, 3), "00:00");
        const slotsById = new Map(seed.slots.map((slot) => [slot.id, slot]));
        const expected = seed.appointments
          .map((appointment) => ({ reference: appointment.reference, start: slotsById.get(appointment.slotId)!.start }))
          .filter(({ start }) => Date.parse(start) >= Date.parse(from) && Date.parse(start) < Date.parse(to))
          .sort(byStartThenId((item) => item.reference));

        const listed = await system.listAppointments(from, to);

        expect(listed.length).toBeGreaterThan(20);
        expect(listed.map(({ reference, start }) => ({ reference, start })).sort(byStartThenId((item) => item.reference))).toEqual(expected);
        expect(listed.map((appointment) => Date.parse(appointment.start))).toEqual(listed.map((appointment) => Date.parse(appointment.start)).sort((a, b) => a - b));
        // Sara's seed appointment is on the Monday, inside the period, with her patient record attached.
        expect(listed.find((appointment) => appointment.reference === "SDC-K7PX")?.patient).toEqual({
          id: "pat-seed-sara",
          name: "Sara Al-Mutairi",
          phone: "+966500000123",
        });
      });
    });

    describe("listSlots", () => {
      it("lists every slot of a day, free and busy, soonest first", async () => {
        const monday = addDays(CONTRACT_TODAY, 2);
        const expected = seed.slots
          .filter((slot) => slot.date === monday)
          .map((slot) => ({ ...asFreeSlot(slot), status: slot.status }))
          .sort(byStartThenId((slot) => slot.slotId));

        const listed = await system.listSlots(wholeDay(monday).from, wholeDay(monday).to);

        expect(listed.length).toBeGreaterThan(100);
        expect(listed.toSorted(byStartThenId((slot) => slot.slotId))).toEqual(expected);
        expect(listed.map((slot) => Date.parse(slot.start))).toEqual(listed.map((slot) => Date.parse(slot.start)).sort((a, b) => a - b));
      });
    });

    // ---- Booking ------------------------------------------------------------------------------------

    describe("bookAppointment", () => {
      it("books a free slot for a new patient, created together with the appointment", async () => {
        const slot = freshFreeSlot("dr-ent-1");
        const request = newPatientBooking(slot.id, "Noura Test");

        const result = await system.bookAppointment(request);

        expect(result.status).toBe("booked");
        if (result.status !== "booked") return;
        expect(result.appointment).toMatchObject({
          ...asFreeSlot(slot),
          reference: request.reference,
          status: "booked",
          reason: "Contract test visit",
          patient: { name: "Noura Test", phone: (request.patient as { phone: string }).phone },
        });
        expect(result.appointment.id).not.toBe("");
        expect(result.appointment.patient.id).not.toBe("");
        // What came back is what the hospital system now holds.
        expect(await system.findAppointmentByReference(request.reference)).toEqual(result.appointment);
        expect((await system.getSlot(slot.id))?.status).toBe("busy");
        expect(await system.findPatientsByPhone(result.appointment.patient.phone)).toEqual([result.appointment.patient]);
      });

      it("books for an existing patient without creating another patient record", async () => {
        const [sara] = await system.findPatientsByPhone("+966500000123");
        const before = await system.countUpcomingAppointments([sara!.id], NOW);
        const slot = freshFreeSlot("dr-derm-2");

        const result = await system.bookAppointment({
          slotId: slot.id,
          patient: { kind: "existing", record: sara! },
          reference: testReference(),
          reason: "Follow-up",
        });

        expect(result).toMatchObject({ status: "booked", appointment: { patient: sara } });
        expect(await system.findPatientsByPhone("+966500000123")).toHaveLength(1);
        expect(await system.countUpcomingAppointments([sara!.id], NOW)).toBe(before + 1);
      });

      it("refuses a busy slot and writes nothing, not even the new patient", async () => {
        const request = newPatientBooking(busySlot("dr-gp-1").id);

        expect(await system.bookAppointment(request)).toEqual({ status: "slot_taken" });
        expect(await system.findAppointmentByReference(request.reference)).toBeNull();
        expect(await system.findPatientsByPhone((request.patient as { phone: string }).phone)).toEqual([]);
      });

      it("says slot_not_found for a slot that doesn't exist", async () => {
        expect(await system.bookAppointment(newPatientBooking("slot-that-does-not-exist"))).toEqual({ status: "slot_not_found" });
      });

      it("gives a slot to exactly one of 10 bookings made at the same moment", async () => {
        const slot = freshFreeSlot("dr-gp-2");
        const requests = Array.from({ length: 10 }, (_, index) => newPatientBooking(slot.id, `Racer ${index + 1}`));

        const results = await Promise.all(requests.map((request) => system.bookAppointment(request)));

        expect(results.filter((result) => result.status === "booked")).toHaveLength(1);
        expect(results.filter((result) => result.status === "slot_taken")).toHaveLength(9);
        // Exactly one appointment exists, and the 9 losers left no patient record behind.
        const found = await Promise.all(requests.map((request) => system.findAppointmentByReference(request.reference)));
        expect(found.filter(Boolean)).toHaveLength(1);
        const winner = requests[results.findIndex((result) => result.status === "booked")]!;
        for (const request of requests.filter((candidate) => candidate !== winner)) {
          expect(await system.findPatientsByPhone((request.patient as { phone: string }).phone)).toEqual([]);
        }
      });
    });

    // ---- Cancelling -----------------------------------------------------------------------------------

    describe("cancelAppointment", () => {
      it("cancels an appointment and frees its slot", async () => {
        const omar = (await system.findAppointmentByReference("SDC-M4QR"))!;

        const result = await system.cancelAppointment(omar.id);

        expect(result).toEqual({ status: "cancelled", appointment: { ...omar, status: "cancelled" } });
        expect((await system.findAppointmentByReference("SDC-M4QR"))?.status).toBe("cancelled");
        expect((await system.getSlot(omar.slotId))?.status).toBe("free");
        const freeAgain = await system.findFreeSlots({ doctorId: omar.doctorId, from: omar.start, to: omar.end });
        expect(freeAgain.map((slot) => slot.slotId)).toEqual([omar.slotId]);
      });

      it("says already_cancelled when it is cancelled again", async () => {
        const omar = (await system.findAppointmentByReference("SDC-M4QR"))!;
        expect(await system.cancelAppointment(omar.id)).toEqual({ status: "already_cancelled" });
      });

      it("no longer counts a cancelled appointment as upcoming", async () => {
        const second = (await system.findAppointmentByReference("SDC-H3NF"))!;
        await system.cancelAppointment(second.id);
        expect(await system.countUpcomingAppointments(["pat-seed-fatimah"], NOW)).toBe(1);
      });

      it("says not_found for an appointment that doesn't exist", async () => {
        expect(await system.cancelAppointment("appointment-that-does-not-exist")).toEqual({ status: "not_found" });
      });
    });

    // ---- Rescheduling -------------------------------------------------------------------------------

    describe("rescheduleAppointment", () => {
      async function bookFresh(doctorId: string) {
        const result = await system.bookAppointment(newPatientBooking(freshFreeSlot(doctorId).id));
        if (result.status !== "booked") throw new Error(`Setup booking failed: ${result.status}`);
        return result.appointment;
      }

      it("moves an appointment to a free slot of another doctor and frees the old one, keeping the reference", async () => {
        const booked = await bookFresh("dr-obgyn-1");
        const target = freshFreeSlot("dr-obgyn-2");

        const result = await system.rescheduleAppointment(booked.id, target.id);

        expect(result).toEqual({ status: "rescheduled", appointment: { ...booked, ...asFreeSlot(target) } });
        expect(await system.findAppointmentByReference(booked.reference)).toEqual({ ...booked, ...asFreeSlot(target) });
        expect((await system.getSlot(booked.slotId))?.status).toBe("free");
        expect((await system.getSlot(target.id))?.status).toBe("busy");
      });

      it("refuses a busy slot and leaves the appointment where it was", async () => {
        const booked = await bookFresh("dr-dent-1");

        expect(await system.rescheduleAppointment(booked.id, busySlot("dr-dent-2").id)).toEqual({ status: "slot_taken" });
        expect(await system.findAppointmentByReference(booked.reference)).toEqual(booked);
        expect((await system.getSlot(booked.slotId))?.status).toBe("busy");
      });

      it("keeps an appointment in place when asked to move it to its own slot", async () => {
        const booked = await bookFresh("dr-dent-2");
        expect(await system.rescheduleAppointment(booked.id, booked.slotId)).toEqual({ status: "rescheduled", appointment: booked });
      });

      it("says not_booked for a cancelled appointment", async () => {
        const omar = (await system.findAppointmentByReference("SDC-M4QR"))!; // cancelled above
        expect(await system.rescheduleAppointment(omar.id, freshFreeSlot("dr-gp-1").id)).toEqual({ status: "not_booked" });
      });

      it("says slot_not_found or not_found for things that don't exist", async () => {
        const booked = await bookFresh("dr-peds-1");
        expect(await system.rescheduleAppointment(booked.id, "slot-that-does-not-exist")).toEqual({ status: "slot_not_found" });
        expect(await system.rescheduleAppointment("appointment-that-does-not-exist", booked.slotId)).toEqual({ status: "not_found" });
      });
    });
  });
}
