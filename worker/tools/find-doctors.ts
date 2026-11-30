import { LANGUAGE_NAMES } from "../../fhir/codes.ts";
import { findDepartment } from "../../seed/clinic.ts";
import { DEPARTMENT_CODES } from "../../shared/types.ts";
import { ArgReader, invalidArguments } from "./args.ts";
import type { ToolContext, ToolResult } from "./tool-types.ts";

/**
 * find_doctors(department?, gender?, language?, name?)
 *
 * The clinic's doctors, live from the hospital system, matching every filter given.
 * "أبغى دكتورة" becomes gender "female"; "a GP who speaks Urdu" becomes department and language.
 */
export async function findDoctors(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const args = new ArgReader(rawArgs);
  const department = args.optionalOneOf("department", DEPARTMENT_CODES);
  const gender = args.optionalOneOf("gender", ["female", "male"] as const);
  const language = args.optionalString("language", 30);
  const name = args.optionalString("name", 80);
  if (args.problems.length > 0) return invalidArguments(args.problems);

  const languageCode = language ? toLanguageCode(language) : undefined;
  const doctors = await ctx.scheduling.findDoctors({
    department: department ?? undefined,
    gender: gender ?? undefined,
    language: languageCode,
    name: name ?? undefined,
  });

  return {
    ok: true,
    doctors: doctors.map((doctor) => {
      const departmentNames = findDepartment(doctor.department);
      return {
        doctor_id: doctor.id,
        name_en: doctor.nameEn,
        name_ar: doctor.nameAr,
        gender: doctor.gender,
        department: doctor.department,
        department_en: departmentNames.nameEn,
        department_ar: departmentNames.nameAr,
        languages: doctor.languages.map((code) => LANGUAGE_NAMES[code] ?? code),
      };
    }),
    ...(doctors.length === 0 && {
      note: "No doctor matches all of these. Tell the patient, and offer the nearest alternative: drop one filter (another doctor in the department, or without the language) and call find_doctors again.",
    }),
  };
}

/** "ur", "UR" or "Urdu" → "ur". The model is asked for codes, but names are an easy slip to forgive. */
function toLanguageCode(language: string): string {
  const text = language.trim().toLowerCase();
  const byName = Object.entries(LANGUAGE_NAMES).find(([, englishName]) => englishName.toLowerCase() === text);
  return byName ? byName[0] : text;
}
