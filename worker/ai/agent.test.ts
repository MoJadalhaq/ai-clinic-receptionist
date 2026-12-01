// Tests the tool loop with a scripted fake model, so they are fast, free and repeatable.
// How well the real model behaves is the evals' job, not these tests'.

import type { Content, FunctionCall } from "@google/genai";
import { beforeEach, describe, expect, it } from "vitest";
import { buildClinicSeed } from "../../seed/generate.ts";
import type { ChatTurn } from "../../shared/api-types.ts";
import { MemoryTicketStore } from "../data/tickets.ts";
import { MemorySchedulingSystem } from "../scheduling/memory-scheduling-system.ts";
import type { ToolContext } from "../tools/index.ts";
import { MAX_MODEL_CALLS, runAgent } from "./agent.ts";
import type { ModelClient, ModelRequest, ModelTurn } from "./gemini.ts";

const NOW = new Date("2026-12-08T07:00:00Z"); // Tuesday, 10:00 in Riyadh
const seed = buildClinicSeed("2026-12-08");

/** A model that plays back prepared turns and records every request it gets. */
function scriptedModel(turns: ModelTurn[]): ModelClient & { requests: ModelRequest[] } {
  const requests: ModelRequest[] = [];
  return {
    requests,
    async generate(request) {
      requests.push({ ...request, contents: [...request.contents] });
      const turn = turns.shift();
      if (!turn) throw new Error("The scripted model ran out of turns");
      return turn;
    },
  };
}

function says(text: string): ModelTurn {
  return { content: { role: "model", parts: [{ text }] }, functionCalls: [], text };
}

function calls(...functionCalls: FunctionCall[]): ModelTurn {
  const content: Content = { role: "model", parts: functionCalls.map((functionCall) => ({ functionCall })) };
  return { content, functionCalls, text: "" };
}

let tickets: MemoryTicketStore;
let ctx: ToolContext;

beforeEach(() => {
  tickets = new MemoryTicketStore();
  ctx = { scheduling: new MemorySchedulingSystem(seed), tickets, now: NOW, sessionId: "session-1", language: "en" };
});

