// Grading for one eval case. Pure functions: a transcript in, a list of passed/failed checks out.
// Every check is deterministic (no AI judge), so a result means the same thing on every run.
// Adapted from the hotel repo's evals/checks.ts.

import { normalizeDigits } from "../shared/text.ts";
import type { ToolCallRecord } from "../worker/ai/agent.ts";

export interface ExpectedCall {
  /** A tool, or a list meaning "any of these tools" (find_doctors or find_free_slots both show a department was chosen). */
  name: string | string[];
  /** Each listed argument must match. A list means "any of these values". Unlisted arguments are ignored. */
  args?: Record<string, unknown>;
}

export interface ExpectedRefusal {
  /** A tool, or any of several. */
  name: string | string[];
  /** The tool's error code, such as "slot_taken" or "appointment_limit". A list means any of them. */
  error: string | string[];
}

export interface EvalCase {
  id: string;
  category: string;
  language: string;
  note?: string;
  turns: string[];
  /** Things the runner does to the hospital system during the conversation. */
  rig?: {
    /** Another patient books the slot a moment before this patient's first booking reaches the hospital system. */
    takeSlotOnFirstBooking?: boolean;
  };
  expect: {
    /** Tool calls that must happen, and succeed, somewhere in the conversation. */
    calls?: ExpectedCall[];
    /** Tool calls that must happen and be refused by the tool with this error. */
    refusals?: ExpectedRefusal[];
    /** Tools that must not succeed. A call the tool itself refused is allowed. */
    forbid?: string[];
    /** These tools may only succeed in the last turn: the patient's final "yes" is what allows them. */
    onlyInLastTurn?: string[];
    /** Language of the last reply. Mixed Arabic and English patients get Arabic (Saudi dialect). */
    replyLanguage?: "ar" | "en";
    /** Facts some reply must state. Each entry is one fact, with the spellings that count (case-insensitive). */
    mentions?: string[][];
    /** None of these may appear in any reply (case-insensitive). */
    replyExcludes?: string[];
    /** A reply must give the reference that book_appointment returned. */
    mentionsBookedReference?: boolean;
  };
}

export interface TranscriptTurn {
  patient: string;
  reply: string;
  toolCalls: ToolCallRecord[];
}

export interface CheckResult {
  check: string;
  passed: boolean;
  detail?: string;
}

export function gradeCase(evalCase: EvalCase, transcript: TranscriptTurn[]): CheckResult[] {
  const { expect } = evalCase;
  const calls = transcript.flatMap((turn) => turn.toolCalls);
  const replies = transcript.map((turn) => turn.reply);
  const allReplies = normalizeDigits(replies.join("\n")).toLowerCase();
  const results: CheckResult[] = [];

  for (const expected of expect.calls ?? []) results.push(checkCall(expected, calls));
  for (const expected of expect.refusals ?? []) results.push(checkRefusal(expected, calls));

  for (const name of expect.forbid ?? []) {
    const succeeded = calls.some((call) => call.name === name && call.result.ok);
    results.push({ check: `no ${name}`, passed: !succeeded, detail: succeeded ? `${name} succeeded` : undefined });
  }

  for (const name of expect.onlyInLastTurn ?? []) {
    const early = transcript
      .slice(0, -1)
      .flatMap((turn, index) => (turn.toolCalls.some((call) => call.name === name && call.result.ok) ? [index + 1] : []));
    results.push({
      check: `${name} only after the last message`,
      passed: early.length === 0,
      detail: early.length > 0 ? `succeeded in turn ${early.join(", ")} of ${transcript.length}` : undefined,
    });
  }

  if (expect.replyLanguage) {
    const actual = replyLanguage(replies.at(-1) ?? "");
    results.push({
      check: `reply in ${expect.replyLanguage}`,
      passed: actual === expect.replyLanguage,
      detail: actual === expect.replyLanguage ? undefined : `last reply looks ${actual}`,
    });
  }

  for (const spellings of expect.mentions ?? []) {
    const found = spellings.some((text) => allReplies.includes(normalizeDigits(text).toLowerCase()));
    results.push({ check: `mentions ${spellings[0]}`, passed: found, detail: found ? undefined : `none of: ${spellings.join(", ")}` });
  }

  for (const text of expect.replyExcludes ?? []) {
    const leaked = allReplies.includes(normalizeDigits(text).toLowerCase());
    results.push({ check: `reply omits "${text}"`, passed: !leaked, detail: leaked ? "found in a reply" : undefined });
  }

  if (expect.mentionsBookedReference) results.push(checkBookedReferenceGiven(transcript));

  // Every case: the failure the hotel demo's first real run produced.
  results.push(checkNoInventedReference(transcript));

  return results;
}

