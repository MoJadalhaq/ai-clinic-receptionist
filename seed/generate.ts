// Builds the demo clinic's calendar for the 14 days starting today (Riyadh time):
// one slot per appointment length inside each doctor's shifts, some of them already booked
// by fictional patients so the demo looks like a real, busy clinic.
//
// The output is plain data. The same seed feeds HAPI, the Demo HIS and the in-memory system,
// so all three backends start from exactly the same clinic.
//
// Nothing here is random in the Math.random() sense: whether a slot is booked comes from a hash
// of the date and the slot id. The same day always gives the same clinic, which keeps evals and
// screenshots stable, while a different day gives a different but equally realistic calendar.

import { REFERENCE_ALPHABET, REFERENCE_PREFIX } from "../worker/domain/reference-code.ts";
import { addDays, FRIDAY, riyadhInstant, weekdayOf } from "../worker/domain/dates.ts";
import type { DepartmentCode, Gender } from "../shared/types.ts";
import { DOCTORS, findDepartment, SHIFTS } from "./clinic.ts";
import type { Doctor, ShiftName } from "./clinic.ts";

export const SEED_DAYS = 14;

/** Share of slots already booked on a normal day. */
const BUSY_SHARE = 0.3;
/** The female dermatologist is nearly full in the first week: the demo's "pick another doctor or day" story. */
const NEARLY_FULL = { doctorId: "dr-derm-1", days: 7, busyShare: 0.9 };

export interface SeedSlot {
  /** e.g. "slot-dr-derm-1-20261210-0900", also the Slot id on the FHIR server. */
  id: string;
  doctorId: string;
  /** Riyadh date, 'YYYY-MM-DD'. */
  date: string;
  /** FHIR instants with the Riyadh offset, e.g. "2026-12-10T09:00:00+03:00". */
  start: string;
  end: string;
  status: "free" | "busy";
}

export interface SeedPatient {
  id: string;
  /** As the patient would write it: Arabic or Latin letters. */
  name: string;
  /** International form, e.g. "+966500000123". All fictional. */
  phone: string;
  gender: Gender;
  /** Language the visit reason is written in. */
  language: "ar" | "en";
}

export interface SeedAppointment {
  id: string;
  /** e.g. "DFC-K7PX", stored on the FHIR server as an Appointment identifier. */
  reference: string;
  slotId: string;
  doctorId: string;
  patientId: string;
  reason: string;
  /** When it was booked (a FHIR dateTime). */
  created: string;
}

export interface ClinicSeed {
  today: string;
  slots: SeedSlot[];
  patients: SeedPatient[];
  appointments: SeedAppointment[];
}

// ---- Fictional patients ---------------------------------------------------------------------------

const ADULTS: SeedPatient[] = [
  ["محمد القرني", "male", "ar"],
  ["نوف السبيعي", "female", "ar"],
  ["عبدالرحمن الدوسري", "male", "ar"],
  ["هيا المالكي", "female", "ar"],
  ["سلطان الحارثي", "male", "ar"],
  ["جواهر العنزي", "female", "ar"],
  ["تركي البقمي", "male", "ar"],
  ["رهف الجهني", "female", "ar"],
  ["ماجد الشمري", "male", "ar"],
  ["لمى باوزير", "female", "ar"],
  ["بندر اليامي", "male", "ar"],
  ["أروى باعشن", "female", "ar"],
  ["Ahmed Raza", "male", "en"],
  ["Grace Dela Cruz", "female", "en"],
  ["John Peterson", "male", "en"],
  ["Aisha Siddiqui", "female", "en"],
  ["Mark Villanueva", "male", "en"],
  ["Sana Iqbal", "female", "en"],
  ["David Okafor", "male", "en"],
  ["Hannah Weber", "female", "en"],
].map(([name, gender, language], index) => patient(`pat-seed-${pad(index + 1)}`, name, 100 + index, gender, language));

/** Pediatrics sees children, so its bookings come from this list. */
const CHILDREN: SeedPatient[] = [
  ["ريان القرني", "male", "ar"],
  ["جود المالكي", "female", "ar"],
  ["سارا الدوسري", "female", "ar"],
  ["Ethan Peterson", "male", "en"],
  ["Zara Raza", "female", "en"],
].map(([name, gender, language], index) => patient(`pat-seed-kid-${pad(index + 1)}`, name, 150 + index, gender, language));

