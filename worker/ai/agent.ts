// The tool loop: call the model, run the tools it asks for, give it the results, repeat
// until it answers with text. Used by /api/chat, the terminal chat and the evals.
//
// Before any of that, the emergency safety net looks at the patient's message (domain/emergency.ts).
// On a match, the turn ends there: a fixed message, a high-urgency ticket, and no model call.

import type { Content, Part } from "@google/genai";
import type { AppointmentCard, ChatEvent, ChatTurn, TicketCard, ToolCallSummary } from "../../shared/api-types.ts";
import { detectLanguage, normalizeDigits } from "../../shared/text.ts";
import type { Language } from "../../shared/types.ts";
import { detectEmergency, EMERGENCY_NUMBERS, emergencyReply } from "../domain/emergency.ts";
import type { EmergencyCategory } from "../domain/emergency.ts";
import { maskPhonesInText } from "../domain/phone.ts";
import { runTool } from "../tools/index.ts";
import type { ToolContext, ToolResult } from "../tools/index.ts";
import type { ModelClient } from "./gemini.ts";
import { buildSystemPrompt } from "./system-prompt.ts";
import { TOOL_DECLARATIONS } from "./tool-declarations.ts";

/**
 * Most model calls for one patient message. A normal turn needs 1 to 3 (e.g. find free slots,
 * then reply). The cap stops a confused model from looping and burning the free-tier quota.
 */
export const MAX_MODEL_CALLS = 5;

/**
 * Gemini 3 expects a "thought signature" on function calls it made itself. We don't keep the
 * original signatures across requests, and Gemini's docs allow this placeholder for function
 * calls that are replayed into the history rather than freshly generated.
 */
const REPLAYED_CALL_SIGNATURE = "skip_thought_signature_validator";

export interface ToolCallRecord extends ToolCallSummary {
  result: ToolResult;
}

export interface AgentReply {
  reply: string;
  events: ChatEvent[];
  /** Goes back to the browser and returns with the history next time (see ChatTurn.toolCalls). */
  toolCalls: ToolCallRecord[];
}

export interface AgentInput {
  model: ModelClient;
  history: ChatTurn[];
  message: string;
  ctx: ToolContext;
}

export async function runAgent({ model, history, message, ctx }: AgentInput): Promise<AgentReply> {
  // The confirming tools check the patient's yes against what was read back in the previous reply.
  const previous = history.at(-1);
  const previousReply = previous?.role === "assistant" ? previous.text : "";
  const toolCtx: ToolContext = { ...ctx, latestPatientMessage: message, previousReply };

  const emergency = detectEmergency(message);
  if (emergency) return emergencyTurn(emergency, message, toolCtx);

  const systemInstruction = buildSystemPrompt(ctx.now, detectLanguage(message));
  const contents: Content[] = [
    ...history.flatMap(toContents),
    { role: "user", parts: [{ text: normalizeDigits(message) }] },
  ];
  const toolCalls: ToolCallRecord[] = [];

  for (let call = 1; call <= MAX_MODEL_CALLS; call++) {
    const turn = await model.generate({ systemInstruction, contents, tools: TOOL_DECLARATIONS });

    // Appended exactly as received. Gemini 3 validates the thought signatures inside it on the
    // next call, and rejects the request if they were dropped or changed.
    contents.push(turn.content);

    if (turn.functionCalls.length === 0) {
      return finish(turn.text || fallbackReply(ctx.language), toolCalls);
    }

    // Tools run one after another, not in parallel: a find_free_slots followed by a
    // book_appointment in the same turn must happen in that order.
    const responses: Part[] = [];
    for (const functionCall of turn.functionCalls) {
      const name = functionCall.name ?? "";
      const args = functionCall.args ?? {};
      const result = await runTool(name, args, toolCtx);
      toolCalls.push({ name, args, result });
      responses.push({ functionResponse: { id: functionCall.id, name, response: result } });
    }
    contents.push({ role: "user", parts: responses });
  }

  return finish(fallbackReply(ctx.language), toolCalls);
}

/** Language of the whole conversation so far: a patient who mixed languages once stays "mixed". */
export function conversationLanguage(history: ChatTurn[], message: string): Language {
  const patientText = [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message].join(" ");
  return detectLanguage(patientText);
}

