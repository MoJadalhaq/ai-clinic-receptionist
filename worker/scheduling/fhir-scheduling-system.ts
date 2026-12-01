// The scheduling system, spoken in FHIR R4 to any FHIR server.
//
// Configured, not hard-coded (docs/PLAN.md, decision 3): pointing the receptionist at another FHIR
// server means passing another baseUrl, fetch and auth. Locally that is HAPI FHIR in Docker; on the
// live site it is the Demo HIS behind a service binding (Phase 4).
//
// Writes never happen one resource at a time. Booking, cancelling and rescheduling are each one
// transaction Bundle, and every update in it carries If-Match with the version we just read.
// If anyone changed one of those resources in between, the server refuses the whole Bundle and
// nothing is written (decision 6, proven against HAPI in test/hapi).

import { APPOINTMENT_REFERENCE_SYSTEM } from "../../fhir/codes.ts";
import type { Appointment, BundleEntry, ClinicResource, CodeableConcept, Patient, Practitioner, PractitionerRole, Reference, Schedule, Slot } from "../../fhir/types.ts";
import { riyadhDateAndTime } from "../domain/dates.ts";
import { matchesFilter } from "./doctor-filter.ts";
import { FhirClient, ifMatch } from "./fhir/client.ts";
import type { FhirClientConfig } from "./fhir/client.ts";
import { parseFreeSlots } from "./fhir/free-slots.ts";
import {
  idFromReference,
  minutesBetween,
  newAppointment,
  newPatient,
  participants,
  toAppointmentDetails,
  toDoctor,
  toPatientRecord,
  withoutMeta,
} from "./fhir/mapping.ts";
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

/** One doctor with the FHIR ids the adapter needs to book them. */
interface DirectoryEntry {
  doctor: Doctor;
  roleId: string;
  scheduleId: string;
  /** The department as the hospital codes it (the role's specialty), copied onto new appointments. */
  serviceType: CodeableConcept[];
  location?: Reference;
}

interface Directory {
  entries: DirectoryEntry[];
  bySchedule: Map<string, DirectoryEntry>;
}

/** Slot searches fetch at most this many pages (of up to 100 slots each). */
const MAX_SLOT_PAGES = 3;
/** The staff views read a week at a time: a few pages at most, even with small server page sizes. */
const MAX_STAFF_PAGES = 10;
/** Booking reads the slot and sends the transaction; after a conflict it tries once more. */
const MAX_BOOKING_ATTEMPTS = 2;
const CANCELLATION_REASON = "Cancelled by the patient through the AI receptionist";

export function createFhirSchedulingSystem(config: FhirClientConfig): FhirSchedulingSystem {
  return new FhirSchedulingSystem(new FhirClient(config));
}

export class FhirSchedulingSystem implements SchedulingSystem {
  private readonly client: FhirClient;
  private directoryLoad: Promise<Directory> | null = null;

  constructor(client: FhirClient) {
    this.client = client;
  }

  async findDoctors(filter: DoctorFilter): Promise<Doctor[]> {
    const directory = await this.directory();
    return directory.entries.map((entry) => entry.doctor).filter((doctor) => matchesFilter(doctor, filter));
  }

  async findFreeSlots(query: FreeSlotQuery): Promise<FreeSlot[]> {
    const directory = await this.directory();
    const entries = directory.entries.filter((entry) =>
      query.doctorId ? entry.doctor.id === query.doctorId : !query.department || entry.doctor.department === query.department,
    );
    if (entries.length === 0) return [];

    const limit = query.limit ?? DEFAULT_SLOT_LIMIT;
    const doctorBySchedule = new Map(entries.map((entry) => [entry.scheduleId, entry.doctor.id]));
    const slots: FreeSlot[] = [];
    let page: Awaited<ReturnType<FhirClient["search"]>> | null = await this.client.search("Slot", {
      // A comma means OR: slots in any of these schedules.
      schedule: entries.map((entry) => `Schedule/${entry.scheduleId}`).join(","),
      status: "free",
      start: [`ge${query.from}`, `lt${query.to}`],
      _sort: "start",
      _count: String(Math.min(limit, 100)),
    });
    for (let pages = 1; page && slots.length < limit; pages++) {
      slots.push(...parseFreeSlots(page, doctorBySchedule));
      page = pages < MAX_SLOT_PAGES && slots.length < limit ? await this.client.nextPage(page) : null;
    }
    return slots.slice(0, limit);
  }

