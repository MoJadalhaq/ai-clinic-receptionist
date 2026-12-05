// The code systems and identifier systems this project uses, in one place.
//
// Rule from the brief: use a real code system only where the code was checked against the
// official value set; otherwise use our own local code system. Never invent a code and label it SNOMED.

import type { DepartmentCode } from "../shared/types.ts";
import type { Coding } from "./types.ts";

/** Our own code system for the clinic's departments. The URL only names the system; it doesn't need to resolve. */
export const DEPARTMENT_SYSTEM = "https://clinic.jadalhaq.com/fhir/CodeSystem/departments";

/** Who issues appointment references such as DFC-7K2Q: this receptionist. */
export const APPOINTMENT_REFERENCE_SYSTEM = "https://clinic.jadalhaq.com/fhir/sid/appointment-reference";

export const SNOMED_SYSTEM = "http://snomed.info/sct";

/** Language tags such as "ar" and "en" (BCP-47), the system FHIR uses for Practitioner.communication. */
export const LANGUAGE_SYSTEM = "urn:ietf:bcp:47";

/** Core FHIR extension that attaches a translation to a text field. Draft status, maturity level 1. */
export const TRANSLATION_EXTENSION = "http://hl7.org/fhir/StructureDefinition/translation";

/**
 * SNOMED CT "practice setting" codes for each department, which FHIR R4 prefers for
 * PractitionerRole.specialty and HealthcareService.specialty.
 *
 * Source: FHIR R4 Practice Setting Code Value Set, checked 2026-11-29:
 * https://hl7.org/fhir/R4/valueset-c80-practice-codes.html
 */
export const PRACTICE_SETTING_CODES: Record<DepartmentCode, Coding | null> = {
  "general-practice": { system: SNOMED_SYSTEM, code: "394814009", display: "General practice" },
  // The value set lists pediatric subspecialties (pediatric cardiology, pediatric surgery...)
  // but no plain pediatrics code, so this department carries only our local code.
  pediatrics: null,
  dermatology: { system: SNOMED_SYSTEM, code: "394582007", display: "Dermatology" },
  dentistry: { system: SNOMED_SYSTEM, code: "394812008", display: "Dental medicine specialties" },
  obgyn: { system: SNOMED_SYSTEM, code: "394585009", display: "Obstetrics and gynecology" },
  ent: { system: SNOMED_SYSTEM, code: "418960008", display: "Otolaryngology" },
};

/** English names of the language tags our doctors use, for the `display` of each coding. */
export const LANGUAGE_NAMES: Record<string, string> = {
  ar: "Arabic",
  en: "English",
  fr: "French",
  tl: "Tagalog",
  ur: "Urdu",
};
