import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hisApp } from "../../his/index.ts";
import { resetClinic } from "../../his/reset.ts";
import type { FhirCall } from "../../shared/api-types.ts";
import { saveFhirCalls } from "../data/integration-log.ts";
import { RESET_PARTS } from "../data/reset-demo.ts";
import { riyadhToday } from "../domain/dates.ts";
import worker, { app } from "../index.ts";
import { maskName } from "../scheduling/fhir/masking.ts";
import { RESETS_PER_DAY } from "./staff.ts";

// The receptionist as deployed: no FHIR_BASE_URL, so the chat and the dashboard talk to the Demo HIS
// through the HIS binding. Here the binding runs the HIS app in-process on the test HIS_DB.
const hisBinding = { fetch: async (input: string, init?: RequestInit) => hisApp.fetch(new Request(input, init), { HIS_DB: env.HIS_DB }) };
const allowAll = { limit: async () => ({ success: true }) };
const testEnv = {
  ...env,
  GEMINI_API_KEY: "test-key-never-sent",
  FHIR_BASE_URL: "",
  FHIR_AUTH_TOKEN: "",
  HIS: hisBinding,
  CHAT_RATE_LIMITER: allowAll,
} as unknown as Env;

async function call(method: "GET" | "POST", path: string, environment: Env = testEnv, body?: unknown) {
  const ctx = createExecutionContext();
  const init: RequestInit = body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const response = await app.request(path, init, environment, ctx);
  await waitOnExecutionContext(ctx);
  return { status: response.status, headers: response.headers, body: (await response.json()) as any };
}

const PHONE = "+966500000999";

/** A ticket from a chat, with that chat's messages and FHIR calls logged, like routes/chat.ts leaves them. */
async function seedChat(sessionId: string) {
  // The emergency net answers without Gemini or FHIR, and leaves a ticket and the logged chat.
  const chat = await call("POST", "/api/chat", testEnv, { sessionId, message: `عندي ألم في صدري وما أقدر أتنفس، رقمي ${PHONE}`, history: [] });
  expect(chat.status).toBe(200);
  const ticketId: number = chat.body.events[0].ticket.id;
  await env.DB.prepare("UPDATE tickets SET phone = ? WHERE id = ?").bind(PHONE, ticketId).run();

  const fhirCall: FhirCall = {
    at: new Date().toISOString(),
    operation: "transaction: book",
    method: "POST",
    path: "(base)",
    status: 200,
    durationMs: 41,
    requestBody: '{"resourceType":"Bundle"}',
    responseBody: '{"resourceType":"Bundle","type":"transaction-response"}',
  };
  await saveFhirCalls(env.DB, sessionId, [{ ...fhirCall, operation: "read Slot", method: "GET", path: "Slot/slot-x", durationMs: 9 }, fhirCall]);
  return ticketId;
}

async function hisSlotCount() {
  const row = await env.HIS_DB.prepare("SELECT count(*) AS n FROM slots").first<{ n: number }>();
  return row?.n ?? 0;
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tickets"),
    env.DB.prepare("DELETE FROM conversations"),
    env.DB.prepare("DELETE FROM integration_log"),
    env.DB.prepare("DELETE FROM usage_counters"),
  ]);
});

describe("GET /api/staff/overview", () => {
  it("lists tickets and FHIR calls with phones masked and only a short chat tag, never the session id", async () => {
    const sessionId = "session-staff-overview-7f3a";
    await seedChat(sessionId);

    const { status, headers, body } = await call("GET", "/api/staff/overview");

    expect(status).toBe(200);
    expect(headers.get("cache-control")).toBe("no-store");
    expect(body.tickets).toHaveLength(1);
    expect(body.tickets[0]).toMatchObject({ reason: "emergency", urgency: "high", status: "open", chat: "7F3A", phone: "+9665•••••999" });
    expect(body.calls.map((logged: any) => logged.operation)).toEqual(["transaction: book", "read Slot"]); // newest first
    expect(body.fhirToday).toEqual({ calls: 2, errors: 0, medianMs: 25, bookings: 1, medianBookingMs: 41 });
    expect(body.messagesToday).toBe(1);
    const everything = JSON.stringify(body);
    expect(everything).not.toContain(sessionId);
    expect(everything).not.toContain("500000999");
  });
});