  async getSlot(slotId: string): Promise<SlotDetails | null> {
    const [directory, read] = await Promise.all([this.directory(), this.client.read<Slot>("Slot", slotId)]);
    if (!read) return null;
    const entry = directory.bySchedule.get(idFromReference(read.resource.schedule.reference, "Schedule") ?? "");
    return entry ? slotDetails(read.resource, entry.doctor.id) : null;
  }

  async findPatientsByPhone(phone: string): Promise<PatientRecord[]> {
    const { matches } = await this.client.searchAll<Patient>("Patient", { phone }, 1);
    return matches.map(toPatientRecord);
  }

  async findAppointmentByReference(reference: string): Promise<AppointmentDetails | null> {
    const found = await this.appointmentWithPatient({ identifier: `${APPOINTMENT_REFERENCE_SYSTEM}|${reference}` });
    return found?.details ?? null;
  }

  async countUpcomingAppointments(patientIds: string[], now: Date): Promise<number> {
    if (patientIds.length === 0) return 0;
    // _summary=count asks only for the number of matches, not the appointments themselves.
    const result = await this.client.search("Appointment", {
      patient: patientIds.map((id) => `Patient/${id}`).join(","),
      status: "booked",
      date: `ge${now.toISOString()}`,
      _summary: "count",
    });
    return result.total ?? 0;
  }

  async bookAppointment(request: BookingRequest): Promise<BookingResult> {
    const directory = await this.directory();

    for (let attempt = 1; attempt <= MAX_BOOKING_ATTEMPTS; attempt++) {
      const read = await this.client.read<Slot>("Slot", request.slotId);
      if (!read) return { status: "slot_not_found" };
      if (read.resource.status !== "free") return { status: "slot_taken" };
      const entry = directory.bySchedule.get(idFromReference(read.resource.schedule.reference, "Schedule") ?? "");
      if (!entry) return { status: "slot_not_found" };

      const entries = bookingEntries(request, read.resource, read.version, entry);
      const result = await this.client.transaction(entries);
      // Someone changed the slot between our read and our write. Read it again: if it is now
      // busy, it's gone (the usual case); if it is somehow still free, try once more.
      if (!result.ok) continue;

      const appointmentLocation = result.bundle.entry?.[entries.length - 2]?.response?.location;
      const patientLocation = request.patient.kind === "new" ? result.bundle.entry?.[0]?.response?.location : undefined;
      const patient: PatientRecord =
        request.patient.kind === "existing"
          ? request.patient.record
          : { id: idFromReference(patientLocation, "Patient") ?? "", name: request.patient.name, phone: request.patient.phone };
      const slot = slotDetails(read.resource, entry.doctor.id);
      return {
        status: "booked",
        appointment: {
          id: idFromReference(appointmentLocation, "Appointment") ?? "",
          reference: request.reference,
          status: "booked",
          slotId: slot.slotId,
          doctorId: slot.doctorId,
          start: slot.start,
          end: slot.end,
          date: slot.date,
          time: slot.time,
          reason: request.reason,
          patient,
        },
      };
    }
    return { status: "slot_taken" };
  }

  async cancelAppointment(appointmentId: string): Promise<CancelResult> {
    const found = await this.appointmentWithPatient({ _id: appointmentId });
    if (!found) return { status: "not_found" };
    if (found.details.status === "cancelled") return { status: "already_cancelled" };

    const slot = await this.client.read<Slot>("Slot", found.details.slotId);
    const cancelled: Appointment = {
      ...withoutMeta(found.appointment),
      status: "cancelled",
      cancelationReason: { text: CANCELLATION_REASON },
    };
    const entries: BundleEntry<ClinicResource>[] = [update(cancelled, found.version)];
    if (slot) entries.push(update({ ...withoutMeta(slot.resource), status: "free" }, slot.version));

    const result = await this.client.transaction(entries);
    if (!result.ok) return { status: "conflict" };
    return { status: "cancelled", appointment: { ...found.details, status: "cancelled" } };
  }

