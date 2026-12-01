// The scheduling system as plain JavaScript maps, loaded from the demo seed.
//
// Used by unit tests, the evals and the terminal chat: no Docker, no network, instant.
// It must behave exactly like the FHIR implementation, which the shared contract suite checks.
//
// Every method that changes data does its checks and its writes with no `await` in between.
// JavaScript runs one piece of code at a time, so nothing else can sneak in halfway: that is
// this implementation's version of the FHIR transaction with If-Match.

import { doctorNameEn, DOCTORS } from "../../seed/clinic.ts";
import type { ClinicSeed } from "../../seed/generate.ts";
import { riyadhDateAndTime } from "../domain/dates.ts";
import { matchesFilter } from "./doctor-filter.ts";
import { DEFAULT_SLOT_LIMIT } from "./scheduling-system.ts";
import type {
  AppointmentDetails,
  BookingRequest,
  BookingResult,
  CancelResult,
  Doctor,
  DoctorFilter,
  FreeSlot,
  FreeSlotQuery,
  PatientRecord,
  RescheduleResult,
  SchedulingSystem,
  SlotDetails,
} from "./scheduling-system.ts";

interface StoredSlot {
  id: string;
  doctorId: string;
  start: string;
  end: string;
  status: "free" | "busy";
}

interface StoredAppointment {
  id: string;
  reference: string;
  status: "booked" | "cancelled";
  slotId: string;
  patientId: string;
  reason: string;
}

export class MemorySchedulingSystem implements SchedulingSystem {
  private readonly doctors: Doctor[];
  private readonly slots = new Map<string, StoredSlot>();
  private readonly patients = new Map<string, PatientRecord>();
  private readonly appointments = new Map<string, StoredAppointment>();
  private nextId = 1;

  constructor(seed: ClinicSeed) {
    this.doctors = DOCTORS.map((doctor) => ({
      id: doctor.id,
      department: doctor.department,
      nameEn: doctorNameEn(doctor),
      nameAr: doctor.nameAr,
      gender: doctor.gender,
      languages: [...doctor.languages],
    }));
    for (const slot of seed.slots) this.slots.set(slot.id, { ...slot });
    for (const patient of seed.patients) this.patients.set(patient.id, { id: patient.id, name: patient.name, phone: patient.phone });
    for (const appointment of seed.appointments) {
      this.appointments.set(appointment.id, {
        id: appointment.id,
        reference: appointment.reference,
        status: "booked",
        slotId: appointment.slotId,
        patientId: appointment.patientId,
        reason: appointment.reason,
      });
    }
  }

  async findDoctors(filter: DoctorFilter): Promise<Doctor[]> {
    return this.doctors.filter((doctor) => matchesFilter(doctor, filter));
  }

  async findFreeSlots(query: FreeSlotQuery): Promise<FreeSlot[]> {
    const doctorIds = new Set(
      this.doctors
        .filter((doctor) => (query.doctorId ? doctor.id === query.doctorId : !query.department || doctor.department === query.department))
        .map((doctor) => doctor.id),
    );
    const from = Date.parse(query.from);
    const to = Date.parse(query.to);
    return [...this.slots.values()]
      .filter((slot) => slot.status === "free" && doctorIds.has(slot.doctorId))
      .filter((slot) => Date.parse(slot.start) >= from && Date.parse(slot.start) < to)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
      .slice(0, query.limit ?? DEFAULT_SLOT_LIMIT)
      .map(toFreeSlot);
  }

  async getSlot(slotId: string): Promise<SlotDetails | null> {
    const slot = this.slots.get(slotId);
    return slot ? { ...toFreeSlot(slot), status: slot.status } : null;
  }

  async findPatientsByPhone(phone: string): Promise<PatientRecord[]> {
    return [...this.patients.values()].filter((patient) => patient.phone === phone).map((patient) => ({ ...patient }));
  }

  async findAppointmentByReference(reference: string): Promise<AppointmentDetails | null> {
    const appointment = [...this.appointments.values()].find((candidate) => candidate.reference === reference);
    return appointment ? this.details(appointment) : null;
  }