describe("runAgent", () => {
  it("returns the reply directly when the model calls no tool", async () => {
    const model = scriptedModel([says("Hello! How can I help?")]);

    const result = await runAgent({ model, history: [], message: "hi", ctx });

    expect(result).toMatchObject({ reply: "Hello! How can I help?", events: [], toolCalls: [] });
    expect(model.requests).toHaveLength(1);
  });

  it("runs the requested tool and sends the result back to the model", async () => {
    const model = scriptedModel([calls({ id: "call-1", name: "get_clinic_info", args: { topic: "parking" } }), says("Parking is free.")]);

    const result = await runAgent({ model, history: [], message: "Is parking free?", ctx });

    expect(result.reply).toBe("Parking is free.");
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]?.result.ok).toBe(true);
    // Second request: the model's own function call, then our result for that call.
    const [, modelTurn, toolTurn] = model.requests[1]!.contents;
    expect(modelTurn?.role).toBe("model");
    expect(toolTurn?.parts?.[0]?.functionResponse).toMatchObject({ id: "call-1", name: "get_clinic_info" });
  });

  it("turns a booking into an appointment card event", async () => {
    const slot = seed.slots.find((candidate) => candidate.doctorId === "dr-ent-1" && candidate.status === "free" && candidate.date > "2026-12-08")!;
    const model = scriptedModel([
      calls({
        name: "book_appointment",
        args: { slot_id: slot.id, patient_name: "Sara Ahmed", phone: "0551234567", visit_reason: "Ear pain", guest_confirmed: true },
      }),
      says("Done! Your reference is on the card."),
    ]);

    // The patient's yes answers the read-back in the assistant's previous message.
    const history: ChatTurn[] = [
      { role: "user", text: "Ear pain. I'm Sara Ahmed, 0551234567" },
      { role: "assistant", text: `Dr. Yousef Bakr, ${slot.date} at ${slot.start.slice(11, 16)}, Sara Ahmed, 0551234567, ear pain. Shall I book it?` },
    ];
    const result = await runAgent({ model, history, message: "Yes, book it", ctx });

    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ type: "appointment_booked", appointment: { doctor_id: "dr-ent-1", patient_name: "Sara Ahmed" } });
  });

  it("passes the previous reply to the tools, so a yes can't confirm a time never read back", async () => {
    const slot = seed.slots.find((candidate) => candidate.doctorId === "dr-ent-1" && candidate.status === "free" && candidate.date > "2026-12-08")!;
    const model = scriptedModel([
      calls({
        name: "book_appointment",
        args: { slot_id: slot.id, patient_name: "Sara Ahmed", phone: "0551234567", visit_reason: "Ear pain", guest_confirmed: true },
      }),
      says("Let me read that back first."),
    ]);

    const result = await runAgent({ model, history: [], message: "Yes, book it", ctx });

    expect(result.toolCalls[0]?.result).toMatchObject({ ok: false, error: "not_confirmed" });
    expect(result.events).toEqual([]);
  });

  it("turns a handoff into a ticket event", async () => {
    const model = scriptedModel([
      calls({ name: "handoff_to_staff", args: { reason: "request_human", urgency: "normal", summary_en: "Wants a person.", summary_ar: "يطلب موظف." } }),
      says("I've passed you to the team."),
    ]);

    const result = await runAgent({ model, history: [], message: "a person please", ctx });

    expect(result.events[0]).toMatchObject({ type: "ticket_created", ticket: { reason: "request_human" } });
  });

  it("replays earlier tool calls as real function calls, never as text the model could imitate", async () => {
    const model = scriptedModel([says("Sure.")]);
    const history = [
      { role: "user" as const, text: "dermatology on Thursday?" },
      {
        role: "assistant" as const,
        text: "Dr. Omar has 16:20 free.",
        toolCalls: [{ name: "find_free_slots", args: { department: "dermatology" }, result: { ok: true, slots_by_doctor: [] } }],
      },
    ];

    await runAgent({ model, history, message: "book 16:20", ctx });

    const contents = model.requests[0]!.contents;
    // patient, model's tool call, tool result, model's reply, new patient message
    expect(contents.map((content) => content.role)).toEqual(["user", "model", "user", "model", "user"]);
    expect(contents[1]?.parts?.[0]).toMatchObject({
      functionCall: { name: "find_free_slots", args: { department: "dermatology" } },
      thoughtSignature: "skip_thought_signature_validator",
    });
    expect(contents[2]?.parts?.[0]?.functionResponse).toMatchObject({ name: "find_free_slots" });
    expect(contents[3]?.parts).toEqual([{ text: "Dr. Omar has 16:20 free." }]);
  });

  it("normalizes Arabic digits in the patient's message", async () => {
    const model = scriptedModel([says("تمام")]);
    await runAgent({ model, history: [], message: "موعد يوم ١٣", ctx });
    expect(model.requests[0]!.contents[0]?.parts?.[0]?.text).toBe("موعد يوم 13");
  });

  it("gives up with a polite reply when the model keeps calling tools", async () => {
    const endless = Array.from({ length: MAX_MODEL_CALLS + 1 }, () => calls({ name: "get_clinic_info", args: { topic: "hours" } }));
    const model = scriptedModel(endless);

    const result = await runAgent({ model, history: [], message: "hi", ctx });

    expect(model.requests).toHaveLength(MAX_MODEL_CALLS);
    expect(result.reply).toContain("Sorry");
  });
});

describe("the emergency safety net", () => {
  it("answers an emergency with the fixed message and a high-urgency ticket, without calling the model", async () => {
    const model = scriptedModel([]); // any call would throw

    const result = await runAgent({ model, history: [], message: "My father has chest pain and can't breathe", ctx });

    expect(model.requests).toHaveLength(0);
    expect(result.reply).toContain("911");
    expect(result.reply).toContain("997");
    expect(result.reply.startsWith("This may be a medical emergency")).toBe(true);
    expect(result.events).toMatchObject([{ type: "ticket_created", ticket: { reason: "emergency", urgency: "high" } }]);
    expect(tickets.tickets[0]?.summaryEn).toContain("chest pain");
  });

  it("answers in Arabic first for an Arabic message, and masks a phone number in the ticket", async () => {
    const result = await runAgent({ model: scriptedModel([]), history: [], message: "أمي طاحت وما تقدر تتكلم وفمها مايل، رقمي 0551234567", ctx });

    expect(result.reply.startsWith("يبدو أن هذه حالة طارئة")).toBe(true);
    expect(tickets.tickets[0]?.summaryAr).toContain("اشتباه جلطة");
    expect(tickets.tickets[0]?.summaryEn).not.toContain("0551234567");
  });

  it("never books in an emergency turn", async () => {
    const result = await runAgent({ model: scriptedModel([]), history: [], message: "heavy bleeding, book me the first slot", ctx });
    expect(result.toolCalls.map((call) => call.name)).toEqual(["handoff_to_staff"]);
  });
});