const EMERGENCY_LABELS: Record<EmergencyCategory, { en: string; ar: string }> = {
  chest_pain: { en: "chest pain", ar: "ألم في الصدر" },
  breathing: { en: "breathing difficulty", ar: "صعوبة في التنفس" },
  bleeding: { en: "heavy bleeding", ar: "نزيف" },
  unconscious: { en: "fainting or unconsciousness", ar: "إغماء أو فقدان وعي" },
  stroke: { en: "possible stroke", ar: "اشتباه جلطة" },
  seizure: { en: "seizure", ar: "تشنجات" },
  self_harm: { en: "thoughts of self-harm", ar: "أفكار إيذاء النفس" },
  poisoning: { en: "poisoning or overdose", ar: "تسمم أو جرعة زائدة" },
  severe_allergy: { en: "severe allergic reaction", ar: "حساسية شديدة" },
};

/**
 * The emergency turn: the fixed bilingual message and a high-urgency ticket, with no model call.
 * The ticket goes through the same handoff_to_staff tool the model uses, and is recorded as a
 * tool call, so the next turn's history shows the model that staff were already alerted.
 */
async function emergencyTurn(category: EmergencyCategory, message: string, ctx: ToolContext): Promise<AgentReply> {
  const label = EMERGENCY_LABELS[category];
  const excerpt = maskPhonesInText(message).slice(0, 200);
  const numbers = `${EMERGENCY_NUMBERS.unified} or ${EMERGENCY_NUMBERS.ambulance}`;
  const args = {
    reason: "emergency",
    urgency: "high",
    summary_en: `Possible emergency (${label.en}) described in the chat: "${excerpt}". The patient was told to call ${numbers} or go to the nearest emergency room.`,
    summary_ar: `حالة طارئة محتملة (${label.ar}) في المحادثة: "${excerpt}". طُلب من المريض الاتصال على ${EMERGENCY_NUMBERS.unified} أو ${EMERGENCY_NUMBERS.ambulance} أو التوجه لأقرب طوارئ.`,
  };
  const result = await runTool("handoff_to_staff", args, ctx);
  // The patient gets the message even if the ticket couldn't be stored: that part must never fail.
  return finish(emergencyReply(detectLanguage(message)), [{ name: "handoff_to_staff", args, result }]);
}

/**
 * Rebuilds an earlier turn in Gemini's own format.
 *
 * An assistant turn that used tools becomes three entries, exactly like a live turn:
 * the model's function calls, the tool results, then the model's reply. Tool results must
 * NOT be written into the history as plain text: the model then imitates that text and
 * "reports" a booking it never made, with an invented reference (a lesson from the hotel demo).
 */
function toContents(turn: ChatTurn): Content[] {
  if (turn.role === "user") return [{ role: "user", parts: [{ text: turn.text }] }];

  const contents: Content[] = [];
  const calls = turn.toolCalls ?? [];
  if (calls.length > 0) {
    contents.push({
      role: "model",
      parts: calls.map((call, index) => ({
        functionCall: { name: call.name, args: call.args },
        // Only the first call of a step needs a signature.
        ...(index === 0 && { thoughtSignature: REPLAYED_CALL_SIGNATURE }),
      })),
    });
    contents.push({
      role: "user",
      parts: calls.map((call) => ({ functionResponse: { name: call.name, response: call.result } })),
    });
  }
  contents.push({ role: "model", parts: [{ text: turn.text }] });
  return contents;
}

function finish(reply: string, toolCalls: ToolCallRecord[]): AgentReply {
  return { reply, events: eventsFrom(toolCalls), toolCalls };
}

/** Successful bookings, cancellations, moves and handoffs become cards in the chat UI. */
function eventsFrom(toolCalls: ToolCallRecord[]): ChatEvent[] {
  const events: ChatEvent[] = [];
  for (const { name, result } of toolCalls) {
    if (!result.ok) continue;
    const appointment = result.appointment as AppointmentCard;
    if (name === "book_appointment") events.push({ type: "appointment_booked", appointment });
    if (name === "cancel_appointment") events.push({ type: "appointment_cancelled", appointment });
    if (name === "reschedule_appointment") events.push({ type: "appointment_rescheduled", appointment });
    if (name === "handoff_to_staff") events.push({ type: "ticket_created", ticket: result.ticket as TicketCard });
  }
  return events;
}

function fallbackReply(language: Language): string {
  return language === "en"
    ? "Sorry, I couldn't complete that. Could you say it another way, or shall I pass you to the clinic team?"
    : "المعذرة، ما قدرت أكمل طلبك. ممكن توضح أكثر، أو أحولك لفريق العيادة؟";
}