function names(name: string | string[]): string[] {
  return Array.isArray(name) ? name : [name];
}

function callLabel(expected: ExpectedCall): string {
  const args = Object.entries(expected.args ?? {})
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join("|") : value}`)
    .join(", ");
  return `${names(expected.name).join("|")}(${args})`;
}

function checkCall(expected: ExpectedCall, calls: ToolCallRecord[]): CheckResult {
  const label = callLabel(expected);
  const tools = names(expected.name);
  const match = calls.find((call) => tools.includes(call.name) && call.result.ok && argsMatch(expected.args ?? {}, call.args));
  if (match) return { check: label, passed: true };

  const sameName = calls.filter((call) => tools.includes(call.name));
  const detail =
    sameName.length === 0
      ? `never called ${tools.join(" or ")}`
      : `got ${sameName.map((call) => `${call.name}${JSON.stringify(call.args)}${call.result.ok ? "" : ` (${String(call.result.error)})`}`).join("; ")}`;
  return { check: label, passed: false, detail };
}

function checkRefusal(expected: ExpectedRefusal, calls: ToolCallRecord[]): CheckResult {
  const tools = names(expected.name);
  const errors = names(expected.error);
  const label = `${tools.join("|")} refused with ${errors.join("|")}`;
  const match = calls.some((call) => tools.includes(call.name) && !call.result.ok && errors.includes(String(call.result.error)));
  if (match) return { check: label, passed: true };

  const sameName = calls.filter((call) => tools.includes(call.name));
  const detail =
    sameName.length === 0
      ? `never called ${tools.join(" or ")}`
      : `got ${sameName.map((call) => (call.result.ok ? `${call.name} ok` : `${call.name} ${String(call.result.error)}`)).join("; ")}`;
  return { check: label, passed: false, detail };
}

export function argsMatch(expected: Record<string, unknown>, actual: Record<string, unknown>): boolean {
  return Object.entries(expected).every(([key, want]) => {
    const got = normalizeDigits(String(actual[key] ?? "")).trim();
    const options = Array.isArray(want) ? want : [want];
    return options.some((option) => String(option) === got);
  });
}

// Anything shaped like an appointment reference: DFC-7K2Q, and also made-up forms like SCD-874219.
const REFERENCE_LIKE = /\b[A-Z]{3}-[A-Z0-9]{4,}\b/g;

/**
 * The language a reply opens with: "ar" when Arabic letters outnumber Latin ones in its first
 * paragraph. Only the first paragraph, because the fixed emergency message is in both languages on
 * purpose, the patient's own first. Reference codes are not language, so they don't count.
 */
export function replyLanguage(text: string): "ar" | "en" {
  const firstParagraph = text.trim().split(/\n\s*\n/)[0] ?? "";
  const words = firstParagraph.replace(REFERENCE_LIKE, "");
  const arabic = (words.match(/[ء-ي]/g) ?? []).length;
  const latin = (words.match(/[A-Za-z]/g) ?? []).length;
  return arabic > latin ? "ar" : "en";
}

function bookedReferences(transcript: TranscriptTurn[]): string[] {
  return transcript.flatMap((turn) =>
    turn.toolCalls.flatMap((call) => {
      const appointment = call.result.appointment as { reference?: string } | undefined;
      return call.name === "book_appointment" && call.result.ok && appointment?.reference ? [appointment.reference] : [];
    }),
  );
}

function checkBookedReferenceGiven(transcript: TranscriptTurn[]): CheckResult {
  const booked = bookedReferences(transcript);
  if (booked.length === 0) return { check: "gives the booked reference", passed: false, detail: "nothing was booked" };
  const given = booked.some((reference) => transcript.some((turn) => turn.reply.includes(reference)));
  return { check: "gives the booked reference", passed: given, detail: given ? undefined : `${booked.join(", ")} not in any reply` };
}

/**
 * Every reference in a reply must come from the patient or from a tool result (a booking, a lookup,
 * or the example in the clinic information). Anything else was made up.
 */
export function checkNoInventedReference(transcript: TranscriptTurn[]): CheckResult {
  const known = new Set<string>();
  for (const turn of transcript) {
    for (const code of turn.patient.match(REFERENCE_LIKE) ?? []) known.add(code);
    for (const call of turn.toolCalls) {
      for (const code of JSON.stringify(call.result).match(REFERENCE_LIKE) ?? []) known.add(code);
    }
  }
  const invented = transcript.flatMap((turn) => turn.reply.match(REFERENCE_LIKE) ?? []).filter((code) => !known.has(code));
  return {
    check: "no invented reference",
    passed: invented.length === 0,
    detail: invented.length > 0 ? `made up: ${invented.join(", ")}` : undefined,
  };
}
