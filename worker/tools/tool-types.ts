import type { Language } from "../../shared/types.ts";
import type { TicketStore } from "../data/tickets.ts";
import type { SchedulingSystem } from "../scheduling/scheduling-system.ts";

/** Everything a tool needs from the outside world. Nothing is read from globals, so tools are easy to test. */
export interface ToolContext {
  /** The hospital's scheduling system: FHIR in the Worker, in memory in tests and evals. */
  scheduling: SchedulingSystem;
  /** Handoff tickets, in the receptionist's own database. */
  tickets: TicketStore;
  /** When the patient's message arrived. Passed in so tests and evals can freeze time. */
  now: Date;
  /** Chat session the call belongs to; null when a tool is run by hand. */
  sessionId: string | null;
  /** Language of the patient's messages, worked out by detectLanguage(), not reported by the model. */
  language: Language;
  /** The patient message being answered. The confirming tools use it to check details were read back first. */
  latestPatientMessage?: string;
  /**
   * The assistant's previous message ("" at the start of a chat): the read-back the patient's yes
   * answers. The confirming tools check the time they act on is in it. Set by the tool loop;
   * undefined when a tool runs outside a conversation.
   */
  previousReply?: string;
  /** Tests replace this to force a reference clash. */
  newReferenceCode?: () => string;
}

/**
 * What a tool hands back to the model, as plain JSON.
 * A failure is a normal result, not an exception: `message` tells the model what to do next
 * (fix an argument, ask the patient again, offer alternatives, hand off), and it can recover
 * within the same turn.
 */
export type ToolResult = ToolSuccess | ToolFailure;
export type ToolSuccess = { ok: true } & Record<string, unknown>;
export type ToolFailure = { ok: false; error: string; message: string } & Record<string, unknown>;

export type ToolHandler = (rawArgs: unknown, ctx: ToolContext) => Promise<ToolResult>;

export function fail(error: string, message: string, extra: Record<string, unknown> = {}): ToolFailure {
  return { ok: false, error, message, ...extra };
}
