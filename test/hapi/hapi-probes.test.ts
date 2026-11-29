// Probe tests: what HAPI FHIR actually does with the requests our adapter will send.
//
// Each test checks one assumption the design depends on (docs/PLAN.md, section 3), before any
// adapter code is built on it. If HAPI behaves differently, the test fails and we rethink first.
//
// Every run uses its own ids (RUN_ID) and dates in 2031, so the probes never touch the demo clinic,
// and everything a run creates is deleted again at the end.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPOINTMENT_REFERENCE_SYSTEM, TRANSLATION_EXTENSION } from "../../fhir/codes.ts";
import { fhir, matches, RUN_ID, shouldRunHapiTests } from "./hapi.ts";

const runTests = await shouldRunHapiTests();

const ids = {
  practitioner: `probe-${RUN_ID}-dr`,
  patient: `probe-${RUN_ID}-pat`,
  schedule: `probe-${RUN_ID}-sched`,
};

function slotBody(id: string, start: string, end: string, status: "free" | "busy" = "free") {
  return { resourceType: "Slot", id, schedule: { reference: `Schedule/${ids.schedule}` }, status, start, end };
}

/** Creates (or replaces) a Slot with our own id. `start` and `end` are Riyadh times on 2031-03-10 unless given. */
async function putSlot(
  id: string,
  status: "free" | "busy" = "free",
  start = "2031-03-10T09:00:00+03:00",
  end = "2031-03-10T09:20:00+03:00",
) {
  const response = await fhir("PUT", `Slot/${id}`, { body: slotBody(id, start, end, status) });
  expect([200, 201], JSON.stringify(response.body)).toContain(response.status);
  return response;
}

function appointmentBody(reference: string, slotId: string) {
  return {
    resourceType: "Appointment",
    identifier: [{ system: APPOINTMENT_REFERENCE_SYSTEM, value: reference }],
    status: "booked",
    start: "2031-03-10T09:00:00+03:00",
    end: "2031-03-10T09:20:00+03:00",
    slot: [{ reference: `Slot/${slotId}` }],
    participant: [
      { actor: { reference: `Patient/${ids.patient}` }, status: "accepted" },
      { actor: { reference: `Practitioner/${ids.practitioner}` }, status: "accepted" },
    ],
  };
}

/** The booking transaction from docs/PLAN.md, decision 6: create the Appointment, mark the Slot busy, only if the Slot is still at `version`. */
function bookingTransaction(reference: string, slotId: string, version: string) {
  return {
    resourceType: "Bundle",
    type: "transaction",
    entry: [
      {
        fullUrl: "urn:uuid:5e1d2f7a-0b3c-4d5e-8f90-a1b2c3d4e5f6",
        resource: appointmentBody(reference, slotId),
        request: { method: "POST", url: "Appointment" },
      },
      {
        resource: slotBody(slotId, "2031-03-10T09:00:00+03:00", "2031-03-10T09:20:00+03:00", "busy"),
        request: { method: "PUT", url: `Slot/${slotId}`, ifMatch: `W/"${version}"` },
      },
    ],
  };
}

async function appointmentsWithReference(reference: string) {
  const search = await fhir("GET", `Appointment?identifier=${encodeURIComponent(`${APPOINTMENT_REFERENCE_SYSTEM}|${reference}`)}`);
  expect(search.status).toBe(200);
  return matches(search.body);
}

