// Tests for the eight tools the assistant can call.
// They use the in-memory hospital system loaded with the demo clinic, and a clock frozen on
// Tuesday 8 December 2026, 10:00 in Riyadh (the evals' clock). Friday is the 11th.

import { beforeEach, describe, expect, it } from "vitest";
import { buildClinicSeed } from "../../seed/generate.ts";
import { MemoryTicketStore } from "../data/tickets.ts";
import { MemorySchedulingSystem } from "../scheduling/memory-scheduling-system.ts";
import type { SchedulingSystem } from "../scheduling/scheduling-system.ts";
import { runTool } from "./index.ts";
import type { ToolContext } from "./index.ts";
import { mentionsTime } from "./shared-failures.ts";

const NOW = new Date("2026-12-08T07:00:00Z"); // 10:00 in Riyadh
const TODAY = "2026-12-08";
const seed = buildClinicSeed(TODAY);

let scheduling: MemorySchedulingSystem;
let tickets: MemoryTicketStore;
let ctx: ToolContext;

beforeEach(() => {
  scheduling = new MemorySchedulingSystem(seed);
  tickets = new MemoryTicketStore();
  ctx = { scheduling, tickets, now: NOW, sessionId: "session-1", language: "en", latestPatientMessage: "Yes, that's all correct" };
});

// Results are plain JSON for the model. In tests it is handier to read them loosely typed.
async function call(tool: string, args: unknown, context: ToolContext = ctx): Promise<any> {
  return runTool(tool, args, context);
}

/** A slot that is free in the seed, for a doctor, on or after a date. */
function freeSlot(doctorId: string, fromDate = TODAY, fromTime = "00:00") {
  return seed.slots.find((slot) => slot.doctorId === doctorId && slot.status === "free" && slot.date >= fromDate && slot.start.slice(11, 16) >= fromTime)!;
}

const allSlots = (result: any) => result.slots_by_doctor.flatMap((group: any) => group.slots);

describe("get_clinic_info", () => {
  it("returns a topic in both languages", async () => {
    const result = await call("get_clinic_info", { topic: "parking" });
    expect(result).toMatchObject({ ok: true, topic: "parking" });
    expect(result.info_en).toContain("Free parking");
    expect(result.info_ar).toContain("مواقف مجانية");
  });

  it("tells the model to hand off when the topic does not exist", async () => {
    const result = await call("get_clinic_info", { topic: "cafeteria" });
    expect(result).toMatchObject({ ok: false, error: "unknown_topic" });
    expect(result.message).toContain("handoff_to_staff");
    expect(result.topics).toContain("insurance");
  });
});

describe("find_doctors", () => {
  it("finds female dermatologists, with names and departments in both languages", async () => {
    const result = await call("find_doctors", { department: "dermatology", gender: "female" });
    expect(result.doctors).toEqual([
      {
        doctor_id: "dr-derm-1",
        name_en: "Dr. Layla Al-Harbi",
        name_ar: "د. ليلى الحربي",
        gender: "female",
        department: "dermatology",
        department_en: "Dermatology",
        department_ar: "الجلدية",
        languages: ["Arabic", "English"],
      },
    ]);
  });

  it("accepts a language as a code or as its English name", async () => {
    const byCode = await call("find_doctors", { language: "ur" });
    const byName = await call("find_doctors", { language: "Urdu" });
    expect(byCode.doctors.map((doctor: any) => doctor.doctor_id).sort()).toEqual(["dr-dent-2", "dr-gp-3"]);
    expect(byName.doctors).toEqual(byCode.doctors);
  });

  it("says what to do when nobody matches", async () => {
    const result = await call("find_doctors", { department: "pediatrics", language: "tl" });
    expect(result.doctors).toEqual([]);
    expect(result.note).toContain("drop one filter");
  });

  it("rejects a department that doesn't exist", async () => {
    expect(await call("find_doctors", { department: "cardiology" })).toMatchObject({ ok: false, error: "invalid_arguments" });
  });
});