  async rescheduleAppointment(appointmentId: string, newSlotId: string): Promise<RescheduleResult> {
    const directory = await this.directory();
    const found = await this.appointmentWithPatient({ _id: appointmentId });
    if (!found) return { status: "not_found" };
    if (found.details.status !== "booked") return { status: "not_booked" };
    if (newSlotId === found.details.slotId) return { status: "rescheduled", appointment: found.details };

    const [newSlot, oldSlot] = await Promise.all([
      this.client.read<Slot>("Slot", newSlotId),
      this.client.read<Slot>("Slot", found.details.slotId),
    ]);
    if (!newSlot) return { status: "slot_not_found" };
    if (newSlot.resource.status !== "free") return { status: "slot_taken" };
    const entry = directory.bySchedule.get(idFromReference(newSlot.resource.schedule.reference, "Schedule") ?? "");
    if (!entry) return { status: "slot_not_found" };

    const patientReference = found.appointment.participant.find((participant) =>
      idFromReference(participant.actor.reference, "Patient"),
    )?.actor;
    const moved: Appointment = {
      ...withoutMeta(found.appointment),
      start: newSlot.resource.start,
      end: newSlot.resource.end,
      minutesDuration: minutesBetween(newSlot.resource.start, newSlot.resource.end),
      slot: [{ reference: `Slot/${newSlotId}` }],
      serviceType: entry.serviceType,
      participant: participants(patientReference ?? { reference: `Patient/${found.details.patient.id}` }, entry.doctor, entry.location),
    };
    const entries: BundleEntry<ClinicResource>[] = [
      update(moved, found.version),
      update({ ...withoutMeta(newSlot.resource), status: "busy" }, newSlot.version),
    ];
    if (oldSlot) entries.push(update({ ...withoutMeta(oldSlot.resource), status: "free" }, oldSlot.version));

    const result = await this.client.transaction(entries);
    if (!result.ok) {
      const now = await this.client.read<Slot>("Slot", newSlotId);
      return now?.resource.status === "free" ? { status: "conflict" } : { status: "slot_taken" };
    }
    const slot = slotDetails(newSlot.resource, entry.doctor.id);
    return {
      status: "rescheduled",
      appointment: { ...found.details, slotId: newSlotId, doctorId: slot.doctorId, start: slot.start, end: slot.end, date: slot.date, time: slot.time },
    };
  }

  async listAppointments(from: string, to: string): Promise<AppointmentDetails[]> {
    const { matches, included } = await this.client.searchAll<Appointment>(
      "Appointment",
      // 100 per page: on the Demo HIS a page of 200 with their patients cost 11 ms of CPU, over the
      // Free plan's 10 ms per request, and the dashboard asks every minute.
      { date: [`ge${from}`, `lt${to}`], status: "booked", _include: "Appointment:patient", _sort: "date", _count: "100" },
      MAX_STAFF_PAGES,
    );
    const patients = new Map(included.filter((resource): resource is Patient => resource.resourceType === "Patient").map((patient) => [patient.id, patient]));
    return matches.flatMap((appointment) => {
      const patientId = appointment.participant.map((participant) => idFromReference(participant.actor.reference, "Patient")).find(Boolean);
      const patient = patients.get(patientId ?? "");
      const details = patient ? toAppointmentDetails(appointment, patient) : null;
      return details ? [details] : [];
    });
  }

  async listSlots(from: string, to: string): Promise<SlotDetails[]> {
    const directory = await this.directory();
    // No schedules (an empty hospital system, before the first reset): nothing to search, and an
    // empty `schedule=` is rightly refused by a strict server. Found in production.
    if (directory.entries.length === 0) return [];
    const { matches } = await this.client.searchAll<Slot>(
      "Slot",
      {
        schedule: directory.entries.map((entry) => `Schedule/${entry.scheduleId}`).join(","),
        start: [`ge${from}`, `lt${to}`],
        _sort: "start",
        // A week is about 1,100 slots. Servers cap page sizes (HAPI's default cap is lower), and
        // searchAll follows the next-page links for the rest. 500 per page keeps each request of the
        // Demo HIS well inside the Free plan's 10 ms of CPU (a page of 1,000 measured 7 ms).
        _count: "500",
      },
      MAX_STAFF_PAGES,
    );
    return matches.flatMap((slot) => {
      const entry = directory.bySchedule.get(idFromReference(slot.schedule.reference, "Schedule") ?? "");
      return entry ? [slotDetails(slot, entry.doctor.id)] : [];
    });
  }

  /**
   * The clinic's doctors with their PractitionerRole and Schedule ids, loaded once per instance
   * (one instance serves one chat turn). It's a dozen doctors and changes rarely, so two searches
   * up front beat looking up a doctor's role and schedule on every call.
   */
  private directory(): Promise<Directory> {
    this.directoryLoad ??= loadDirectory(this.client).catch((error: unknown) => {
      this.directoryLoad = null; // Let the next call try again instead of failing forever.
      throw error;
    });
    return this.directoryLoad;
  }

