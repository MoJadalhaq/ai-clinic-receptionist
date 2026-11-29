import { nameContains } from "../domain/names.ts";
import type { Doctor, DoctorFilter } from "./scheduling-system.ts";

/**
 * Whether a doctor matches every filter that is set.
 *
 * Both implementations filter in code rather than on the server. A clinic has a handful of
 * doctors, so one search for all of them is cheap, and FHIR's `name` search couldn't do this
 * anyway: it matches the start of English name parts, while patients write "ليلى" or "al harbi".
 */
export function matchesFilter(doctor: Doctor, filter: DoctorFilter): boolean {
  if (filter.department && doctor.department !== filter.department) return false;
  if (filter.gender && doctor.gender !== filter.gender) return false;
  if (filter.language && !doctor.languages.includes(filter.language)) return false;
  if (filter.name && !nameContains(doctor.nameEn, filter.name) && !nameContains(doctor.nameAr, filter.name)) return false;
  return true;
}