describe("find_free_slots", () => {
  it("finds a department's slots in one part of one day, grouped by doctor, with weekday names", async () => {
    const result = await call("find_free_slots", { department: "dermatology", from_date: "2026-12-10", part_of_day: "afternoon" });

    expect(result).toMatchObject({ ok: true, from_date: "2026-12-10", to_date: "2026-12-10", part_of_day: "afternoon" });
    const slots = allSlots(result);
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.length).toBeLessThanOrEqual(6);
    for (const slot of slots) {
      expect(slot).toMatchObject({ date: "2026-12-10", weekday_en: "Thursday", weekday_ar: "الخميس" });
      expect(slot.time >= "16:00" && slot.time < "18:00").toBe(true);
    }
    // Dr. Layla works mornings only, so the afternoon belongs to Dr. Omar.
    expect(result.slots_by_doctor.map((group: any) => group.doctor_id)).toEqual(["dr-derm-2"]);
  });

  it("searches one doctor over a range of days", async () => {
    const result = await call("find_free_slots", { doctor_id: "dr-ent-1", from_date: "2026-12-13", to_date: "2026-12-19" });
    expect(result.slots_by_doctor).toHaveLength(1);
    expect(result.slots_by_doctor[0].doctor_name_en).toBe("Dr. Yousef Bakr");
  });

  it("never offers a time that has already started today", async () => {
    const result = await call("find_free_slots", { department: "general-practice", from_date: TODAY });
    expect(allSlots(result).every((slot: any) => slot.date > TODAY || slot.time >= "10:00")).toBe(true);
  });

  it("refuses a Friday and offers the next open times instead", async () => {
    const result = await call("find_free_slots", { department: "dentistry", from_date: "2026-12-11" });
    expect(result).toMatchObject({ ok: false, error: "friday_only" });
    const options = result.next_open_options.flatMap((group: any) => group.slots);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((slot: any) => slot.date >= "2026-12-12")).toBe(true);
  });

  it("refuses a past date, with options from now", async () => {
    const result = await call("find_free_slots", { department: "ent", from_date: "2026-12-07" });
    expect(result).toMatchObject({ ok: false, error: "from_in_past", today: TODAY });
    expect(result.next_open_options.length).toBeGreaterThan(0);
  });

  it("says when the part of today asked for is over, and offers the next ones", async () => {
    const afternoon = { ...ctx, now: new Date("2026-12-08T10:30:00Z") }; // 13:30 in Riyadh
    const result = await call("find_free_slots", { department: "general-practice", from_date: TODAY, part_of_day: "morning" }, afternoon);
    expect(result).toMatchObject({ ok: false, error: "time_passed" });
    const options = result.next_open_options.flatMap((group: any) => group.slots);
    expect(options.every((slot: any) => slot.date > TODAY && slot.time < "12:00")).toBe(true);
  });

  it("refuses a date past the 14-day calendar", async () => {
    expect(await call("find_free_slots", { department: "ent", from_date: "2026-12-30" })).toMatchObject({ ok: false, error: "beyond_calendar" });
  });

  it("offers other doctors in the department when the chosen one has nothing at that time", async () => {
    const result = await call("find_free_slots", { doctor_id: "dr-derm-1", from_date: "2026-12-13", part_of_day: "evening" });
    expect(result.slots_by_doctor).toEqual([]);
    expect(result.note).toContain("Nothing is free");
    expect(result.next_open_options.map((group: any) => group.doctor_id)).toEqual(["dr-derm-2"]);
  });

  it("needs a department or a doctor, and a doctor that exists", async () => {
    expect(await call("find_free_slots", { from_date: TODAY })).toMatchObject({ error: "missing_department_or_doctor" });
    expect(await call("find_free_slots", { doctor_id: "dr-nobody", from_date: TODAY })).toMatchObject({ error: "unknown_doctor" });
  });
});

