import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { app } from "../index.ts";
import { parseChatRequest } from "./chat.ts";

// A key and a FHIR address that are never used: these tests stay on paths that call neither
// Gemini nor the hospital system (bad requests, missing configuration, the emergency safety net).
const testEnv: Env = { ...env, GEMINI_API_KEY: "test-key-never-sent", FHIR_BASE_URL: "http://fhir.test.invalid/fhir", FHIR_AUTH_TOKEN: "" };

async function postChat(body: unknown, environment: Env = testEnv) {
  const ctx = createExecutionContext();
  const response = await app.request(
    "/api/chat",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    environment,
    ctx,
  );
  await waitOnExecutionContext(ctx); // lets the after-the-reply logging finish
  return { status: response.status, body: (await response.json()) as any };
}

describe("POST /api/chat", () => {
  it("rejects a malformed request with the list of problems", async () => {
    const { status, body } = await postChat({ sessionId: "x", message: "" });
    expect(status).toBe(400);
    expect(body).toMatchObject({ ok: false, error: "invalid_request" });
    expect(body.problems).toHaveLength(3);
  });

  it("says the demo isn't configured when there is no FHIR server to book in (no URL, no HIS binding)", async () => {
    const noHospital = { ...testEnv, FHIR_BASE_URL: "", HIS: undefined } as unknown as Env;
    const { status, body } = await postChat({ sessionId: "session-0001", message: "hi", history: [] }, noHospital);
    expect(status).toBe(500);
    expect(body).toEqual({ ok: false, error: "not_configured" });
  });

  it("answers an emergency end to end: fixed message, ticket in D1, conversation logged", async () => {
    const { status, body } = await postChat({ sessionId: "session-emergency", message: "عندي ألم في صدري وما أقدر أتنفس", history: [] });

    expect(status).toBe(200);
    expect(body.reply).toContain("911");
    expect(body.events).toMatchObject([{ type: "ticket_created", ticket: { reason: "emergency", urgency: "high" } }]);

    const ticket = await env.DB.prepare("SELECT reason, urgency, session_id, language FROM tickets WHERE session_id = ?")
      .bind("session-emergency")
      .first();
    expect(ticket).toEqual({ reason: "emergency", urgency: "high", session_id: "session-emergency", language: "ar" });
    const logged = await env.DB.prepare("SELECT role FROM conversations WHERE session_id = ? ORDER BY id").bind("session-emergency").all();
    expect(logged.results.map((row) => row.role)).toEqual(["user", "tool", "assistant"]);
  });
});

describe("parseChatRequest", () => {
  it("keeps the recent history, starting with a patient message", () => {
    const history = Array.from({ length: 14 }, (_, index) => ({ role: index % 2 === 0 ? "user" : "assistant", text: `turn ${index}` }));
    const parsed = parseChatRequest({ sessionId: "session-0001", message: "  hello  ", history });
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;
    expect(parsed.message).toBe("hello");
    expect(parsed.history[0]).toMatchObject({ role: "user" });
    expect(parsed.history.length).toBeLessThanOrEqual(12);
  });

  it("refuses tool calls that aren't shaped like tool calls", () => {
    const parsed = parseChatRequest({
      sessionId: "session-0001",
      message: "hi",
      history: [{ role: "assistant", text: "ok", toolCalls: [{ name: 1 }] }],
    });
    expect(parsed).toMatchObject({ problems: [expect.stringContaining("history")] });
  });
});
