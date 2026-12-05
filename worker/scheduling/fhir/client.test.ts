// The FHIR client against a fake server: what goes over the wire, and how answers are read.
// (What a real server does with these requests is tested against HAPI in test/hapi.)

import { describe, expect, it } from "vitest";
import type { Bundle } from "../../../fhir/types.ts";
import { FhirClient, FhirRequestError, ifMatch, toQuery } from "./client.ts";
import type { FhirAuth } from "./client.ts";

const BASE = "https://fhir.example.test/fhir";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
}

/** A client whose fetch answers with `respond` and records every request. */
function fakeServer(respond: (call: Call) => Response, auth: FhirAuth = { type: "none" }) {
  const calls: Call[] = [];
  const client = new FhirClient({
    baseUrl: `${BASE}/`, // trailing slash on purpose: the client trims it
    auth,
    fetch: async (url, init) => {
      const call = {
        url,
        method: init.method ?? "GET",
        headers: init.headers as Record<string, string>,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      };
      calls.push(call);
      return respond(call);
    },
  });
  return { client, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/fhir+json", ...headers } });

const slot = { resourceType: "Slot", id: "slot-1", meta: { versionId: "3" }, schedule: { reference: "Schedule/s" }, status: "free", start: "x", end: "y" };

describe("read", () => {
  it("GETs [type]/[id] as FHIR JSON and returns the resource with its version", async () => {
    const { client, calls } = fakeServer(() => json(slot));

    const result = await client.read("Slot", "slot-1");

    expect(calls[0]).toMatchObject({ method: "GET", url: `${BASE}/Slot/slot-1`, headers: { Accept: "application/fhir+json" } });
    expect(result).toEqual({ resource: slot, version: "3" });
  });

  it("falls back to the ETag header for the version", async () => {
    const { client } = fakeServer(() => json({ ...slot, meta: undefined }, 200, { ETag: 'W/"7"' }));
    expect((await client.read("Slot", "slot-1"))?.version).toBe("7");
  });

  it("returns null for a resource that doesn't exist (404) or was deleted (410)", async () => {
    expect(await fakeServer(() => json({}, 404)).client.read("Slot", "nope")).toBeNull();
    expect(await fakeServer(() => json({}, 410)).client.read("Slot", "gone")).toBeNull();
  });
});

describe("search", () => {
  it("encodes the parameters: the + of a time zone travels as %2B, a repeated parameter repeats", async () => {
    const { client, calls } = fakeServer(() => json({ resourceType: "Bundle", type: "searchset" }));

    await client.search("Slot", {
      schedule: "Schedule/a,Schedule/b",
      start: ["ge2026-12-10T00:00:00+03:00", "lt2026-12-11T00:00:00+03:00"],
      identifier: "https://clinic.example/sid|DFC-K7PX",
      skipped: undefined,
    });

    expect(calls[0]?.url).toBe(
      `${BASE}/Slot?schedule=Schedule%2Fa%2CSchedule%2Fb&start=ge2026-12-10T00%3A00%3A00%2B03%3A00&start=lt2026-12-11T00%3A00%3A00%2B03%3A00&identifier=https%3A%2F%2Fclinic.example%2Fsid%7CDFC-K7PX`,
    );
  });

  it("reports the server's own explanation when a search is refused", async () => {
    const { client } = fakeServer(() =>
      json({ resourceType: "OperationOutcome", issue: [{ severity: "error", code: "processing", diagnostics: "Unknown search parameter" }] }, 400),
    );
    await expect(client.search("Slot", { colour: "blue" })).rejects.toThrow(/HTTP 400.*Unknown search parameter/);
    await expect(client.search("Slot", { colour: "blue" })).rejects.toBeInstanceOf(FhirRequestError);
  });
});

describe("paging", () => {
  const page = (entries: unknown[], next?: string): Bundle =>
    ({ resourceType: "Bundle", type: "searchset", entry: entries, link: next ? [{ relation: "next", url: next }] : [] }) as Bundle;

  it("follows next-page links on the same server, and separates matches from _include'd resources", async () => {
    const pages: Record<string, Bundle> = {
      [`${BASE}/PractitionerRole?active=true`]: page(
        [
          { resource: { resourceType: "PractitionerRole", id: "r1" }, search: { mode: "match" } },
          { resource: { resourceType: "Practitioner", id: "p1" }, search: { mode: "include" } },
        ],
        `${BASE}?_getpages=abc&_offset=1`,
      ),
      [`${BASE}?_getpages=abc&_offset=1`]: page([{ resource: { resourceType: "PractitionerRole", id: "r2" }, search: { mode: "match" } }]),
    };
    const { client } = fakeServer((call) => json(pages[call.url] ?? {}, pages[call.url] ? 200 : 404));

    const result = await client.searchAll("PractitionerRole", { active: "true" });

    expect(result.matches.map((resource) => resource.id)).toEqual(["r1", "r2"]);
    expect(result.included.map((resource) => resource.id)).toEqual(["p1"]);
  });

  it("refuses to follow a next-page link to another server, which would receive our credentials", async () => {
    const { client } = fakeServer(() => json({}));
    await expect(client.nextPage(page([], "https://elsewhere.example/fhir?page=2"))).rejects.toThrow(/leaves the FHIR server/);
  });

  it("says there is no next page on the last page", async () => {
    expect(await fakeServer(() => json({})).client.nextPage(page([]))).toBeNull();
  });
});

describe("transaction", () => {
  it("POSTs a transaction Bundle to the base URL", async () => {
    const { client, calls } = fakeServer(() => json({ resourceType: "Bundle", type: "transaction-response", entry: [] }));

    const result = await client.transaction([{ resource: slot as any, request: { method: "PUT", url: "Slot/slot-1", ifMatch: ifMatch("3") } }]);

    expect(calls[0]).toMatchObject({ method: "POST", url: BASE, headers: { "Content-Type": "application/fhir+json" } });
    expect(calls[0]?.body).toMatchObject({ resourceType: "Bundle", type: "transaction", entry: [{ request: { ifMatch: 'W/"3"' } }] });
    expect(result).toMatchObject({ ok: true, bundle: { type: "transaction-response" } });
  });

  it("turns a failed version check into a result, from 409 (HAPI) or 412", async () => {
    for (const status of [409, 412]) {
      const { client } = fakeServer(() => json({ resourceType: "OperationOutcome", issue: [] }, status));
      expect(await client.transaction([])).toEqual({ ok: false, reason: "version_conflict" });
    }
  });

  it("throws on any other failure", async () => {
    const { client } = fakeServer(() => new Response("<html>Bad gateway</html>", { status: 502 }));
    await expect(client.transaction([])).rejects.toThrow(/HTTP 502/);
  });
});

describe("auth and fetch", () => {
  it("sends a bearer token when configured, and nothing when not", async () => {
    const withToken = fakeServer(() => json(slot), { type: "bearer", token: "demo-token" });
    await withToken.client.read("Slot", "slot-1");
    expect(withToken.calls[0]?.headers.Authorization).toBe("Bearer demo-token");

    const without = fakeServer(() => json(slot));
    await without.client.read("Slot", "slot-1");
    expect(without.calls[0]?.headers.Authorization).toBeUndefined();
  });

  it("calls the injected fetch as a plain function, so the Workers runtime's global fetch works", async () => {
    // In Workers, `someObject.fetch = fetch; someObject.fetch(url)` throws "Illegal invocation".
    let receivedThis: unknown = "not called";
    const client = new FhirClient({
      baseUrl: BASE,
      auth: { type: "none" },
      fetch: function (this: unknown) {
        receivedThis = this;
        return Promise.resolve(json(slot));
      },
    });
    await client.read("Slot", "slot-1");
    expect(receivedThis).toBeUndefined();
  });
});

describe("toQuery", () => {
  it("leaves out undefined parameters", () => {
    expect(toQuery({ a: "1", b: undefined })).toBe("a=1");
  });
});
