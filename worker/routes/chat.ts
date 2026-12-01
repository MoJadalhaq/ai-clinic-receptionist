import { Hono } from "hono";
import type { ChatFailure, ChatRequest, ChatSuccess, ChatTurn } from "../../shared/api-types.ts";
import { isRecord } from "../../shared/text.ts";
import { conversationLanguage, runAgent } from "../ai/agent.ts";
import type { AgentReply } from "../ai/agent.ts";
import { createGeminiClient, ModelBusyError } from "../ai/gemini.ts";
import { saveFhirCalls } from "../data/integration-log.ts";
import { D1TicketStore } from "../data/tickets.ts";
import { takeDailyQuota } from "../middleware/daily-quota.ts";
import { createFhirSchedulingSystem } from "../scheduling/fhir-scheduling-system.ts";
import { FhirCallRecorder } from "../scheduling/fhir/logging-fetch.ts";
import { fhirConfigFromEnv } from "../scheduling/from-env.ts";

const MAX_MESSAGE_LENGTH = 1000;
const MAX_TURN_LENGTH = 4000;
/** Only the most recent turns are sent to the model: enough for a booking, and it caps the tokens per request. */
const MAX_HISTORY_TURNS = 12;
const BURST_RETRY_SECONDS = 60;
// A turn has at most 5 model calls, usually with 1 or 2 tool calls each; the first live Hijazi
// booking used 4 in its first turn. Above this, the browser's history would be refused.
const MAX_TOOL_CALLS_PER_TURN = 12;
// Slot searches return more JSON than the hotel's tools did, so a turn's tool calls get more room.
const MAX_TOOL_CALLS_JSON_LENGTH = 32_000;

export const chat = new Hono<{ Bindings: Env }>();

chat.post("/", async (c) => {
  // 1. Burst limit per visitor. Checked before anything else so floods cost nothing.
  //    The IP is the only identifier an anonymous patient has (docs/PLAN.md, hotel decision 10).
  const visitor = c.req.header("cf-connecting-ip") ?? "local";
  const { success } = await c.env.CHAT_RATE_LIMITER.limit({ key: visitor });
  if (!success) return c.json(failure("rate_limited", BURST_RETRY_SECONDS), 429);

  // 2. Validate the request body.
  const parsed = parseChatRequest(await c.req.json().catch(() => null));
  if ("problems" in parsed) return c.json({ ...failure("invalid_request"), problems: parsed.problems }, 400);

  const fhirConfig = fhirConfigFromEnv(c.env);
  if (!c.env.GEMINI_API_KEY || !fhirConfig) {
    console.error("GEMINI_API_KEY is not set, or there is no hospital system (FHIR_BASE_URL or the HIS binding)");
    return c.json(failure("not_configured"), 500);
  }
  // Every FHIR call of this turn is recorded for the integration log (masked as it is recorded).
  const recorder = new FhirCallRecorder();
  const scheduling = createFhirSchedulingSystem(recorder.wrap(fhirConfig));

  // 3. Daily budget, counted only for valid requests that will reach the model.
  const now = new Date();
  const quota = await takeDailyQuota(
    c.env.DB,
    visitor,
    { perVisitor: c.env.DAILY_MESSAGES_PER_VISITOR, total: c.env.DAILY_MESSAGES_TOTAL },
    now,
  );
  if (!quota.allowed) {
    return c.json(failure(quota.scope === "visitor" ? "daily_limit" : "demo_quota_used", quota.retryAfterSeconds), 429);
  }

  // 4. Run the tool loop (the emergency check inside it comes first).
  const { sessionId, message, history } = parsed;
  try {
    const result = await runAgent({
      model: createGeminiClient(c.env.GEMINI_API_KEY, c.env.GEMINI_MODEL, c.env.GEMINI_THINKING_LEVEL),
      history,
      message,
      ctx: {
        scheduling,
        tickets: new D1TicketStore(c.env.DB),
        now,
        sessionId,
        language: conversationLanguage(history, message),
      },
    });

    // Logging happens after the response is sent, so it never slows the reply down.
    c.executionCtx.waitUntil(logTurn(c.env.DB, sessionId, message, result, now));
    c.executionCtx.waitUntil(saveFhirCalls(c.env.DB, sessionId, recorder.calls).catch((error) => console.error("Could not save the FHIR calls:", error)));

    const body: ChatSuccess = { ok: true, reply: result.reply, events: result.events, toolCalls: result.toolCalls, fhirCalls: recorder.calls };
    return c.json(body);
  } catch (error) {
    // Calls made before a failure are still worth keeping: they may show what went wrong.
    c.executionCtx.waitUntil(saveFhirCalls(c.env.DB, sessionId, recorder.calls).catch(() => undefined));
    if (error instanceof ModelBusyError) return c.json(failure("model_busy", error.retryAfterSeconds), 429);
    console.error("Chat turn failed:", error);
    return c.json(failure("internal_error"), 500);
  }
});

