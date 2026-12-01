import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { hisApp } from "../his/index.ts";
import { app } from "./index.ts";

// The live setup: no FHIR_BASE_URL, so the hospital system is the Demo HIS behind the HIS binding,
// here running in-process on the test database. (The default test binding is a stub that answers
// 503, like a hospital system that is down.)
const withDemoHis = {
  ...env,
  HIS: { fetch: async (input: string, init?: RequestInit) => hisApp.fetch(new Request(input, init), { HIS_DB: env.HIS_DB }) },
} as unknown as Env;

describe("GET /api/health", () => {
  it("reports that the API, the database and the hospital system are up", async () => {
    const response = await app.request("/api/health", {}, withDemoHis);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      clinic: "Seaside Demo Clinic, Jeddah",
      openTickets: 0,
      hospitalSystem: { reachable: true, software: "Seaside Demo HIS 1.0.0", fhirVersion: "4.0.1" },
    });
  });

  it("answers 503 when the hospital system doesn't answer", async () => {
    const response = await app.request("/api/health", {}, env);

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, hospitalSystem: { reachable: false } });
  });
});

describe("unknown API paths", () => {
  it("answer with a JSON 404", async () => {
    const response = await app.request("/api/nothing-here", {}, env);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: "not_found" });
  });
});
