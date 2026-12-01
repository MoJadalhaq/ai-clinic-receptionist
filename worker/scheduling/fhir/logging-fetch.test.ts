import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { hisApp } from "../../../his/index.ts";
import { resetClinic } from "../../../his/reset.ts";
import { buildClinicSeed } from "../../../seed/generate.ts";
import { createFhirSchedulingSystem } from "../fhir-scheduling-system.ts";
import { FhirCallRecorder, operationOf, pathOf } from "./logging-fetch.ts";
import { bodyForLog, HIDDEN_REASON, maskFhir, maskName, shortenForLog } from "./masking.ts";

const BASE = "https://demo-his.internal/fhir";

describe("masking", () => {
  it("keeps the first letter of each word of a name", () => {
    expect(maskName("Sara Al-Mutairi")).toBe("S••• A•••");
    expect(maskName("نورة السبيعي")).toBe("ن••• ا•••");
  });

  it("masks a Patient's name and phone, a patient's display name, and the visit reason", () => {
    const masked = maskFhir({
      resourceType: "Bundle",
      entry: [
        { resource: { resourceType: "Patient", name: [{ text: "Noura Al-Saud" }], telecom: [{ system: "phone", value: "+966500000321" }] } },
        {
          resource: {
            resourceType: "Appointment",
            reasonCode: [{ text: "Itchy skin" }],
            participant: [
              { actor: { reference: "urn:uuid:abc", display: "Noura Al-Saud" } },
              { actor: { reference: "Practitioner/dr-derm-1", display: "Dr. Layla Al-Harbi" } },
            ],
          },
        },
      ],
    }) as any;

    expect(masked.entry[0].resource.name).toEqual([{ text: "N••• A•••" }]);
    expect(masked.entry[0].resource.telecom[0].value).toBe("+9665•••••321");
    expect(masked.entry[1].resource.reasonCode).toEqual([{ text: HIDDEN_REASON }]);
    expect(masked.entry[1].resource.participant[0].actor.display).toBe("N••• A•••");
    expect(masked.entry[1].resource.participant[1].actor.display).toBe("Dr. Layla Al-Harbi"); // doctors are public
  });

  it("leaves ids that look like long numbers alone, and masks phone numbers in error text", () => {
    const masked = maskFhir({
      resourceType: "OperationOutcome",
      id: "slot-dr-derm-1-20261210-0900",
      issue: [{ diagnostics: "No patient with phone 0500000321" }],
    }) as any;
    expect(masked.id).toBe("slot-dr-derm-1-20261210-0900");
    expect(masked.issue[0].diagnostics).toBe("No patient with phone 050••••321");
  });

  it("keeps the first 3 entries of a long search result and says how many it left out", () => {
    const bundle = { resourceType: "Bundle", type: "searchset", entry: Array.from({ length: 10 }, (_, index) => ({ resource: { id: index } })) };
    expect(shortenForLog(bundle)).toMatchObject({ entry: [{}, {}, {}], _log_note: "7 more entries not shown in this log" });
  });

  it("cuts very long bodies and keeps non-JSON short", () => {
    expect(bodyForLog(JSON.stringify({ text: "x".repeat(10_000) }))!.length).toBeLessThan(6100);
    expect(bodyForLog("<html>Bad gateway</html>")).toBe("<html>Bad gateway</html>");
  });
});

describe("paths and operations", () => {
  it("decodes the path and masks only the phone parameter", () => {
    expect(pathOf(`${BASE}/Patient?phone=%2B966500000321`, BASE)).toBe("Patient?phone=+9665•••••321");
    expect(pathOf(`${BASE}/Slot/slot-dr-derm-1-20261210-0900`, BASE)).toBe("Slot/slot-dr-derm-1-20261210-0900");
    expect(pathOf(`${BASE}/Slot?start=ge2026-12-10T00%3A00%3A00%2B03%3A00`, BASE)).toBe("Slot?start=ge2026-12-10T00:00:00+03:00");
  });

  it("names each call for the drawer", () => {
    expect(operationOf("GET", `${BASE}/Slot/x`, BASE, null)).toBe("read Slot");
    expect(operationOf("GET", `${BASE}/Slot?status=free`, BASE, null)).toBe("search Slot");
    expect(operationOf("GET", `${BASE}/Slot?status=free&_offset=50`, BASE, null)).toBe("search Slot (next page)");
    expect(operationOf("GET", `${BASE}/metadata`, BASE, null)).toBe("capabilities");
    const book = JSON.stringify({ entry: [{ resource: { resourceType: "Appointment" }, request: { method: "POST" } }] });
    const cancel = JSON.stringify({ entry: [{ resource: { resourceType: "Appointment", status: "cancelled" }, request: { method: "PUT" } }] });
    const move = JSON.stringify({ entry: [{ resource: { resourceType: "Appointment", status: "booked" }, request: { method: "PUT" } }] });
    expect(operationOf("POST", BASE, BASE, book)).toBe("transaction: book");
    expect(operationOf("POST", BASE, BASE, cancel)).toBe("transaction: cancel");
    expect(operationOf("POST", BASE, BASE, move)).toBe("transaction: reschedule");
  });
});

describe("FhirCallRecorder", () => {
  const seed = buildClinicSeed("2031-01-04");
  const hisFetch = async (url: string, init: RequestInit) => hisApp.fetch(new Request(url, init), { HIS_DB: env.HIS_DB });

  beforeAll(async () => {
    await resetClinic(env.HIS_DB, seed.today, 0, 1, new Date());
  });

  it("records a real booking against the Demo HIS without a trace of the patient's details", async () => {
    const recorder = new FhirCallRecorder();
    const scheduling = createFhirSchedulingSystem(recorder.wrap({ baseUrl: BASE, fetch: hisFetch, auth: { type: "none" } }));
    const slot = seed.slots.find((candidate) => candidate.doctorId === "dr-ent-1" && candidate.status === "free" && candidate.date > seed.today)!;

    const result = await scheduling.bookAppointment({
      slotId: slot.id,
      patient: { kind: "new", name: "Noura Al-Saud", phone: "+966500000321" },
      reference: "SDC-1L0G",
      reason: "Ringing in the left ear",
    });

    expect(result.status).toBe("booked"); // the caller still got its answer
    expect(recorder.calls.map((call) => call.operation)).toEqual(["search PractitionerRole", "search Schedule", "read Slot", "transaction: book"]);
    const transaction = recorder.calls.at(-1)!;
    expect(transaction).toMatchObject({ method: "POST", path: "(base)", status: 200 });
    expect(transaction.durationMs).toBeGreaterThanOrEqual(0);
    expect(transaction.requestBody).toContain("SDC-1L0G");
    const everything = JSON.stringify(recorder.calls);
    for (const secret of ["Noura", "Al-Saud", "500000321", "Ringing"]) expect(everything).not.toContain(secret);
  });

  it("stops a turn that makes too many FHIR calls", async () => {
    const recorder = new FhirCallRecorder(2);
    const config = recorder.wrap({ baseUrl: BASE, fetch: hisFetch, auth: { type: "none" } });
    await config.fetch(`${BASE}/metadata`, {});
    await config.fetch(`${BASE}/metadata`, {});
    await expect(config.fetch(`${BASE}/metadata`, {})).rejects.toThrow(/More than 2 FHIR calls/);
  });
});
