// The one doorway between the receptionist and the hospital's scheduling system.
//
// The tools (Phase 3) only ever talk to this interface. It speaks the clinic's language: doctors,
// free slots, appointments. FHIR never leaks through it. There are two implementations:
//   - FhirSchedulingSystem    talks FHIR R4 to any FHIR server (HAPI locally, the Demo HIS live)
//   - MemorySchedulingSystem  plain maps, for unit tests, evals and the terminal chat
// One contract suite (scheduling.contract.ts) runs against every implementation, so they can't drift apart.
//
// The hospital system is the source of truth (docs/PLAN.md, decision 1): nothing here is stored by
// the receptionist. The rules about *who may book what* (confirmation, phone checks, the
// 2-appointment limit, name matching) live in the tools, so every backend gets them for free.

import type { DepartmentCode, Gender } from "../../shared/types.ts";

export interface Doctor {
  /** The doctor's id in the hospital system (in FHIR, the Practitioner id), e.g. "dr-derm-1". */
  id: string;
  department: DepartmentCode;
  /** "Dr. Layla Al-Harbi" */
  nameEn: string;
  /** "د. ليلى الحربي" */
  nameAr: string;
  gender: Gender;
  /** Language tags (BCP-47), e.g. ["ar", "en"]. */
  languages: string[];
}

export interface DoctorFilter {
  department?: DepartmentCode;
  gender?: Gender;
  /** A language tag such as "ur". */
  language?: string;
  /** Part of the name, in English or Arabic, e.g. "Layla", "ليلى", "al-harbi". */
  name?: string;
}

/** One free slot, ready to offer to a patient. */
export interface FreeSlot {
  slotId: string;
  doctorId: string;
  /** FHIR instants, e.g. "2026-12-10T16:40:00+03:00". */
  start: string;
  end: string;
  /** The start in Riyadh time: 'YYYY-MM-DD' and 'HH:MM'. */
  date: string;
  time: string;
}

export interface FreeSlotQuery {
  /** Search one department, or one doctor. With neither, every doctor. */
  department?: DepartmentCode;
  doctorId?: string;
  /** Instants: free slots starting at or after `from` and before `to`. */
  from: string;
  to: string;
  /** At most this many slots, nearest first. Default 100. */
  limit?: number;
}

/** A slot in any state, as needed just before booking it. */
export interface SlotDetails extends FreeSlot {
  status: "free" | "busy";
}

export interface PatientRecord {
  id: string;
  /** As written in the hospital system. */
  name: string;
  /** International form, e.g. "+966500000123". */
  phone: string;
}

export interface AppointmentDetails {
  /** The hospital system's id for the appointment. */
  id: string;
  /** Our reference, e.g. "DFC-K7PX". */
  reference: string;
  status: "booked" | "cancelled";
  slotId: string;
  doctorId: string;
  start: string;
  end: string;
  /** The start in Riyadh time. */
  date: string;
  time: string;
  reason: string;
  patient: PatientRecord;
}

export interface BookingRequest {
  slotId: string;
  /** An existing patient record (the tool decided the name matches), or a new patient to create with the booking. */
  patient: { kind: "existing"; record: PatientRecord } | { kind: "new"; name: string; phone: string };
  /** A fresh reference such as "DFC-7K2Q" that findAppointmentByReference doesn't know yet. */
  reference: string;
  reason: string;
}

export type BookingResult =
  | { status: "booked"; appointment: AppointmentDetails }
  /** Someone else booked the slot first. Nothing was written, not even the new patient. */
  | { status: "slot_taken" }
  | { status: "slot_not_found" };

export type CancelResult =
  | { status: "cancelled"; appointment: AppointmentDetails }
  | { status: "already_cancelled" }
  | { status: "not_found" }
  /** The appointment changed while we were cancelling it. Nothing was written; trying again is safe. */
  | { status: "conflict" };

export type RescheduleResult =
  | { status: "rescheduled"; appointment: AppointmentDetails }
  | { status: "slot_taken" }
  | { status: "slot_not_found" }
  /** Only booked appointments can move. */
  | { status: "not_booked" }
  | { status: "not_found" }
  | { status: "conflict" };

export interface SchedulingSystem {
  findDoctors(filter: DoctorFilter): Promise<Doctor[]>;

  /** Free slots in the window, nearest first. */
  findFreeSlots(query: FreeSlotQuery): Promise<FreeSlot[]>;

  /** A slot in any state, or null when it doesn't exist. */
  getSlot(slotId: string): Promise<SlotDetails | null>;

  /** Every patient record with this phone number (several people can share a phone). */
  findPatientsByPhone(phone: string): Promise<PatientRecord[]>;

  findAppointmentByReference(reference: string): Promise<AppointmentDetails | null>;

  /** Booked appointments of these patients that start at or after `now`. */
  countUpcomingAppointments(patientIds: string[], now: Date): Promise<number>;

  /**
   * Books the slot only if it is still free, as one all-or-nothing step: of several bookings
   * racing for one slot, exactly one succeeds and the others get slot_taken.
   */
  bookAppointment(request: BookingRequest): Promise<BookingResult>;

  /** Cancels the appointment and frees its slot, as one step. */
  cancelAppointment(appointmentId: string): Promise<CancelResult>;

  /** Moves the appointment to another free slot and frees the old one, as one step. The reference stays. */
  rescheduleAppointment(appointmentId: string, newSlotId: string): Promise<RescheduleResult>;

  // ---- For the staff dashboard ----

  /** Booked appointments that start in [from, to), soonest first. */
  listAppointments(from: string, to: string): Promise<AppointmentDetails[]>;

  /** Every slot, free or busy, that starts in [from, to), soonest first: the free/busy grid. */
  listSlots(from: string, to: string): Promise<SlotDetails[]>;
}

/** Default for FreeSlotQuery.limit. */
export const DEFAULT_SLOT_LIMIT = 100;