  /** One Appointment with its Patient, found by any search parameters (_id, identifier). */
  private async appointmentWithPatient(
    params: Record<string, string>,
  ): Promise<{ appointment: Appointment; version: string; details: AppointmentDetails } | null> {
    const { matches, included } = await this.client.searchAll<Appointment>(
      "Appointment",
      { ...params, _include: "Appointment:patient" },
      1,
    );
    const appointment = matches[0];
    if (!appointment) return null;
    const patientId = appointment.participant.map((participant) => idFromReference(participant.actor.reference, "Patient")).find(Boolean);
    const patient = included.find((resource): resource is Patient => resource.resourceType === "Patient" && resource.id === patientId);
    const details = patient ? toAppointmentDetails(appointment, patient) : null;
    return details ? { appointment, version: appointment.meta?.versionId ?? "", details } : null;
  }
}

async function loadDirectory(client: FhirClient): Promise<Directory> {
  const [roles, schedules] = await Promise.all([
    // _include returns each role's Practitioner in the same response.
    client.searchAll<PractitionerRole>("PractitionerRole", { active: "true", _include: "PractitionerRole:practitioner", _count: "100" }),
    client.searchAll<Schedule>("Schedule", { active: "true", _count: "100" }),
  ]);

  const practitioners = new Map(
    roles.included.filter((resource): resource is Practitioner => resource.resourceType === "Practitioner").map((practitioner) => [practitioner.id, practitioner]),
  );
  const scheduleByRole = new Map<string, string>();
  for (const schedule of schedules.matches) {
    for (const actor of schedule.actor) {
      const roleId = idFromReference(actor.reference, "PractitionerRole");
      if (roleId && schedule.id) scheduleByRole.set(roleId, schedule.id);
    }
  }

  const entries: DirectoryEntry[] = [];
  for (const role of roles.matches) {
    const practitioner = practitioners.get(idFromReference(role.practitioner.reference, "Practitioner") ?? "");
    const scheduleId = role.id ? scheduleByRole.get(role.id) : undefined;
    const doctor = practitioner ? toDoctor(practitioner, role) : null;
    // A role with no Practitioner, no calendar or no department we know can't be booked.
    if (!doctor || !role.id || !scheduleId) continue;
    entries.push({ doctor, roleId: role.id, scheduleId, serviceType: role.specialty ?? [], location: role.location?.[0] });
  }
  return { entries, bySchedule: new Map(entries.map((entry) => [entry.scheduleId, entry])) };
}

/**
 * The booking transaction: [new Patient,] new Appointment, Slot marked busy only if it is
 * still at `slotVersion`. A new Patient goes in the same Bundle so a lost race leaves no
 * stray patient record behind: the temporary urn:uuid id links it to the Appointment.
 */
function bookingEntries(request: BookingRequest, slot: Slot, slotVersion: string, entry: DirectoryEntry): BundleEntry<ClinicResource>[] {
  const entries: BundleEntry<ClinicResource>[] = [];
  let patientReference: Reference;
  if (request.patient.kind === "existing") {
    patientReference = { reference: `Patient/${request.patient.record.id}`, display: request.patient.record.name };
  } else {
    const fullUrl = `urn:uuid:${crypto.randomUUID()}`;
    entries.push({ fullUrl, resource: newPatient(request.patient.name, request.patient.phone), request: { method: "POST", url: "Patient" } });
    patientReference = { reference: fullUrl, display: request.patient.name };
  }
  entries.push({
    resource: newAppointment({
      reference: request.reference,
      reason: request.reason,
      slotId: request.slotId,
      start: slot.start,
      end: slot.end,
      patientReference,
      doctor: entry.doctor,
      serviceType: entry.serviceType,
      location: entry.location,
      now: new Date(),
    }),
    request: { method: "POST", url: "Appointment" },
  });
  entries.push(update({ ...withoutMeta(slot), status: "busy" }, slotVersion));
  return entries;
}

/** A transaction entry that replaces the resource, only if it is still at `version`. */
function update(resource: ClinicResource, version: string): BundleEntry<ClinicResource> {
  return { resource, request: { method: "PUT", url: `${resource.resourceType}/${resource.id}`, ifMatch: ifMatch(version) } };
}

function slotDetails(slot: Slot, doctorId: string): SlotDetails {
  return {
    slotId: slot.id ?? "",
    doctorId,
    start: slot.start,
    end: slot.end,
    ...riyadhDateAndTime(slot.start),
    status: slot.status === "free" ? "free" : "busy",
  };
}
