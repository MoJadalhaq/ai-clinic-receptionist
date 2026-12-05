// The fictional clinic: departments, doctors and their working hours.
//
// Everything here is made up: the clinic, the doctors, their names and the phone number.
// This is plain clinic data with no FHIR in it. seed/to-fhir.ts turns it into FHIR resources
// for HAPI and the Demo HIS, and the in-memory scheduling system reads it directly.

import type { DepartmentCode, Gender } from "../shared/types.ts";
import { MONDAY, SATURDAY, SUNDAY, THURSDAY, TUESDAY, WEDNESDAY } from "../worker/domain/dates.ts";

export const CLINIC = {
  organizationId: "family-clinic",
  locationId: "family-clinic-jeddah",
  nameEn: "Demo Family Clinic, Jeddah",
  nameAr: "عيادة العائلة التجريبية، جدة",
  // Obviously fake, like every phone number in this repo.
  phone: "+966120000000",
} as const;

export type ShiftName = "morning" | "evening";

/** Saturday to Thursday, a morning and an evening shift (evening clinics are common in Saudi). Closed Friday. */
export const SHIFTS: Record<ShiftName, { start: string; end: string }> = {
  morning: { start: "08:00", end: "13:00" },
  evening: { start: "16:00", end: "22:00" },
};

export interface Department {
  code: DepartmentCode;
  nameEn: string;
  nameAr: string;
  /** Length of one appointment, which is also the length of one Slot. */
  appointmentMinutes: number;
}

export const DEPARTMENTS: Department[] = [
  { code: "general-practice", nameEn: "General Practice", nameAr: "الطب العام", appointmentMinutes: 15 },
  { code: "pediatrics", nameEn: "Pediatrics", nameAr: "طب الأطفال", appointmentMinutes: 20 },
  { code: "dermatology", nameEn: "Dermatology", nameAr: "الجلدية", appointmentMinutes: 20 },
  { code: "dentistry", nameEn: "Dentistry", nameAr: "الأسنان", appointmentMinutes: 30 },
  { code: "obgyn", nameEn: "Obstetrics & Gynecology", nameAr: "النساء والولادة", appointmentMinutes: 20 },
  { code: "ent", nameEn: "ENT (Ear, Nose and Throat)", nameAr: "الأنف والأذن والحنجرة", appointmentMinutes: 20 },
];

/** Shifts per weekday (0 = Sunday ... 6 = Saturday). A missing day means the doctor is off. */
export type WeeklyShifts = Partial<Record<number, ShiftName[]>>;

export interface Doctor {
  /** Also the Practitioner id on the FHIR server, e.g. Practitioner/dr-derm-1. */
  id: string;
  department: DepartmentCode;
  gender: Gender;
  givenEn: string;
  familyEn: string;
  /** Full name as written in Arabic, title included. */
  nameAr: string;
  /** Language tags (BCP-47), most fluent first. */
  languages: string[];
  shifts: WeeklyShifts;
}

const SAT_TO_WED = [SATURDAY, SUNDAY, MONDAY, TUESDAY, WEDNESDAY];
const SUN_TO_THU = [SUNDAY, MONDAY, TUESDAY, WEDNESDAY, THURSDAY];
const SAT_TO_THU = [SATURDAY, SUNDAY, MONDAY, TUESDAY, WEDNESDAY, THURSDAY];

/** Builds a weekly timetable from (days, shift) pairs, e.g. weekly([SAT_TO_WED, "morning"]). */
function weekly(...parts: [days: number[], shift: ShiftName][]): WeeklyShifts {
  const shifts: WeeklyShifts = {};
  for (const [days, shift] of parts) {
    for (const day of days) shifts[day] = [...(shifts[day] ?? []), shift];
  }
  return shifts;
}