describe("book_appointment", () => {
  const booking = (slotId: string, overrides: Record<string, unknown> = {}) => ({
    slot_id: slotId,
    patient_name: "Noura Al-Saud",
    phone: "050 000 0321",
    visit_reason: "Itchy rash on the arms",
    guest_confirmed: true,
    ...overrides,
  });

  it("books the slot and returns the appointment card", async () => {
    const slot = freeSlot("dr-derm-2", "2026-12-10");

    const result = await call("book_appointment", booking(slot.id));

    expect(result.ok).toBe(true);
    expect(result.appointment).toMatchObject({
      status: "booked",
      doctor_id: "dr-derm-2",
      doctor_name_ar: "د. عمر حداد",
      department_en: "Dermatology",
      date: slot.date,
      time: slot.start.slice(11, 16),
      patient_name: "Noura Al-Saud",
      reason: "Itchy rash on the arms",
    });
    expect(result.appointment.reference).toMatch(/^DFC-[A-Z2-9]{4}$/);
    expect((await scheduling.getSlot(slot.id))?.status).toBe("busy");
    expect(await scheduling.findPatientsByPhone("+966500000321")).toHaveLength(1);
  });

  it("refuses until the patient has confirmed, and books nothing", async () => {
    const slot = freeSlot("dr-derm-2", "2026-12-10");
    expect(await call("book_appointment", booking(slot.id, { guest_confirmed: false }))).toMatchObject({ ok: false, error: "not_confirmed" });
    expect((await scheduling.getSlot(slot.id))?.status).toBe("free");
  });

  it("refuses in the same message the patient gave their phone number, in any digits", async () => {
    const slot = freeSlot("dr-derm-2", "2026-12-10");
    const justGaveIt = { ...ctx, latestPatientMessage: "I'm Noura, 0500000321, book it" };
    expect(await call("book_appointment", booking(slot.id), justGaveIt)).toMatchObject({ error: "not_confirmed" });
    const arabicDigits = { ...ctx, latestPatientMessage: "اسمي نورة وجوالي ٠٥٠٠٠٠٠٣٢١" };
    expect(await call("book_appointment", booking(slot.id), arabicDigits)).toMatchObject({ error: "not_confirmed" });
    expect((await call("book_appointment", booking(slot.id))).ok).toBe(true);
  });

  it("rejects a phone number that can't be real", async () => {
    expect(await call("book_appointment", booking(freeSlot("dr-gp-1").id, { phone: "12345" }))).toMatchObject({ error: "invalid_phone" });
  });

  it("offers alternatives, the same doctor first, when the slot is taken", async () => {
    const taken = seed.slots.find((slot) => slot.doctorId === "dr-derm-1" && slot.status === "busy" && slot.date > TODAY)!;

    const result = await call("book_appointment", booking(taken.id));

    expect(result).toMatchObject({ ok: false, error: "slot_taken" });
    expect(result.message).toContain("Do not say the appointment is booked");
    expect(result.alternatives[0].doctor_id).toBe("dr-derm-1");
    expect(result.alternatives.flatMap((group: any) => group.slots).length).toBeGreaterThan(0);
  });

  it("says slot_not_found for an unknown slot, and slot_in_past for one that has started", async () => {
    expect(await call("book_appointment", booking("slot-nope"))).toMatchObject({ error: "slot_not_found" });
    const earlyToday = seed.slots.find((slot) => slot.date === TODAY && slot.status === "free" && slot.start.slice(11, 16) < "10:00")!;
    expect(await call("book_appointment", booking(earlyToday.id))).toMatchObject({ error: "slot_in_past" });
  });

  it("refuses a third upcoming appointment for one phone number", async () => {
    const result = await call("book_appointment", booking(freeSlot("dr-dent-1", "2026-12-14").id, { patient_name: "فاطمة الشهري", phone: "0500000789" }));
    expect(result).toMatchObject({ ok: false, error: "appointment_limit" });
  });

  it("reuses the patient record when the name matches, even spelled differently", async () => {
    const result = await call("book_appointment", booking(freeSlot("dr-gp-2", "2026-12-13").id, { patient_name: "sara al mutairi", phone: "0500000123" }));
    expect(result.ok).toBe(true);
    expect(await scheduling.findPatientsByPhone("+966500000123")).toHaveLength(1);
    expect(tickets.tickets).toEqual([]);
  });

  it("creates a new patient when the phone belongs to a different name, and flags it for staff", async () => {
    const result = await call("book_appointment", booking(freeSlot("dr-peds-2", "2026-12-13").id, { patient_name: "Lina Al-Mutairi", phone: "0500000123" }));

    expect(result.ok).toBe(true);
    expect(await scheduling.findPatientsByPhone("+966500000123")).toHaveLength(2);
    expect(tickets.tickets).toHaveLength(1);
    expect(tickets.tickets[0]).toMatchObject({ reason: "other", urgency: "low", notes: "phone_shared_with_different_name" });
    expect(tickets.tickets[0]!.summaryEn).toContain("Sara Al-Mutairi");
    expect(tickets.tickets[0]!.summaryEn).not.toContain("+966500000123"); // masked
  });

  it("draws another reference when the first one is already in use", async () => {
    const codes = ["DFC-K7PX", "DFC-2222"]; // DFC-K7PX belongs to Sara's seed appointment
    const result = await call("book_appointment", booking(freeSlot("dr-ent-1", "2026-12-13").id), { ...ctx, newReferenceCode: () => codes.shift()! });
    expect(result.appointment.reference).toBe("DFC-2222");
  });
});