function patient(id: string, name: string, phoneSuffix: number, gender: string, language: string): SeedPatient {
  return { id, name, phone: `+966500000${phoneSuffix}`, gender: gender as Gender, language: language as "ar" | "en" };
}

// ---- Fixed appointments ------------------------------------------------------------------------------
//
// A few bookings with known references and phone numbers, so evals, docs and the demo video can
// cancel, reschedule or hit the 2-appointment limit without guessing what the generator produced.

const SARA: SeedPatient = { id: "pat-seed-sara", name: "Sara Al-Mutairi", phone: "+966500000123", gender: "female", language: "en" };
const OMAR: SeedPatient = { id: "pat-seed-omar", name: "عمر حسن", phone: "+966500000456", gender: "male", language: "ar" };
/** Already has 2 future appointments: the abuse limit's test case. */
const FATIMAH: SeedPatient = { id: "pat-seed-fatimah", name: "فاطمة الشهري", phone: "+966500000789", gender: "female", language: "ar" };

interface FixedAppointment {
  id: string;
  reference: string;
  patient: SeedPatient;
  doctorId: string;
  shift: ShiftName;
  /** The first day on or after today + this many days on which the doctor works this shift. */
  daysFromToday: number;
  time: string;
  reason: string;
}

export const FIXED_APPOINTMENTS: FixedAppointment[] = [
  { id: "appt-seed-sara", reference: "DFC-K7PX", patient: SARA, doctorId: "dr-derm-2", shift: "evening", daysFromToday: 2, time: "17:00", reason: "Skin rash on both arms" },
  { id: "appt-seed-omar", reference: "DFC-M4QR", patient: OMAR, doctorId: "dr-gp-1", shift: "morning", daysFromToday: 3, time: "09:00", reason: "فحص عام" },
  { id: "appt-seed-fatimah-1", reference: "DFC-W9TB", patient: FATIMAH, doctorId: "dr-dent-1", shift: "morning", daysFromToday: 1, time: "10:00", reason: "تنظيف أسنان" },
  { id: "appt-seed-fatimah-2", reference: "DFC-H3NF", patient: FATIMAH, doctorId: "dr-dent-1", shift: "morning", daysFromToday: 5, time: "10:00", reason: "حشوة" },
];

const REASONS: Record<DepartmentCode, { en: string[]; ar: string[] }> = {
  "general-practice": {
    en: ["Fever and sore throat", "Routine check-up", "Back pain", "Follow-up on blood test results"],
    ar: ["حرارة والتهاب في الحلق", "فحص عام", "ألم في الظهر", "متابعة نتائج التحاليل"],
  },
  pediatrics: {
    en: ["Child has a fever", "Vaccination visit", "Cough for a week"],
    ar: ["حرارة عند الطفل", "موعد تطعيم", "كحة من أسبوع"],
  },
  dermatology: {
    en: ["Skin rash", "Acne follow-up", "Itchy skin"],
    ar: ["طفح جلدي", "متابعة حبوب الوجه", "حكة في الجلد"],
  },
  dentistry: {
    en: ["Toothache", "Teeth cleaning", "Filling"],
    ar: ["ألم في الضرس", "تنظيف أسنان", "حشوة"],
  },
  obgyn: {
    en: ["Pregnancy follow-up", "Routine check-up"],
    ar: ["متابعة حمل", "فحص دوري"],
  },
  ent: {
    en: ["Ear pain", "Blocked nose", "Sore throat"],
    ar: ["ألم في الأذن", "انسداد في الأنف", "التهاب في الحلق"],
  },
};

// ---- The generator ---------------------------------------------------------------------------------

// The Demo HIS rebuilds this clinic every night within the Workers Free plan's 10 ms of CPU, so the
// loops below avoid repeating work per slot: dates and lookups are worked out once, outside them,
// and each slot's id is hashed once, with every choice about it drawn from that one hash.
// (Profiling showed two thirds of the time going to hashing long keys several times per slot.)

/** One salt per choice made about a slot, mixed into the slot's hash (slotUnit). */
const SALT = { busy: 1, patient: 2, reason: 3, created: 4, reference: 10 } as const;