describe("tickets", () => {
  it("shows the chat behind a ticket, masked, with the FHIR calls made during it", async () => {
    const ticketId = await seedChat("session-staff-conversation");

    const { status, body } = await call("GET", `/api/staff/tickets/${ticketId}/conversation`);

    expect(status).toBe(200);
    expect(body.messages.map((message: any) => message.role)).toEqual(["patient", "assistant"]);
    expect(body.messages[0].text).toContain("+9665•••••999");
    expect(body.messages[1].tools).toEqual(["handoff_to_staff"]);
    expect(body.calls.map((logged: any) => logged.operation)).toEqual(["read Slot", "transaction: book"]); // in order
    expect(JSON.stringify(body)).not.toContain("500000999");

    const detail = await call("GET", `/api/staff/calls/${body.calls[1].id}`);
    expect(detail.body.call).toMatchObject({ operation: "transaction: book", requestBody: '{"resourceType":"Bundle"}' });
  });

  it("resolves a ticket once: resolving again keeps the first time", async () => {
    const ticketId = await seedChat("session-staff-resolve");

    const first = await call("POST", `/api/staff/tickets/${ticketId}/resolve`);
    const second = await call("POST", `/api/staff/tickets/${ticketId}/resolve`);

    expect(first.status).toBe(200);
    expect(first.body.ticket).toMatchObject({ id: ticketId, status: "resolved" });
    expect(second.body.ticket.resolvedAt).toBe(first.body.ticket.resolvedAt);
  });

  it("answers 404 and 400 for a ticket or call that isn't there", async () => {
    expect((await call("GET", "/api/staff/tickets/999/conversation")).status).toBe(404);
    expect((await call("POST", "/api/staff/tickets/999/resolve")).status).toBe(404);
    expect((await call("GET", "/api/staff/calls/999")).status).toBe(404);
    expect((await call("GET", "/api/staff/calls/abc")).status).toBe(400);
  });

  it("rate-limits the actions that change data", async () => {
    const limited = { ...testEnv, CHAT_RATE_LIMITER: { limit: async () => ({ success: false }) } } as unknown as Env;
    const { status, body } = await call("POST", "/api/staff/tickets/1/resolve", limited);
    expect(status).toBe(429);
    expect(body).toMatchObject({ ok: false, error: "rate_limited" });
  });
});