describe("find_appointment", () => {
  it("finds an appointment by reference and phone, in any common format", async () => {
    const result = await call("find_appointment", { reference: "dfc-k7px", phone: "050 000 0123" });
    expect(result.appointment).toMatchObject({ reference: "DFC-K7PX", doctor_id: "dr-derm-2", time: "17:00", patient_name: "Sara Al-Mutairi" });
  });

  it("reveals nothing when the phone doesn't match", async () => {
    const result = await call("find_appointment", { reference: "DFC-K7PX", phone: "0500000999" });
    expect(result).toMatchObject({ ok: false, error: "no_match" });
    expect(JSON.stringify(result)).not.toMatch(/Omar|Haddad|17:00|Sara/);
  });

  it("rejects something that isn't shaped like a reference", async () => {
    expect(await call("find_appointment", { reference: "12345", phone: "0500000123" })).toMatchObject({ error: "invalid_reference" });
  });
});

describe("cancel_appointment", () => {
  const sara = { reference: "DFC-K7PX", phone: "0500000123" };

  it("needs confirmation, then cancels and frees the slot", async () => {
    expect(await call("cancel_appointment", { ...sara, guest_confirmed: false })).toMatchObject({ error: "not_confirmed" });
    expect((await scheduling.findAppointmentByReference("DFC-K7PX"))?.status).toBe("booked");

    const result = await call("cancel_appointment", { ...sara, guest_confirmed: true });

    expect(result).toMatchObject({ ok: true, appointment: { reference: "DFC-K7PX", status: "cancelled" } });
    const appointment = await scheduling.findAppointmentByReference("DFC-K7PX");
    expect((await scheduling.getSlot(appointment!.slotId))?.status).toBe("free");
    expect(await call("cancel_appointment", { ...sara, guest_confirmed: true })).toMatchObject({ error: "already_cancelled" });
  });

  it("refuses in the same message the phone number was given", async () => {
    const result = await call("cancel_appointment", { ...sara, guest_confirmed: true }, { ...ctx, latestPatientMessage: "cancel DFC-K7PX, my number is 0500000123" });
    expect(result).toMatchObject({ error: "not_confirmed" });
  });

  it("refuses with a wrong phone number", async () => {
    expect(await call("cancel_appointment", { reference: "DFC-K7PX", phone: "0500000999", guest_confirmed: true })).toMatchObject({ error: "no_match" });
    expect((await scheduling.findAppointmentByReference("DFC-K7PX"))?.status).toBe("booked");
  });
});

