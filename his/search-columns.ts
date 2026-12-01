// The fields searches need, copied out of a resource into columns of the `resources` table.
// FHIR servers do the same in general (HAPI keeps whole index tables for it); this server copies
// only what its CapabilityStatement says it can search on.

import { idFromReference } from "../fhir/references.ts";
import type { ClinicResource } from "../fhir/types.ts";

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

/** An instant in UTC with milliseconds, e.g. "2026-12-10T13:40:00.000Z". Values in this form sort and compare as text. */
export function toUtc(instant: string): string {
  return new Date(instant).toISOString();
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
