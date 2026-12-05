import { describe, expect, it } from "vitest";
import { APPOINTMENT_REFERENCE_SYSTEM, DEPARTMENT_SYSTEM, SNOMED_SYSTEM, TRANSLATION_EXTENSION } from "../fhir/codes.ts";
import type { Appointment, ClinicResource, HealthcareService, Practitioner, PractitionerRole, Slot } from "../fhir/types.ts";
import { DEPARTMENTS, DOCTORS } from "./clinic.ts";
import { buildClinicSeed } from "./generate.ts";
import {
  availableTimes,
  clinicResourceCount,
  clinicResources,
  clinicResourceSlice,
  clinicSlotRange,
  healthcareService,
  practitioner,
  toTransactionBundles,
} from "./to-fhir.ts";

const seed = buildClinicSeed("2026-12-08");
const resources = clinicResources(seed);

describe("the clinic in shares (for the Demo HIS reset)", () => {
  it("builds exactly the resources of clinicResources(…).slice(from, to)", () => {
    expect(clinicResourceCount(seed)).toBe(resources.length);
    for (const [from, to] of [[0, 1], [0, 40], [30, 900], [2000, 2600], [2600, resources.length], [5, 5]] as const) {
      expect(clinicResourceSlice(seed, from, to)).toEqual(resources.slice(from, to));
    }
  });

  it("knows where the Slots are", () => {
    const [from, to] = clinicSlotRange(seed);
    expect(resources[from - 1]!.resourceType).not.toBe("Slot");
    expect(resources.slice(from, to).every((resource) => resource.resourceType === "Slot")).toBe(true);
    expect(resources[to]!.resourceType).not.toBe("Slot");
  });

  // Pins the demo clinic byte for byte. The evals, the docs and the tests depend on its exact slots
  // and appointments; a refactor for speed (as in Phase 6) must not change them. If the clinic is
  // changed on purpose, update these with the new values (last: the rename to Demo Family Clinic, 2026-12-05,
  // which changed only the name, the ids and the DFC- prefix; checked by comparing the output).
  it.each([
    ["2026-12-01", "ce92009d162fdaa9", "cb48d9f0b6c501d7"],
    ["2026-12-08", "01c76ac897b4c730", "f1a8d85d505e0806"],
    ["2028-02-29", "da209aac7f67a4ef", "76c8fdd2e1fcb89a"],
  ])("is unchanged for %s", async (date, seedHash, fhirHash) => {
    const sha256 = async (value: unknown) => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 16);
    };
    const dated = buildClinicSeed(date);
    expect(await sha256(dated)).toBe(seedHash);
    expect(await sha256(clinicResources(dated))).toBe(fhirHash);
  });
});

function ofType<T extends ClinicResource>(type: T["resourceType"]): T[] {
  return resources.filter((resource): resource is T => resource.resourceType === type);
}

describe("departments (HealthcareService)", () => {
  it("carry an Arabic name in the standard translation extension", () => {
    const dermatology = healthcareService(DEPARTMENTS.find((department) => department.code === "dermatology")!);
    expect(dermatology.name).toBe("Dermatology");
    expect(dermatology._name).toEqual({
      extension: [
        {
          url: TRANSLATION_EXTENSION,
          extension: [
            { url: "lang", valueCode: "ar" },
            { url: "content", valueString: "الجلدية" },
          ],
        },
      ],
    });
  });

  it("use verified SNOMED CT codes, and none for Pediatrics, which has no plain code in the value set", () => {
    const services = ofType<HealthcareService>("HealthcareService");
    const snomedFor = (code: string) =>
      services.find((service) => service.id === code)?.specialty?.[0]?.coding?.find((coding) => coding.system === SNOMED_SYSTEM)?.code;
    expect(snomedFor("dermatology")).toBe("394582007");
    expect(snomedFor("ent")).toBe("418960008");
    expect(snomedFor("pediatrics")).toBeUndefined();
  });
});

