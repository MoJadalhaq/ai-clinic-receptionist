// The fields searches need, copied out of a resource into columns of the `resources` table.
// FHIR servers do the same in general (HAPI keeps whole index tables for it); this server copies
// only what its CapabilityStatement says it can search on.

import { idFromReference } from "../fhir/references.ts";
import type { ClinicResource } from "../fhir/types.ts";
import { addDays, dateOfEpochDay, epochDay } from "../worker/domain/dates.ts";

export interface SearchColumns {
  active: number | null;
  status: string | null;
  start_utc: string | null;
  phone: string | null;
  identifier: string | null;
  patient_id: string | null;
  practitioner_id: string | null;
}

const NONE: SearchColumns = {
  active: null,
  status: null,
  start_utc: null,
  phone: null,
  identifier: null,
  patient_id: null,
  practitioner_id: null,
};

/** A whole-second instant in Riyadh time, the form every seed and adapter instant takes. */
const RIYADH_INSTANT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)\+03:00$/;

/**
 * An instant in UTC with milliseconds, e.g. "2026-12-10T13:40:00.000Z". Values in this form sort and
 * compare as text. Riyadh instants are shifted by 3 hours with string arithmetic: a reset writes
 * one per slot, and Date's parse-and-format was the largest single cost on a cold isolate.
 * Anything else goes through Date. A test checks both give the same text.
 */
export function toUtc(instant: string): string {
  const match = RIYADH_INSTANT.exec(instant);
  const [, date, hours, minutes, seconds] = (match ?? []) as unknown as [string, string, string, string, string];
  // Not a Riyadh instant, or not a real date (2026-02-30): Date decides, and throws as before.
  if (!match || dateOfEpochDay(epochDay(date)) !== date) return new Date(instant).toISOString();
  const utcHours = Number(hours) - 3;
  const utcDate = utcHours < 0 ? addDays(date, -1) : date;
  const hh = (utcHours + 24) % 24;
  return `${utcDate}T${hh < 10 ? "0" : ""}${hh}:${minutes}:${seconds}.000Z`;
}

export function searchColumns(resource: ClinicResource): SearchColumns {
  switch (resource.resourceType) {
    case "PractitionerRole":
      return { ...NONE, active: resource.active ? 1 : 0, practitioner_id: idFromReference(resource.practitioner?.reference, "Practitioner") };
    case "Schedule":
      return { ...NONE, active: resource.active ? 1 : 0 };
    case "Patient":
      return { ...NONE, phone: resource.telecom?.find((contact) => contact.system === "phone")?.value ?? null };
    case "Appointment": {
      const identifier = resource.identifier?.[0];
      const actors = resource.participant.map((participant) => participant.actor.reference);
      return {
        ...NONE,
        status: resource.status,
        start_utc: resource.start ? toUtc(resource.start) : null,
        identifier: identifier ? `${identifier.system}|${identifier.value}` : null,
        patient_id: actors.map((reference) => idFromReference(reference, "Patient")).find(Boolean) ?? null,
        practitioner_id: actors.map((reference) => idFromReference(reference, "Practitioner")).find(Boolean) ?? null,
      };
    }
    default:
      return NONE;
  }
}