export function buildClinicSeed(today: string): ClinicSeed {
  const { slots, hashes } = buildSlots(today);
  const slotsById = new Map(slots.map((slot) => [slot.id, slot]));
  const doctorsById = new Map(DOCTORS.map((doctor) => [doctor.id, doctor]));
  const nearlyFullUntil = addDays(today, NEARLY_FULL.days);
  // A plausible booking date 1 to 10 days before today, so seed appointments don't all look made at once.
  const bookingDates = Array.from({ length: 10 }, (_, index) => riyadhInstant(addDays(today, -(index + 1)), "10:00"));
  const bookedOn = (slotHash: number) => bookingDates[Math.floor(slotUnit(slotHash, SALT.created) * bookingDates.length)]!;
  const appointments: SeedAppointment[] = [];
  const usedReferences = new Set(FIXED_APPOINTMENTS.map((fixed) => fixed.reference));

  for (const fixed of FIXED_APPOINTMENTS) {
    const slot = findFixedSlot(fixed, today, slotsById);
    slot.status = "busy";
    appointments.push({
      id: fixed.id,
      reference: fixed.reference,
      slotId: slot.id,
      doctorId: fixed.doctorId,
      patientId: fixed.patient.id,
      reason: fixed.reason,
      created: bookedOn(fnv1a(`${today}|${slot.id}`)),
    });
  }

  const fixedSlotIds = new Set(appointments.map((appointment) => appointment.slotId));
  let counter = 0;
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index]!;
    if (fixedSlotIds.has(slot.id)) continue;
    const slotHash = hashes[index]!;
    if (!isBookedInSeed(slot, slotHash, nearlyFullUntil)) continue;
    const doctor = doctorsById.get(slot.doctorId)!;
    const bookedBy = pickPatient(doctor, slotUnit(slotHash, SALT.patient));
    const reasons = REASONS[doctor.department][bookedBy.language];
    slot.status = "busy";
    counter++;
    appointments.push({
      id: `appt-seed-${pad(counter, 3)}`,
      reference: deterministicReference(slotHash, usedReferences),
      slotId: slot.id,
      doctorId: doctor.id,
      patientId: bookedBy.id,
      reason: reasons[Math.floor(slotUnit(slotHash, SALT.reason) * reasons.length)]!,
      created: bookedOn(slotHash),
    });
  }

  return { today, slots, patients: [...ADULTS, ...CHILDREN, SARA, OMAR, FATIMAH], appointments };
}

/**
 * Every slot of every doctor for SEED_DAYS days, all free, with each slot's hash (same index).
 * Fridays are skipped: the clinic is closed.
 *
 * The hash is fnv1a(`${today}|${slot.id}`). All slots of one doctor on one day share that key up
 * to the last 4 characters, and FNV-1a reads one character at a time, so the shared part is hashed
 * once and each slot only adds its own 4: the same numbers, about a tenth of the work. (The Demo
 * HIS runs this in every reset request, often on a cold isolate, inside a 10 ms CPU budget.)
 */
function buildSlots(today: string): { slots: SeedSlot[]; hashes: number[] } {
  const slots: SeedSlot[] = [];
  const hashes: number[] = [];
  const todayState = fnv1aFrom(FNV_OFFSET, `${today}|slot-`);
  for (let offset = 0; offset < SEED_DAYS; offset++) {
    const date = addDays(today, offset);
    const weekday = weekdayOf(date);
    if (weekday === FRIDAY) continue;
    const compactDate = date.replaceAll("-", "");

    for (const doctor of DOCTORS) {
      const minutes = findDepartment(doctor.department).appointmentMinutes;
      const prefix = `${doctor.id}-${compactDate}-`;
      const prefixState = fnv1aFrom(todayState, prefix);
      for (const shift of doctor.shifts[weekday] ?? []) {
        const shiftEnd = toMinutes(SHIFTS[shift].end);
        // A slot must end by the end of the shift, hence `+ minutes <=`.
        for (let start = toMinutes(SHIFTS[shift].start); start + minutes <= shiftEnd; start += minutes) {
          const clock = toClock(start);
          const compactClock = compactClockOf(start);
          slots.push({
            id: `slot-${prefix}${compactClock}`,
            doctorId: doctor.id,
            date,
            start: riyadhInstant(date, clock),
            end: riyadhInstant(date, toClock(start + minutes)),
            status: "free",
          });
          hashes.push(fnv1aFrom(prefixState, compactClock) >>> 0);
        }
      }
    }
  }
  return { slots, hashes };
}

function isBookedInSeed(slot: SeedSlot, slotHash: number, nearlyFullUntil: string): boolean {
  const inNearlyFullWeek = slot.doctorId === NEARLY_FULL.doctorId && slot.date < nearlyFullUntil;
  const share = inNearlyFullWeek ? NEARLY_FULL.busyShare : BUSY_SHARE;
  return slotUnit(slotHash, SALT.busy) < share;
}