describe.skipIf(!runTests)("HAPI FHIR probes", () => {
  beforeAll(async () => {
    // The Patient and Schedule that the probe Appointments and Slots point at.
    // HAPI checks on write that referenced resources exist.
    await fhir("PUT", `Patient/${ids.patient}`, {
      body: { resourceType: "Patient", id: ids.patient, active: true, name: [{ text: "Probe Patient" }] },
    });
    await fhir("PUT", `Practitioner/${ids.practitioner}`, {
      body: { resourceType: "Practitioner", id: ids.practitioner, active: true, name: [{ text: "Dr. Probe" }], gender: "female" },
    });
    const schedule = await fhir("PUT", `Schedule/${ids.schedule}`, {
      body: { resourceType: "Schedule", id: ids.schedule, active: true, actor: [{ reference: `Practitioner/${ids.practitioner}` }] },
    });
    expect([200, 201]).toContain(schedule.status);
  });

  afterAll(async () => {
    // Deleted in reverse order of the references (Appointment → Slot → Schedule → ...), because HAPI
    // refuses to delete a resource that another one still points at. A DELETE with search
    // parameters (`schedule=`, `_id=a,b`) removes every match (allowed by hapi.fhir.allow_multiple_delete).
    await fhir("DELETE", `Appointment?patient=Patient/${ids.patient}`);
    await fhir("DELETE", `Slot?schedule=Schedule/${ids.schedule}`);
    await fhir("DELETE", `Schedule/${ids.schedule}`);
    await fhir("DELETE", `Practitioner?_id=${ids.practitioner},probe-${RUN_ID}-readable`);
    await fhir("DELETE", `HealthcareService/probe-${RUN_ID}-service`);
    await fhir("DELETE", `Patient/${ids.patient}`);
  });

  describe("client-assigned ids", () => {
    it("accepts a readable id we choose (PUT creates the resource), at version 1", async () => {
      const id = `probe-${RUN_ID}-readable`;
      const response = await fhir("PUT", `Practitioner/${id}`, {
        body: { resourceType: "Practitioner", id, active: true, name: [{ text: "Dr. Readable" }], gender: "male" },
      });

      expect(response.status).toBe(201);
      expect(response.body.id).toBe(id);
      expect(response.etag).toBe('W/"1"');
    });

    it("refuses an id made only of digits (client_id_strategy ALPHANUMERIC)", async () => {
      // Numeric ids are reserved for ids the server assigns itself, so they can never clash.
      const id = String(900_000_000 + Math.floor(Math.random() * 99_999_999));
      const response = await fhir("PUT", `Practitioner/${id}`, {
        body: { resourceType: "Practitioner", id, active: true, name: [{ text: "Dr. Numeric" }], gender: "male" },
      });

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.resourceType).toBe("OperationOutcome");
    });
  });

  describe("the translation extension", () => {
    it("comes back exactly as it was sent", async () => {
      const id = `probe-${RUN_ID}-service`;
      const arabicName = {
        extension: [
          {
            url: TRANSLATION_EXTENSION,
            extension: [
              { url: "lang", valueCode: "ar" },
              { url: "content", valueString: "الجلدية" },
            ],
          },
        ],
      };
      await fhir("PUT", `HealthcareService/${id}`, {
        body: { resourceType: "HealthcareService", id, active: true, name: "Dermatology", _name: arabicName },
      });

      const read = await fhir("GET", `HealthcareService/${id}`);

      expect(read.body.name).toBe("Dermatology");
      expect(read.body._name).toEqual(arabicName);
    });
  });

  describe("date search with the Riyadh offset", () => {
    const slotId = `probe-${RUN_ID}-slot-date`;
    const window = (from: string, to: string) =>
      `Slot?schedule=Schedule/${ids.schedule}&start=ge${encodeURIComponent(from)}&start=lt${encodeURIComponent(to)}`;

    beforeAll(async () => {
      await putSlot(slotId, "free", "2031-03-11T16:40:00+03:00", "2031-03-11T17:00:00+03:00");
    });

    it("finds a 16:40+03:00 slot between 16:00 and 18:00 Riyadh time", async () => {
      const search = await fhir("GET", window("2031-03-11T16:00:00+03:00", "2031-03-11T18:00:00+03:00"));
      expect(matches(search.body).map((resource) => resource.id)).toEqual([slotId]);
    });

    it("leaves it out of a window that starts at 17:00", async () => {
      const search = await fhir("GET", window("2031-03-11T17:00:00+03:00", "2031-03-11T18:00:00+03:00"));
      expect(matches(search.body)).toEqual([]);
    });

    it("compares instants, not text: 16:40+03:00 is the same moment as 13:40 UTC", async () => {
      const search = await fhir("GET", window("2031-03-11T13:40:00Z", "2031-03-11T13:41:00Z"));
      expect(matches(search.body).map((resource) => resource.id)).toEqual([slotId]);
    });

    it("returns the start exactly as written, offset included", async () => {
      const search = await fhir("GET", window("2031-03-11T16:00:00+03:00", "2031-03-11T18:00:00+03:00"));
      expect(matches(search.body)[0]?.start).toBe("2031-03-11T16:40:00+03:00");
    });

    it("forgives an unencoded + (which arrives as a space) and still reads it as +03:00", async () => {
      // A + in a query string is decoded as a space, so "15:00:00+03:00" reaches the server as
      // "15:00:00 03:00". HAPI reads the space back as a plus. Our adapter encodes the + as %2B
      // anyway: the FHIR spec doesn't promise this leniency, and the Demo HIS needn't offer it.
      // 15:00 is the instant that tells the readings apart: 15:00+03:00 includes the 16:40 slot, 15:00 UTC doesn't.
      const slotIdsFor = async (query: string) =>
        matches((await fhir("GET", `Slot?schedule=Schedule/${ids.schedule}&start=${query}`)).body).map((resource) => resource.id);

      const encoded = await slotIdsFor(`ge${encodeURIComponent("2031-03-11T15:00:00+03:00")}`);
      const unencoded = await slotIdsFor("ge2031-03-11T15:00:00+03:00");
      const utc = await slotIdsFor("ge2031-03-11T15:00:00Z");

      expect(encoded).toContain(slotId);
      expect(unencoded).toEqual(encoded);
      expect(utc).not.toContain(slotId);
    });
  });

  describe("versions and If-Match on a single update", () => {
    it("refuses an update made against an old version with 409 Conflict", async () => {
      const slotId = `probe-${RUN_ID}-slot-ifmatch`;
      await putSlot(slotId); // version 1
      await putSlot(slotId, "busy"); // version 2: someone else changed it

      const stale = await fhir("PUT", `Slot/${slotId}`, {
        body: slotBody(slotId, "2031-03-10T09:00:00+03:00", "2031-03-10T09:20:00+03:00", "free"),
        headers: { "If-Match": 'W/"1"' },
      });
      expect(stale.status).toBe(409);

      const current = await fhir("PUT", `Slot/${slotId}`, {
        body: slotBody(slotId, "2031-03-10T09:00:00+03:00", "2031-03-10T09:20:00+03:00", "free"),
        headers: { "If-Match": 'W/"2"' },
      });
      expect(current.status).toBe(200);
      expect(current.etag).toBe('W/"3"');
    });
  });

  describe("the booking transaction (decision 6)", () => {
    it("is refused as a whole when the slot changed since we read it: no Appointment is created", async () => {
      const slotId = `probe-${RUN_ID}-slot-stale-tx`;
      const reference = `PROBE-${RUN_ID}-STALE`;
      await putSlot(slotId); // version 1: we read it
      await putSlot(slotId, "busy"); // version 2: another booking got there first

      const transaction = await fhir("POST", "", { body: bookingTransaction(reference, slotId, "1") });

      expect([409, 412], JSON.stringify(transaction.body)).toContain(transaction.status);
      // Rolled back: the Appointment entry, which on its own was fine, was not kept either.
      expect(await appointmentsWithReference(reference)).toEqual([]);
      const slotNow = await fhir("GET", `Slot/${slotId}`);
      expect(slotNow.body.meta.versionId).toBe("2");
    });

    it("succeeds when the slot is still at the version we read: Appointment created, Slot busy", async () => {
      const slotId = `probe-${RUN_ID}-slot-fresh-tx`;
      const reference = `PROBE-${RUN_ID}-FRESH`;
      await putSlot(slotId); // version 1

      const transaction = await fhir("POST", "", { body: bookingTransaction(reference, slotId, "1") });

      expect(transaction.status, JSON.stringify(transaction.body)).toBe(200);
      expect(transaction.body.type).toBe("transaction-response");
      expect(transaction.body.entry.map((entry: any) => entry.response.status.slice(0, 3))).toEqual(["201", "200"]);
      expect(await appointmentsWithReference(reference)).toHaveLength(1);
      const slotNow = await fhir("GET", `Slot/${slotId}`);
      expect(slotNow.body).toMatchObject({ status: "busy", meta: { versionId: "2" } });
    });
  });

  describe("the booking transaction under contention", () => {
    it("lets exactly one of 10 simultaneous transactions with the same version through; the rest get 409", async () => {
      // Harsher than the contract test: no reads in between, all 10 carry If-Match W/"1" and arrive
      // together, so HAPI itself must pick one winner and refuse the rest.
      const slotId = `probe-${RUN_ID}-slot-race`;
      await putSlot(slotId); // version 1
      const references = Array.from({ length: 10 }, (_, index) => `PROBE-${RUN_ID}-RACE-${index}`);

      const responses = await Promise.all(references.map((reference) => fhir("POST", "", { body: bookingTransaction(reference, slotId, "1") })));

      const statuses = responses.map((response) => response.status).sort();
      expect(statuses, JSON.stringify(responses.map((response) => response.body?.issue?.[0]?.diagnostics ?? "ok"))).toEqual([
        200, 409, 409, 409, 409, 409, 409, 409, 409, 409,
      ]);
      const created = await Promise.all(references.map(appointmentsWithReference));
      expect(created.flat()).toHaveLength(1);
      const slotNow = await fhir("GET", `Slot/${slotId}`);
      expect(slotNow.body).toMatchObject({ status: "busy", meta: { versionId: "2" } });
    });
  });

  describe("search freshness", () => {
    it("sees a write in the very next identical search (cached search reuse is off)", async () => {
      const slotId = `probe-${RUN_ID}-slot-fresh-search`;
      await putSlot(slotId, "free", "2031-03-12T10:00:00+03:00");
      const freeSlots = `Slot?schedule=Schedule/${ids.schedule}&status=free&start=ge2031-03-12&start=lt2031-03-13`;

      const before = await fhir("GET", freeSlots);
      expect(matches(before.body).map((resource) => resource.id)).toEqual([slotId]);

      await putSlot(slotId, "busy", "2031-03-12T10:00:00+03:00");
      const after = await fhir("GET", freeSlots);
      expect(matches(after.body)).toEqual([]);
    });
  });
});
