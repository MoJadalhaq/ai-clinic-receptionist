// How slots and appointments are shown to the model (and, for appointments, on the chat card).
//
// Every date carries its weekday in both languages, and every doctor and department its name in
// both languages, so the model can read details back in the patient's language without working
// anything out itself.

import type { AppointmentCard } from "../../shared/api-types.ts";
import { findDepartment } from "../../seed/clinic.ts";
import { addDays, riyadhDateAndTime, riyadhInstant, WEEKDAY_NAMES_AR, WEEKDAY_NAMES_EN, weekdayOf } from "../domain/dates.ts";
import { isInPartOfDay } from "../domain/parts-of-day.ts";
import type { PartOfDay } from "../domain/parts-of-day.ts";
import type { AppointmentDetails, Doctor, FreeSlot, SchedulingSystem } from "../scheduling/scheduling-system.ts";

export interface SlotView {
  slot_id: string;
  date: string;
  weekday_en: string;
  weekday_ar: string;
  time: string;
}

export interface DoctorSlots {
  doctor_id: string;
  doctor_name_en: string;
  doctor_name_ar: string;
  department_en: string;
  department_ar: string;
  slots: SlotView[];
}

export function slotView(slot: FreeSlot): SlotView {
  return { slot_id: slot.slotId, date: slot.date, ...weekdayNames(slot.date), time: slot.time };
}

export function weekdayNames(date: string): { weekday_en: string; weekday_ar: string } {
  const weekday = weekdayOf(date);
  return { weekday_en: WEEKDAY_NAMES_EN[weekday]!, weekday_ar: WEEKDAY_NAMES_AR[weekday]! };
}

/** Slots grouped under their doctor. Groups keep the order of each doctor's first (nearest) slot. */
export function groupByDoctor(slots: FreeSlot[], doctors: Doctor[]): DoctorSlots[] {
  const groups = new Map<string, DoctorSlots>();
  for (const slot of slots) {
    const doctor = doctors.find((candidate) => candidate.id === slot.doctorId);
    if (!doctor) continue;
    let group = groups.get(doctor.id);
    if (!group) {
      const department = findDepartment(doctor.department);
      group = {
        doctor_id: doctor.id,
        doctor_name_en: doctor.nameEn,
        doctor_name_ar: doctor.nameAr,
        department_en: department.nameEn,
        department_ar: department.nameAr,
        slots: [],
      };
      groups.set(doctor.id, group);
    }
    group.slots.push(slotView(slot));
  }
  return [...groups.values()];
}

/** An appointment as the model and the chat card see it. */
export function appointmentCard(appointment: AppointmentDetails, doctor: Doctor): AppointmentCard {
  const department = findDepartment(doctor.department);
  return {
    reference: appointment.reference,
    status: appointment.status,
    doctor_id: doctor.id,
    doctor_name_en: doctor.nameEn,
    doctor_name_ar: doctor.nameAr,
    department: doctor.department,
    department_en: department.nameEn,
    department_ar: department.nameAr,
    date: appointment.date,
    ...weekdayNames(appointment.date),
    time: appointment.time,
    end_time: riyadhDateAndTime(appointment.end).time,
    patient_name: appointment.patient.name,
    reason: appointment.reason,
  };
}

export interface SlotSearch {
  department?: Doctor["department"];
  doctorId?: string;
  partOfDay?: PartOfDay | null;
}

/** How many free slots find_free_slots offers at once: enough to choose from, few enough to read out. */
export const SLOTS_OFFERED = 6;
/** When filtering by part of day, ask the hospital system for more, then keep the matching ones. */
const SEARCH_LIMIT_WITH_PART_OF_DAY = 300;

/** The nearest `count` free slots in [from, to), optionally only in one part of the day. */
export async function searchFreeSlots(
  scheduling: SchedulingSystem,
  search: SlotSearch,
  from: string,
  to: string,
  count: number,
): Promise<FreeSlot[]> {
  const slots = await scheduling.findFreeSlots({
    department: search.department,
    doctorId: search.doctorId,
    from,
    to,
    limit: search.partOfDay ? SEARCH_LIMIT_WITH_PART_OF_DAY : count,
  });
  const partOfDay = search.partOfDay;
  return (partOfDay ? slots.filter((slot) => isInPartOfDay(slot.time, partOfDay)) : slots).slice(0, count);
}

/**
 * Up to 3 free slots to offer instead of what didn't work, in the 7 days from `fromDate`
 * (or from now, if later): the same doctor's first, then other doctors in the department.
 * The doctor's own slots stay first even when another doctor has an earlier one: the patient
 * may have chosen that doctor on purpose (a female doctor, a language).
 */
export async function alternatives(
  scheduling: SchedulingSystem,
  search: SlotSearch,
  fromDate: string,
  now: Date,
  exceptSlotId?: string,
): Promise<FreeSlot[]> {
  const start = Math.max(Date.parse(riyadhInstant(fromDate, "00:00")), now.getTime());
  const from = new Date(start).toISOString();
  const to = riyadhInstant(addDays(fromDate, 7), "00:00");
  const keep = (slot: FreeSlot) => slot.slotId !== exceptSlotId;

  const found = search.doctorId ? (await searchFreeSlots(scheduling, search, from, to, 4)).filter(keep) : [];
  if (found.length < 3 && search.department) {
    const others = await searchFreeSlots(scheduling, { department: search.department, partOfDay: search.partOfDay }, from, to, 6);
    for (const slot of others.filter(keep)) {
      if (!found.some((existing) => existing.slotId === slot.slotId)) found.push(slot);
    }
  }
  return found.slice(0, 3);
}