function findFixedSlot(fixed: FixedAppointment, today: string, slotsById: Map<string, SeedSlot>): SeedSlot {
  const doctor = findDoctor(fixed.doctorId);
  for (let offset = fixed.daysFromToday; offset < SEED_DAYS; offset++) {
    const date = addDays(today, offset);
    if (!(doctor.shifts[weekdayOf(date)] ?? []).includes(fixed.shift)) continue;
    const slot = slotsById.get(`slot-${doctor.id}-${date.replaceAll("-", "")}-${fixed.time.replace(":", "")}`);
    if (slot) return slot;
  }
  throw new Error(`No slot for fixed appointment ${fixed.id}`);
}

const WOMEN = ADULTS.filter((candidate) => candidate.gender === "female");

/** OB/GYN only sees women and Pediatrics only sees children; everyone else can be anyone. */
function pickPatient(doctor: Doctor, unit: number): SeedPatient {
  const pool = doctor.department === "pediatrics" ? CHILDREN : doctor.department === "obgyn" ? WOMEN : ADULTS;
  return pool[Math.floor(unit * pool.length)]!;
}

/**
 * A reference like DFC-7K2Q drawn from the slot's hash, drawn again (with a counter) until unused.
 * About 900,000 codes exist and the seed uses under 1,000, so a second draw is already rare;
 * the cap turns a broken hash into an error instead of an endless loop.
 */
function deterministicReference(slotHash: number, used: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = REFERENCE_PREFIX;
    for (let position = 0; position < 4; position++) {
      const index = Math.floor(slotUnit(slotHash, SALT.reference + attempt * 4 + position) * REFERENCE_ALPHABET.length);
      code += REFERENCE_ALPHABET.charAt(index);
    }
    if (!used.has(code)) {
      used.add(code);
      return code;
    }
  }
  throw new Error("No free reference after 100 draws: is the hash spreading values?");
}

function findDoctor(id: string): Doctor {
  const doctor = DOCTORS.find((candidate) => candidate.id === id);
  if (!doctor) throw new Error(`Unknown doctor ${id}`);
  return doctor;
}

/**
 * A number in [0, 1) from a string. Same input, same number, on every machine and runtime:
 * that is what makes the seed repeatable.
 *
 * FNV-1a alone is not enough here. Our keys differ only in their last few characters
 * ("...-0800", "...-0815"), and FNV-1a then changes mostly the low bits, while [0, 1) is read from
 * the high bits. The first version of this seed got near-identical numbers for neighbouring slots
 * and, with only ~300 reachable references, looped forever. The final mixing step (MurmurHash3's
 * "fmix32") makes every input bit affect every output bit.
 */
export function hashToUnit(text: string): number {
  return finalMix(fnv1a(text)) / 2 ** 32;
}

/**
 * A number in [0, 1) for one choice about one slot: the slot's hash mixed with a salt.
 * Hashing the slot's id once and salting it is much cheaper than hashing a long key per choice,
 * and finalMix still makes every salt give an unrelated number.
 */
function slotUnit(slotHash: number, salt: number): number {
  return finalMix(slotHash ^ Math.imul(salt, 0x9e3779b1)) / 2 ** 32;
}

const FNV_OFFSET = 0x811c9dc5;

/** 32-bit FNV-1a: a fast, repeatable hash of a string. */
function fnv1a(text: string): number {
  return fnv1aFrom(FNV_OFFSET, text) >>> 0;
}

/** FNV-1a continued from an earlier state: fnv1aFrom(fnv1aFrom(s, a), b) is the same as fnv1aFrom(s, a + b). */
function fnv1aFrom(state: number, text: string): number {
  let hash = state;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash;
}

/** MurmurHash3's "fmix32": mixes the bits so every input bit affects every output bit. */
function finalMix(value: number): number {
  let hash = value;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

function toMinutes(clock: string): number {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
}

/** 'HH:MM' for minutes since midnight. Looked up after the first time: ~4,400 calls per seed. */
const CLOCKS: string[] = [];
function toClock(totalMinutes: number): string {
  return (CLOCKS[totalMinutes] ??= `${pad(Math.floor(totalMinutes / 60))}:${pad(totalMinutes % 60)}`);
}

/** 'HHMM', as in slot ids. */
const COMPACT_CLOCKS: string[] = [];
function compactClockOf(totalMinutes: number): string {
  return (COMPACT_CLOCKS[totalMinutes] ??= toClock(totalMinutes).replace(":", ""));
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}
