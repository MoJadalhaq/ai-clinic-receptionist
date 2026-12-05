// The Demo HIS as a FHIR server: what a FHIR client sees over HTTP.
// (The scheduling contract, through our adapter, is in his-contract.test.ts.)

import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { APPOINTMENT_REFERENCE_SYSTEM } from "../fhir/codes.ts";
import { buildClinicSeed } from "../seed/generate.ts";
import { hisApp } from "./index.ts";
import { resetClinic } from "./reset.ts";

const BASE = "https://demo-his.internal/fhir";
const TODAY = "2031-01-04";
const seed = buildClinicSeed(TODAY);

async function fhir(method: string, path: string, body?: unknown) {
  const response = await hisApp.fetch(
    new Request(path.startsWith("http") ? path : `${BASE}${path}`, {
      method,
      headers: { "Content-Type": "application/fhir+json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { HIS_DB: env.HIS_DB },
  );
  return { status: response.status, etag: response.headers.get("ETag"), type: response.headers.get("Content-Type"), body: (await response.json()) as any };
}

const encode = encodeURIComponent;
const freeSlot = (doctorId: string, after = TODAY) => seed.slots.find((slot) => slot.doctorId === doctorId && slot.status === "free" && slot.date > after)!;

function booking(slotId: string, version: string, reference: string) {
  return {
    resourceType: "Bundle",
    type: "transaction",
    entry: [
      {
        fullUrl: "urn:uuid:11111111-2222-3333-4444-555555555555",
        resource: { resourceType: "Patient", active: true, name: [{ text: "Test Patient" }], telecom: [{ system: "phone", value: "+966500009999" }] },
        request: { method: "POST", url: "Patient" },
      },
      {
        resource: {
          resourceType: "Appointment",
          identifier: [{ system: APPOINTMENT_REFERENCE_SYSTEM, value: reference }],
          status: "booked",
          slot: [{ reference: `Slot/${slotId}` }],
          participant: [{ actor: { reference: "urn:uuid:11111111-2222-3333-4444-555555555555" }, status: "accepted" }],
        },
        request: { method: "POST", url: "Appointment" },
      },
      {
        resource: { ...seedSlot(slotId), status: "busy" },
        request: { method: "PUT", url: `Slot/${slotId}`, ifMatch: `W/"${version}"` },
      },
    ],
  };
}

function seedSlot(slotId: string) {
  const slot = seed.slots.find((candidate) => candidate.id === slotId)!;
  return { resourceType: "Slot", id: slot.id, schedule: { reference: `Schedule/sched-${slot.doctorId}` }, status: slot.status, start: slot.start, end: slot.end };
}

beforeAll(async () => {
  await resetClinic(env.HIS_DB, TODAY, 0, 2, new Date());
  await resetClinic(env.HIS_DB, TODAY, 1, 2, new Date());
});

describe("metadata", () => {
  it("publishes a CapabilityStatement listing exactly the supported subset", async () => {
    const { status, type, body } = await fhir("GET", "/metadata");
    expect(status).toBe(200);
    expect(type).toContain("application/fhir+json");
    expect(body).toMatchObject({ resourceType: "CapabilityStatement", fhirVersion: "4.0.1" });
    const slot = body.rest[0].resource.find((resource: any) => resource.type === "Slot");
    expect(slot.searchParam.map((param: any) => param.name)).toEqual(["_id", "schedule", "status", "start"]);
    expect(body.rest[0].interaction).toEqual([{ code: "transaction" }]);
  });
});

describe("reset", () => {
  it("loads the whole clinic, in parts", async () => {
    const count = await fhir("GET", "/Slot?_summary=count");
    expect(count.body.total).toBe(seed.slots.length);
    const appointments = await fhir("GET", "/Appointment?_summary=count");
    expect(appointments.body.total).toBe(seed.appointments.length);
  });
});

describe("read", () => {
  it("returns a resource with its version in meta and in the ETag", async () => {
    const { status, etag, body } = await fhir("GET", "/Practitioner/dr-derm-1");
    expect(status).toBe(200);
    expect(etag).toBe('W/"1"');
    expect(body).toMatchObject({ resourceType: "Practitioner", id: "dr-derm-1", meta: { versionId: "1" }, gender: "female" });
  });

  it("rebuilds a Slot from its columns with the same shape the seed gave it", async () => {
    const slot = seed.slots[0]!;
    const { body } = await fhir("GET", `/Slot/${slot.id}`);
    expect(body).toMatchObject(seedSlot(slot.id));
  });

  it("answers 404 with an OperationOutcome for an unknown id or an unsupported type", async () => {
    expect(await fhir("GET", "/Slot/nope")).toMatchObject({ status: 404, body: { resourceType: "OperationOutcome" } });
    expect(await fhir("GET", "/Observation/1")).toMatchObject({ status: 404, body: { issue: [{ code: "not-supported" }] } });
  });
});

describe("search", () => {
  it("finds free slots of a schedule in a time window, sorted", async () => {
    const date = "2031-01-05";
    const query = `/Slot?schedule=Schedule/sched-dr-peds-2&status=free&start=ge${encode(`${date}T00:00:00+03:00`)}&start=lt${encode(`${date}T23:59:00+03:00`)}&_sort=start`;
    const { body } = await fhir("GET", query);
    const expected = seed.slots.filter((slot) => slot.doctorId === "dr-peds-2" && slot.date === date && slot.status === "free").map((slot) => slot.id);
    expect(body.entry.map((entry: any) => entry.resource.id)).toEqual(expected);
  });

  it("pages with a next link that stays on this server, and following it gives the rest", async () => {
    const first = await fhir("GET", "/Slot?schedule=Schedule/sched-dr-gp-1&_count=10&_sort=start");
    const next = first.body.link.find((link: any) => link.relation === "next").url;
    expect(next.startsWith(`${BASE}/Slot?`)).toBe(true);
    const second = await fhir("GET", next);
    expect(second.body.entry).toHaveLength(10);
    expect(second.body.entry[0].resource.start > first.body.entry[9].resource.start).toBe(true);
  });

  it("includes each role's Practitioner once with _include", async () => {
    const { body } = await fhir("GET", "/PractitionerRole?active=true&_include=PractitionerRole:practitioner&_count=100");
    const modes = body.entry.map((entry: any) => `${entry.search.mode}:${entry.resource.resourceType}`);
    expect(modes.filter((mode: string) => mode === "match:PractitionerRole")).toHaveLength(12);
    expect(modes.filter((mode: string) => mode === "include:Practitioner")).toHaveLength(12);
  });

  it("finds an appointment by identifier and a patient by phone", async () => {
    const appointment = await fhir("GET", `/Appointment?identifier=${encode(`${APPOINTMENT_REFERENCE_SYSTEM}|DFC-K7PX`)}&_include=Appointment:patient`);
    expect(appointment.body.entry.map((entry: any) => entry.resource.resourceType)).toEqual(["Appointment", "Patient"]);
    const patient = await fhir("GET", `/Patient?phone=${encode("+966500000123")}`);
    expect(patient.body.entry[0].resource.id).toBe("pat-seed-sara");
  });

  it("refuses an unsupported parameter instead of ignoring it", async () => {
    const { status, body } = await fhir("GET", "/Slot?specialty=dermatology");
    expect(status).toBe(400);
    expect(body.issue[0].diagnostics).toContain('"specialty"');
  });

  it("refuses a date without a time zone, or with an unencoded + (it arrives as a space)", async () => {
    expect((await fhir("GET", "/Slot?start=ge2031-01-05")).status).toBe(400);
    expect((await fhir("GET", "/Slot?start=ge2031-01-05T00:00:00+03:00")).status).toBe(400);
  });
});

describe("transaction", () => {
  it("creates new resources, points urn:uuid references at their real ids, and updates with If-Match", async () => {
    const slot = freeSlot("dr-ent-1");
    const { status, body } = await fhir("POST", "", booking(slot.id, "1", "DFC-T1A1"));

    expect(status).toBe(200);
    expect(body.type).toBe("transaction-response");
    expect(body.entry.map((entry: any) => entry.response.status)).toEqual(["201 Created", "201 Created", "200 OK"]);
    const patientId = body.entry[0].response.location.split("/")[1];
    const appointment = await fhir("GET", `/${body.entry[1].response.location.split("/_history")[0]}`);
    expect(appointment.body.participant[0].actor.reference).toBe(`Patient/${patientId}`);
    expect((await fhir("GET", `/Slot/${slot.id}`)).body).toMatchObject({ status: "busy", meta: { versionId: "2" } });
  });

  it("refuses a stale If-Match with 412 and writes nothing at all", async () => {
    const slot = freeSlot("dr-ent-1", "2031-01-06");
    expect((await fhir("POST", "", booking(slot.id, "1", "DFC-T1A2"))).status).toBe(200); // now version 2

    const stale = await fhir("POST", "", booking(slot.id, "1", "DFC-T1A3"));

    expect(stale.status).toBe(412);
    const found = await fhir("GET", `/Appointment?identifier=${encode(`${APPOINTMENT_REFERENCE_SYSTEM}|DFC-T1A3`)}`);
    expect(found.body.entry).toEqual([]);
  });

  it("lets exactly one of 10 simultaneous transactions with the same version through; the rest get 412", async () => {
    const slot = freeSlot("dr-gp-2");
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) => fhir("POST", "", booking(slot.id, "1", `DFC-1R${String(index).padStart(2, "0")}`))),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([200, 412, 412, 412, 412, 412, 412, 412, 412, 412]);
    expect((await fhir("GET", `/Slot/${slot.id}`)).body.meta.versionId).toBe("2");
  });

  it("keeps the replaced version readable with vread", async () => {
    const slot = freeSlot("dr-dent-1");
    await fhir("POST", "", booking(slot.id, "1", "DFC-T1A4"));
    const old = await fhir("GET", `/Slot/${slot.id}/_history/1`);
    expect(old.body).toMatchObject({ status: "free", meta: { versionId: "1" } });
  });

  it("refuses an update of something that doesn't exist, writes outside transactions, and GET entries", async () => {
    const missing = {
      resourceType: "Bundle",
      type: "transaction",
      entry: [{ resource: { ...seedSlot(seed.slots[0]!.id), id: "slot-nope" }, request: { method: "PUT", url: "Slot/slot-nope", ifMatch: 'W/"1"' } }],
    };
    expect((await fhir("POST", "", missing)).status).toBe(404);
    expect((await fhir("PUT", "/Slot/x", seedSlot(seed.slots[0]!.id))).status).toBe(405);
    const withGet = { resourceType: "Bundle", type: "transaction", entry: [{ request: { method: "GET", url: "Slot/x" } }] };
    expect((await fhir("POST", "", withGet)).status).toBe(400);
  });
});