  async countUpcomingAppointments(patientIds: string[], now: Date): Promise<number> {
    const ids = new Set(patientIds);
    return [...this.appointments.values()].filter(
      (appointment) =>
        appointment.status === "booked" &&
        ids.has(appointment.patientId) &&
        Date.parse(this.slots.get(appointment.slotId)!.start) >= now.getTime(),
    ).length;
  }

  async bookAppointment(request: BookingRequest): Promise<BookingResult> {
    const slot = this.slots.get(request.slotId);
    if (!slot) return { status: "slot_not_found" };
    if (slot.status !== "free") return { status: "slot_taken" };

    // From here on: no await until the end, so the check above still holds when we write.
    let patientId: string;
    if (request.patient.kind === "existing") {
      patientId = request.patient.record.id;
    } else {
      patientId = this.newId("pat-mem");
      this.patients.set(patientId, { id: patientId, name: request.patient.name, phone: request.patient.phone });
    }
    slot.status = "busy";
    const appointment: StoredAppointment = {
      id: this.newId("appt-mem"),
      reference: request.reference,
      status: "booked",
      slotId: slot.id,
      patientId,
      reason: request.reason,
    };
    this.appointments.set(appointment.id, appointment);
    return { status: "booked", appointment: this.details(appointment) };
  }

  async cancelAppointment(appointmentId: string): Promise<CancelResult> {
    const appointment = this.appointments.get(appointmentId);
    if (!appointment) return { status: "not_found" };
    if (appointment.status === "cancelled") return { status: "already_cancelled" };

    appointment.status = "cancelled";
    this.slots.get(appointment.slotId)!.status = "free";
    return { status: "cancelled", appointment: this.details(appointment) };
  }

  async rescheduleAppointment(appointmentId: string, newSlotId: string): Promise<RescheduleResult> {
    const appointment = this.appointments.get(appointmentId);
    if (!appointment) return { status: "not_found" };
    if (appointment.status !== "booked") return { status: "not_booked" };
    if (newSlotId === appointment.slotId) return { status: "rescheduled", appointment: this.details(appointment) };

    const newSlot = this.slots.get(newSlotId);
    if (!newSlot) return { status: "slot_not_found" };
    if (newSlot.status !== "free") return { status: "slot_taken" };

    this.slots.get(appointment.slotId)!.status = "free";
    newSlot.status = "busy";
    appointment.slotId = newSlot.id;
    return { status: "rescheduled", appointment: this.details(appointment) };
  }

  async listAppointments(from: string, to: string): Promise<AppointmentDetails[]> {
    return [...this.appointments.values()]
      .filter((appointment) => appointment.status === "booked" && inWindow(this.slots.get(appointment.slotId)!.start, from, to))
      .map((appointment) => this.details(appointment))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  }

  async listSlots(from: string, to: string): Promise<SlotDetails[]> {
    return [...this.slots.values()]
      .filter((slot) => inWindow(slot.start, from, to))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
      .map((slot) => ({ ...toFreeSlot(slot), status: slot.status }));
  }

  private details(appointment: StoredAppointment): AppointmentDetails {
    const slot = this.slots.get(appointment.slotId)!;
    const patient = this.patients.get(appointment.patientId)!;
    return {
      id: appointment.id,
      reference: appointment.reference,
      status: appointment.status,
      slotId: slot.id,
      doctorId: slot.doctorId,
      start: slot.start,
      end: slot.end,
      ...riyadhDateAndTime(slot.start),
      reason: appointment.reason,
      patient: { ...patient },
    };
  }

  private newId(prefix: string): string {
    return `${prefix}-${this.nextId++}`;
  }
}

function inWindow(start: string, from: string, to: string): boolean {
  const at = Date.parse(start);
  return at >= Date.parse(from) && at < Date.parse(to);
}

function toFreeSlot(slot: StoredSlot): FreeSlot {
  return { slotId: slot.id, doctorId: slot.doctorId, start: slot.start, end: slot.end, ...riyadhDateAndTime(slot.start) };
}