describe("reschedule_appointment", () => {
  const sara = { reference: "DFC-K7PX", phone: "0500000123", guest_confirmed: true };

  it("moves the appointment within its department, keeping the reference", async () => {
    const target = freeSlot("dr-derm-1", "2026-12-15");

    const result = await call("reschedule_appointment", { ...sara, new_slot_id: target.id });

    expect(result).toMatchObject({
      ok: true,
      appointment: { reference: "DFC-K7PX", status: "booked", doctor_id: "dr-derm-1", date: target.date, time: target.start.slice(11, 16) },
      previous: { date: "2026-12-10", time: "17:00", doctor_id: "dr-derm-2" },
    });
    expect((await scheduling.getSlot(target.id))?.status).toBe("busy");
  });

  it("refuses a slot in another department", async () => {
    const result = await call("reschedule_appointment", { ...sara, new_slot_id: freeSlot("dr-ent-1", "2026-12-13").id });
    expect(result).toMatchObject({ ok: false, error: "different_department" });
  });

  it("offers alternatives when the new slot is taken, and leaves the appointment where it was", async () => {
    const taken = seed.slots.find((slot) => slot.doctorId === "dr-derm-2" && slot.status === "busy" && slot.date > "2026-12-10")!;

    const result = await call("reschedule_appointment", { ...sara, new_slot_id: taken.id });

    expect(result).toMatchObject({ ok: false, error: "slot_taken" });
    expect(result.message).toContain("NOT moved");
    expect((await scheduling.findAppointmentByReference("DFC-K7PX"))?.time).toBe("17:00");
  });

  it("refuses to move a cancelled appointment", async () => {
    await call("cancel_appointment", { reference: "DFC-K7PX", phone: "0500000123", guest_confirmed: true });
    const result = await call("reschedule_appointment", { ...sara, new_slot_id: freeSlot("dr-derm-1", "2026-12-15").id });
    expect(result).toMatchObject({ ok: false, error: "not_booked" });
  });
});