export const DOCTORS: Doctor[] = [
  {
    id: "dr-gp-1",
    department: "general-practice",
    gender: "male",
    givenEn: "Khalid",
    familyEn: "Al-Amri",
    nameAr: "د. خالد العمري",
    languages: ["ar", "en"],
    shifts: weekly([SAT_TO_WED, "morning"]),
  },
  {
    id: "dr-gp-2",
    department: "general-practice",
    gender: "female",
    givenEn: "Maria",
    familyEn: "Santos",
    nameAr: "د. ماريا سانتوس",
    languages: ["en", "tl"],
    shifts: weekly([SUN_TO_THU, "evening"]),
  },
  {
    id: "dr-gp-3",
    department: "general-practice",
    gender: "male",
    givenEn: "Imran",
    familyEn: "Qureshi",
    nameAr: "د. عمران قريشي",
    languages: ["en", "ur", "ar"],
    shifts: weekly([SAT_TO_THU, "evening"]),
  },
  {
    id: "dr-peds-1",
    department: "pediatrics",
    gender: "female",
    givenEn: "Huda",
    familyEn: "Al-Zahrani",
    nameAr: "د. هدى الزهراني",
    languages: ["ar", "en"],
    shifts: weekly([SAT_TO_WED, "morning"]),
  },
  {
    id: "dr-peds-2",
    department: "pediatrics",
    gender: "male",
    givenEn: "Faisal",
    familyEn: "Al-Otaibi",
    nameAr: "د. فيصل العتيبي",
    languages: ["ar", "en"],
    shifts: weekly([SUN_TO_THU, "evening"]),
  },
  {
    // The demo's "nearly full this week" doctor (see seed/generate.ts).
    id: "dr-derm-1",
    department: "dermatology",
    gender: "female",
    givenEn: "Layla",
    familyEn: "Al-Harbi",
    nameAr: "د. ليلى الحربي",
    languages: ["ar", "en"],
    shifts: weekly([SAT_TO_WED, "morning"]),
  },
  {
    id: "dr-derm-2",
    department: "dermatology",
    gender: "male",
    givenEn: "Omar",
    familyEn: "Haddad",
    nameAr: "د. عمر حداد",
    languages: ["ar", "en", "fr"],
    shifts: weekly([SUN_TO_THU, "evening"]),
  },
  {
    id: "dr-dent-1",
    department: "dentistry",
    gender: "female",
    givenEn: "Nora",
    familyEn: "Al-Qahtani",
    nameAr: "د. نورة القحطاني",
    languages: ["ar", "en"],
    shifts: weekly([SAT_TO_THU, "morning"]),
  },
  {
    id: "dr-dent-2",
    department: "dentistry",
    gender: "male",
    givenEn: "Sameer",
    familyEn: "Khan",
    nameAr: "د. سمير خان",
    languages: ["en", "ur"],
    shifts: weekly([SAT_TO_WED, "evening"]),
  },
  {
    id: "dr-obgyn-1",
    department: "obgyn",
    gender: "female",
    givenEn: "Reem",
    familyEn: "Al-Ghamdi",
    nameAr: "د. ريم الغامدي",
    languages: ["ar", "en"],
    shifts: weekly([SAT_TO_WED, "morning"]),
  },
  {
    id: "dr-obgyn-2",
    department: "obgyn",
    gender: "female",
    givenEn: "Amal",
    familyEn: "Nasser",
    nameAr: "د. أمل ناصر",
    languages: ["ar", "en"],
    shifts: weekly([SUN_TO_THU, "evening"]),
  },
  {
    id: "dr-ent-1",
    department: "ent",
    gender: "male",
    givenEn: "Yousef",
    familyEn: "Bakr",
    nameAr: "د. يوسف بكر",
    languages: ["ar", "en"],
    shifts: weekly([SAT_TO_THU, "morning"], [[MONDAY, WEDNESDAY], "evening"]),
  },
];

export function findDepartment(code: DepartmentCode): Department {
  const department = DEPARTMENTS.find((candidate) => candidate.code === code);
  if (!department) throw new Error(`Unknown department ${code}`);
  return department;
}

/** "Dr. Layla Al-Harbi" */
export function doctorNameEn(doctor: Doctor): string {
  return `Dr. ${doctor.givenEn} ${doctor.familyEn}`;
}