describe("doctors (Practitioner and PractitionerRole)", () => {
  it("describe the doctor as a person: name in both languages, gender, languages", () => {
    const layla = practitioner(DOCTORS.find((doctor) => doctor.id === "dr-derm-1")!);
    expect(layla.name[0]).toMatchObject({ text: "Dr. Layla Al-Harbi", family: "Al-Harbi", given: ["Layla"] });
    expect(layla.name[0]?._text?.extension?.[0]?.extension?.[1]).toEqual({ url: "content", valueString: "د. ليلى الحربي" });
    expect(layla.gender).toBe("female");
    expect(layla.communication?.map((language) => language.coding?.[0]?.code)).toEqual(["ar", "en"]);
  });

  it("link each doctor to a department with both the local and the SNOMED code in one concept", () => {
    const role = ofType<PractitionerRole>("PractitionerRole").find((candidate) => candidate.id === "role-dr-derm-1")!;
    expect(role.practitioner.reference).toBe("Practitioner/dr-derm-1");
    expect(role.healthcareService?.[0]?.reference).toBe("HealthcareService/dermatology");
    expect(role.specialty?.[0]?.coding?.map((coding) => `${coding.system}|${coding.code}`)).toEqual([
      `${DEPARTMENT_SYSTEM}|dermatology`,
      `${SNOMED_SYSTEM}|394582007`,
    ]);
  });

  it("write working hours as availableTime, one entry per shift", () => {
    const ent = DOCTORS.find((doctor) => doctor.id === "dr-ent-1")!;
    expect(availableTimes(ent)).toEqual([
      { daysOfWeek: ["sat", "sun", "mon", "tue", "wed", "thu"], availableStartTime: "08:00:00", availableEndTime: "13:00:00" },
      { daysOfWeek: ["mon", "wed"], availableStartTime: "16:00:00", availableEndTime: "22:00:00" },
    ]);
  });
});

describe("calendar (Schedule and Slot)", () => {
  it("gives every doctor one Schedule whose actor is their PractitionerRole", () => {
    const schedules = ofType("Schedule");
    expect(schedules).toHaveLength(DOCTORS.length);
    expect(schedules[0]).toMatchObject({ id: "sched-dr-gp-1", actor: [{ reference: "PractitionerRole/role-dr-gp-1" }] });
  });

  it("points every Slot at its doctor's Schedule", () => {
    const slots = ofType<Slot>("Slot");
    expect(slots).toHaveLength(seed.slots.length);
    expect(slots.every((slotResource) => slotResource.schedule.reference.startsWith("Schedule/sched-dr-"))).toBe(true);
  });
});

describe("appointments", () => {
  it("carry our reference as an identifier and point at the slot, patient, doctor and location", () => {
    const sara = ofType<Appointment>("Appointment").find((candidate) => candidate.id === "appt-seed-sara")!;
    expect(sara.identifier).toEqual([{ system: APPOINTMENT_REFERENCE_SYSTEM, value: "DFC-K7PX" }]);
    expect(sara.status).toBe("booked");
    expect(sara.reasonCode).toEqual([{ text: "Skin rash on both arms" }]);
    expect(sara.minutesDuration).toBe(20);
    expect(sara.slot?.[0]?.reference).toMatch(/^Slot\/slot-dr-derm-2-\d{8}-1700$/);
    expect(sara.participant.map((participant) => participant.actor.reference)).toEqual([
      "Patient/pat-seed-sara",
      "Practitioner/dr-derm-2",
      "Location/family-clinic-jeddah",
    ]);
  });

  it("start and end exactly when their slot does", () => {
    const slotsById = new Map(seed.slots.map((seedSlot) => [seedSlot.id, seedSlot]));
    for (const resource of ofType<Appointment>("Appointment")) {
      const booked = slotsById.get(resource.slot![0]!.reference.replace("Slot/", ""))!;
      expect([resource.start, resource.end]).toEqual([booked.start, booked.end]);
    }
  });
});

describe("toTransactionBundles", () => {
  const bundles = toTransactionBundles(resources, 250);

  it("splits the clinic into transaction Bundles of at most 250 entries", () => {
    expect(bundles.every((bundle) => bundle.type === "transaction" && bundle.entry!.length <= 250)).toBe(true);
    expect(bundles.flatMap((bundle) => bundle.entry!)).toHaveLength(resources.length);
  });

  it("writes each resource with a PUT to its own readable id", () => {
    const first = bundles[0]!.entry![0]!;
    expect(first.request).toEqual({ method: "PUT", url: "Organization/family-clinic" });
  });

  it("lists every resource after the resources it points at", () => {
    const seen = new Set<string>();
    for (const resource of resources) {
      for (const reference of JSON.stringify(resource).matchAll(/"reference":"([^"]+)"/g)) {
        expect(seen.has(reference[1]!), `${resource.resourceType}/${resource.id} → ${reference[1]}`).toBe(true);
      }
      seen.add(`${resource.resourceType}/${resource.id}`);
    }
  });
});

describe("practitioners in general", () => {
  it("are all active and have at least one language", () => {
    for (const resource of ofType<Practitioner>("Practitioner")) {
      expect(resource.active).toBe(true);
      expect(resource.communication?.length).toBeGreaterThan(0);
    }
  });
});