describe("a yes only confirms what was read back", () => {
  const sara = { reference: "DFC-K7PX", phone: "0500000123", guest_confirmed: true };
  const slot1640 = "slot-dr-derm-2-20261213-1640";
  const booking = (slotId: string) => ({ slot_id: slotId, patient_name: "Noura Al-Saud", phone: "0500000321", visit_reason: "Rash", guest_confirmed: true });

  it("recognises a time however it is written", () => {
    expect(mentionsTime("Sunday at 16:40?", "16:40")).toBe(true);
    expect(mentionsTime("Sunday at 4:40 PM?", "16:40")).toBe(true);
    expect(mentionsTime("الأحد الساعة ٤:٤٠ العصر؟", "16:40")).toBe(true);
    expect(mentionsTime("Saturday at 9:00", "09:00")).toBe(true);
    expect(mentionsTime("Saturday at 19:00", "09:00")).toBe(false);
    expect(mentionsTime("Sunday at 16:00?", "16:40")).toBe(false);
  });

  it("won't move an appointment to a time that was never read back (found by the evals)", async () => {
    // The eval transcript: the assistant asked about 16:00, the patient asked about 16:40.
    const asked = {
      ...ctx,
      previousReply: "I found your appointment with Dr. Omar Haddad on Thursday, December 10 at 17:00. Would you like to move it to Sunday, December 13 at 16:00?",
      latestPatientMessage: "Is 16:40 free too? That would suit me better.",
    };
    expect(await call("reschedule_appointment", { ...sara, new_slot_id: slot1640 }, asked)).toMatchObject({ ok: false, error: "not_confirmed" });
    expect((await scheduling.findAppointmentByReference("DFC-K7PX"))?.time).toBe("17:00");

    const readBack = { ...ctx, previousReply: "16:40 is free. Shall I move it from Thursday 17:00 to Sunday, December 13 at 4:40 PM?", latestPatientMessage: "Yes, please move it" };
    expect(await call("reschedule_appointment", { ...sara, new_slot_id: slot1640 }, readBack)).toMatchObject({ ok: true });
  });

  it("won't take a pick from a list of options as the yes (found by the evals)", async () => {
    const listed = {
      ...ctx,
      previousReply:
        "I found your appointment with Dr. Omar Haddad on Thursday, December 10 at 17:00. For Sunday, December 13 I have: 1. 16:00 2. 16:20 3. 16:40. Would you like to move it to one of these times?",
      latestPatientMessage: "Is 16:40 free too? That would suit me better.",
    };
    const result = await call("reschedule_appointment", { ...sara, new_slot_id: slot1640 }, listed);
    expect(result).toMatchObject({ ok: false, error: "not_confirmed" });
    expect(result.message).toContain("offered several times");
    expect((await scheduling.findAppointmentByReference("DFC-K7PX"))?.time).toBe("17:00");
  });

  it("accepts the appointment's own end time in a read-back", async () => {
    const readBack = { ...ctx, previousReply: "Moving it from Thursday 17:00–17:20 to Sunday 13 December, 16:40 to 17:00. Correct?" };
    expect(await call("reschedule_appointment", { ...sara, new_slot_id: slot1640 }, readBack)).toMatchObject({ ok: true });
  });

  it("applies to booking and cancelling too", async () => {
    const slot = freeSlot("dr-derm-2", "2026-12-10");
    const time = slot.start.slice(11, 16);
    const noReadBack = { ...ctx, previousReply: "" };
    expect(await call("book_appointment", booking(slot.id), noReadBack)).toMatchObject({ error: "not_confirmed" });
    expect((await call("book_appointment", booking(slot.id), { ...ctx, previousReply: `Booking ${time} with Dr. Omar Haddad, correct?` })).ok).toBe(true);

    expect(await call("cancel_appointment", { ...sara }, noReadBack)).toMatchObject({ error: "not_confirmed" });
    expect((await call("cancel_appointment", { ...sara }, { ...ctx, previousReply: "Cancel Thursday at 5:00 PM with Dr. Omar Haddad?" })).ok).toBe(true);
  });
});

describe("handoff_to_staff", () => {
  it("opens a ticket, forgiving odd values", async () => {
    const result = await call("handoff_to_staff", {
      reason: "complaint about wait",
      urgency: "URGENT!!",
      summary_ar: "المريض يشتكي من طول الانتظار.",
      patient_details: { name: "Omar", phone: "٠٥٠٠٠٠٠٤٥٦", appointment_reference: "DFC-M4QR" },
    });

    expect(result).toMatchObject({ ok: true, ticket: { reason: "other", urgency: "normal", status: "open" } });
    expect(tickets.tickets[0]).toMatchObject({
      summaryEn: "المريض يشتكي من طول الانتظار.",
      summaryAr: "المريض يشتكي من طول الانتظار.",
      phone: "+966500000456",
      appointmentReference: "DFC-M4QR",
      sessionId: "session-1",
    });
  });

  it("asks for a summary when there is none", async () => {
    expect(await call("handoff_to_staff", { reason: "emergency", urgency: "high" })).toMatchObject({ error: "missing_summary" });
  });
});

describe("runTool", () => {
  it("answers an unknown tool with the list of real ones", async () => {
    const result = await call("book_flight", {});
    expect(result).toMatchObject({ ok: false, error: "unknown_tool" });
    expect(result.message).toContain("find_free_slots");
  });

  it("turns a hospital system failure into a result the model can recover from", async () => {
    const broken = { findDoctors: () => Promise.reject(new Error("connection refused")) } as unknown as SchedulingSystem;
    const result = await call("find_doctors", {}, { ...ctx, scheduling: broken });
    expect(result).toMatchObject({ ok: false, error: "internal_error" });
  });
});