function failure(error: ChatFailure["error"], retryAfterSeconds?: number): ChatFailure {
  return retryAfterSeconds ? { ok: false, error, retryAfterSeconds } : { ok: false, error };
}

/** Checks the body by hand: three fields don't justify a validation library. */
export function parseChatRequest(body: unknown): ChatRequest | { problems: string[] } {
  const problems: string[] = [];
  if (!isRecord(body)) return { problems: ["body must be a JSON object"] };

  const { sessionId, message, history } = body;
  if (typeof sessionId !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(sessionId)) {
    problems.push("sessionId: 8 to 64 letters, digits or dashes");
  }
  if (typeof message !== "string" || message.trim() === "" || message.length > MAX_MESSAGE_LENGTH) {
    problems.push(`message: non-empty text, at most ${MAX_MESSAGE_LENGTH} characters`);
  }
  if (!Array.isArray(history) || !history.every(isChatTurn)) {
    problems.push("history: a list of { role: 'user' | 'assistant', text, toolCalls? }");
  }
  if (problems.length > 0) return { problems };

  const recent = (history as ChatTurn[]).slice(-MAX_HISTORY_TURNS);
  // The cut can land mid-exchange. The conversation sent to the model should start with the patient.
  while (recent[0]?.role === "assistant") recent.shift();

  return { sessionId: sessionId as string, message: (message as string).trim(), history: recent };
}

function isChatTurn(value: unknown): value is ChatTurn {
  if (!isRecord(value)) return false;
  const roleOk = value.role === "user" || value.role === "assistant";
  const textOk = typeof value.text === "string" && value.text.length <= MAX_TURN_LENGTH;
  const callsOk = value.toolCalls === undefined || isToolCallList(value.toolCalls);
  return roleOk && textOk && callsOk;
}

function isToolCallList(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > MAX_TOOL_CALLS_PER_TURN) return false;
  if (JSON.stringify(value).length > MAX_TOOL_CALLS_JSON_LENGTH) return false;
  return value.every((call) => isRecord(call) && typeof call.name === "string" && isRecord(call.args) && isRecord(call.result));
}

/** Keeps a short transcript so staff can read the conversation behind a ticket. Wiped by the nightly reset. */
async function logTurn(db: D1Database, sessionId: string, message: string, result: AgentReply, now: Date) {
  const insert = db.prepare(
    "INSERT INTO conversations (session_id, role, content, language, created_at) VALUES (?, ?, ?, ?, ?)",
  );
  const at = now.toISOString();
  const rows = [insert.bind(sessionId, "user", message, null, at)];
  if (result.toolCalls.length > 0) rows.push(insert.bind(sessionId, "tool", JSON.stringify(result.toolCalls), null, at));
  rows.push(insert.bind(sessionId, "assistant", result.reply, null, at));

  try {
    await db.batch(rows);
  } catch (error) {
    console.error("Could not log the conversation:", error);
  }
}