describe("reset and the week's schedule", () => {
  it("POST /reset rebuilds the Demo HIS and clears the receptionist's data, keeping today's counters", async () => {
    await seedChat("session-staff-reset");
    await env.DB.prepare("INSERT INTO usage_counters (day, key, count) VALUES ('2020-01-01', 'global', 5)").run();

    const { status, body } = await call("POST", "/api/staff/reset");

    expect(status).toBe(200);
    expect(body).toEqual({ ok: true, today: riyadhToday(new Date()), hospitalSystem: "rebuilt" });
    expect(await hisSlotCount()).toBeGreaterThan(2000);
    for (const table of ["tickets", "conversations", "integration_log"]) {
      const row = await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
      expect(row?.n, table).toBe(0);
    }
    const counters = await env.DB.prepare("SELECT day, key FROM usage_counters ORDER BY key").all();
    // The old day is gone; today's chat message (demo-wide and per visitor) and today's reset stay counted.
    expect(counters.results).toEqual([
      { day: riyadhToday(new Date()), key: "global" },
      { day: riyadhToday(new Date()), key: "resets" },
      { day: riyadhToday(new Date()), key: "visitor:local" },
    ]);
  });

  it("GET /schedule shows the next 7 days from the hospital system, with patient names masked", async () => {
    await call("POST", "/api/staff/reset");

    const { status, body } = await call("GET", "/api/staff/schedule");

    expect(status).toBe(200);
    expect(body.hospitalSystem).toBe("Seaside Demo HIS 1.0.0");
    expect(body.days).toHaveLength(7);
    expect(body.days[0]).toBe(riyadhToday(new Date()));
    const derm2 = body.doctors.find((doctor: any) => doctor.id === "dr-derm-2");
    const sara = derm2.appointments.find((appointment: any) => appointment.reference === "SDC-K7PX");
    expect(sara).toMatchObject({ time: "17:00", patient: maskName("Sara Al-Mutairi") });
    expect(JSON.stringify(body)).not.toContain("Sara Al-Mutairi");
    const totals = body.doctors.flatMap((doctor: any) => doctor.days).reduce((sum: number, day: any) => sum + day.free + day.busy, 0);
    expect(totals).toBeGreaterThan(500);
  });

  it("caps resets per day for the whole demo", async () => {
    await env.DB.prepare("INSERT INTO usage_counters (day, key, count) VALUES (?, 'resets', ?)").bind(riyadhToday(new Date()), RESETS_PER_DAY).run();
    const { status, body } = await call("POST", "/api/staff/reset");
    expect(status).toBe(429);
    expect(body).toEqual({ ok: false, error: "reset_limit" });
  });

  it("keeps a day of resets under half the Free plan's 100,000 D1 rows written", async () => {
    await resetClinic(env.HIS_DB, "2026-12-01", 0, 1, new Date());
    // HIS_DB, adding up the rows each batch wrote as D1 reports them (deletes and index entries count too).
    let rowsWritten = 0;
    const counting = {
      prepare: (query: string) => env.HIS_DB.prepare(query),
      batch: async (statements: D1PreparedStatement[]) => {
        const results = await env.HIS_DB.batch(statements);
        for (const result of results) rowsWritten += result.meta.rows_written ?? 0;
        return results;
      },
    } as unknown as D1Database;

    for (let part = 0; part < RESET_PARTS; part++) await resetClinic(counting, "2026-12-01", part, RESET_PARTS, new Date());

    expect(rowsWritten).toBeGreaterThan(5000); // it measured something real: 8,124 on 2026-12-01
    expect((RESETS_PER_DAY + 1) * rowsWritten).toBeLessThan(50_000); // the button's cap plus the nightly reset
  });

  it("the nightly Cron Trigger runs the same reset, dated by the trigger's time", async () => {
    await seedChat("session-staff-cron");
    await env.HIS_DB.prepare("DELETE FROM slots").run();
    const scheduledTime = Date.now();

    await worker.scheduled(createScheduledController({ scheduledTime, cron: "0 0 * * *" }), testEnv);

    expect(await hisSlotCount()).toBeGreaterThan(2000);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM tickets").first<{ n: number }>())?.n).toBe(0);
  });

  it("starts the Demo HIS rebuild over once when a part fails (a cold isolate over its CPU limit)", async () => {
    const parts: string[] = [];
    let failures = 1;
    const flaky = {
      fetch: async (input: string, init?: RequestInit) => {
        const part = new URL(input).searchParams.get("part")!;
        parts.push(part);
        if (part === "1" && failures-- > 0) return new Response("Worker exceeded CPU time limit.", { status: 503 });
        return hisBinding.fetch(input, init);
      },
    };

    const { status, body } = await call("POST", "/api/staff/reset", { ...testEnv, HIS: flaky } as unknown as Env);

    expect(status).toBe(200);
    expect(body.hospitalSystem).toBe("rebuilt");
    const all = Array.from({ length: RESET_PARTS }, (_, index) => String(index));
    expect(parts).toEqual(["0", "1", ...all]); // the second attempt starts from part 0
    expect(await hisSlotCount()).toBeGreaterThan(2000);
  });

  it("gives up after the second failed attempt and says the hospital system is unavailable", async () => {
    const broken = { fetch: async () => new Response("down", { status: 503 }) };
    const { status, body } = await call("POST", "/api/staff/reset", { ...testEnv, HIS: broken } as unknown as Env);
    expect(status).toBe(503);
    expect(body).toEqual({ ok: false, error: "hospital_unavailable" });
  });

  it("leaves a FHIR server at a URL alone, and says so", async () => {
    const onHapi = { ...testEnv, FHIR_BASE_URL: "http://hapi.test.invalid/fhir" } as unknown as Env;
    const { body } = await call("POST", "/api/staff/reset", onHapi);
    // Only the Demo HIS was rebuilt (it is bound); nothing was sent to the URL, which doesn't exist.
    expect(body).toMatchObject({ ok: true, hospitalSystem: "not_reset" });
    expect(RESET_PARTS).toBeGreaterThan(1);
  });
});
