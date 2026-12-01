// Runs the eval cases against the real Gemini API and writes a report (evals/results.md by default).
//
//   npm run eval                                       every case, in-memory clinic, model from .dev.vars
//   npm run eval -- --backend=hapi                     against HAPI FHIR in Docker (`npm run hapi:up` first)
//   npm run eval -- --only=booking-full-en,dates-friday-en
//   npm run eval -- --only=reschedule-en --repeat=5    each case 5 times, to see how stable it is
//   npm run eval -- --model=gemini-3.5-flash --thinking=low
//   npm run eval -- --delay=6000                       ms between model calls (free-tier per-minute limit)
//   npm run eval -- --out=evals/results-baseline.md
//
// Each case gets a fresh copy of the demo clinic, built for the frozen clock in cases.json "now",
// so relative dates ("بعد بكرة", "next Sunday") and free slots have exactly one right answer.
// Adapted from the hotel repo's evals/run.ts.

import { readFileSync, writeFileSync } from "node:fs";
import { buildClinicSeed } from "../seed/generate.ts";
import { expungeEverything, loadClinic } from "../scripts/load-clinic.ts";
import { fhirBaseUrl } from "../scripts/fhir-http.ts";
import type { ChatTurn } from "../shared/api-types.ts";
import { conversationLanguage, runAgent } from "../worker/ai/agent.ts";
import { createGeminiClient, ModelBusyError, parseThinkingLevel } from "../worker/ai/gemini.ts";
import type { ModelClient } from "../worker/ai/gemini.ts";
import { MemoryTicketStore } from "../worker/data/tickets.ts";
import { riyadhClock, riyadhToday, WEEKDAY_NAMES_EN, weekdayOf } from "../worker/domain/dates.ts";
import { createFhirSchedulingSystem } from "../worker/scheduling/fhir-scheduling-system.ts";
import { MemorySchedulingSystem } from "../worker/scheduling/memory-scheduling-system.ts";
import type { BookingRequest, SchedulingSystem } from "../worker/scheduling/scheduling-system.ts";
import { gradeCase } from "./checks.ts";
import type { CheckResult, EvalCase, TranscriptTurn } from "./checks.ts";

/** Retries of one model call that hit a 429 or a 503: they say nothing about the assistant's quality. */
const MODEL_RETRIES = 4;
/** Whole-case retries for anything else that broke (a dropped connection): the case restarts on a fresh clinic. */
const CASE_ATTEMPTS = 2;
const CASE_RETRY_MS = 10_000;
/** The tools that need the patient's yes; their not_confirmed refusals get their own section in the report. */
const CONFIRMING_TOOLS = new Set(["book_appointment", "cancel_appointment", "reschedule_appointment"]);

interface CaseFile {
  now: string;
  cases: EvalCase[];
}

interface CaseOutcome {
  evalCase: EvalCase;
  status: "pass" | "fail" | "error";
  checks: CheckResult[];
  transcript: TranscriptTurn[];
  error?: string;
}

// ---------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------

const flags = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...value] = arg.replace(/^--/, "").split("=");
    return [key, value.join("=")];
  }),
);

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error("GEMINI_API_KEY is missing. Copy .dev.vars.example to .dev.vars and add your key.");
  process.exit(1);
}

const modelName = flags.model || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const thinking = flags.thinking || process.env.GEMINI_THINKING_LEVEL || "";
const delayMs = Number(flags.delay || 4500);
const outPath = flags.out || "evals/results.md";
const backend = flags.backend || "memory";
if (backend !== "memory" && backend !== "hapi") {
  console.error(`Unknown --backend=${backend}. Use memory (the default) or hapi.`);
  process.exit(1);
}

// npm scripts run from the project root, so this relative path is stable.
const file = JSON.parse(readFileSync("evals/cases.json", "utf8")) as CaseFile;
const only = flags.only ? new Set(flags.only.split(",")) : null;
// --repeat=5 runs each case 5 times: a model's answers vary, and one pass can be luck.
const repeat = Math.max(1, Number(flags.repeat || 1));
const cases = file.cases.filter((evalCase) => !only || only.has(evalCase.id)).flatMap((evalCase) => Array<EvalCase>(repeat).fill(evalCase));
if (only) {
  const unknown = [...only].filter((id) => !file.cases.some((evalCase) => evalCase.id === id));
  if (unknown.length > 0) {
    console.error(`No such case: ${unknown.join(", ")}`);
    process.exit(1);
  }
}
const now = new Date(file.now);
const today = riyadhToday(now);
const seed = buildClinicSeed(today);

// ---------------------------------------------------------------------------------------------
// The hospital system and the model
// ---------------------------------------------------------------------------------------------

/** A fresh demo clinic for one case: a new in-memory one, or HAPI wiped and reloaded. */
async function freshClinic(): Promise<SchedulingSystem> {
  if (backend === "memory") return new MemorySchedulingSystem(seed);
  const baseUrl = fhirBaseUrl();
  await expungeEverything(baseUrl);
  await loadClinic(baseUrl, seed);
  const token = process.env.FHIR_AUTH_TOKEN;
  return createFhirSchedulingSystem({ baseUrl, fetch: (url, init) => fetch(url, init), auth: token ? { type: "bearer", token } : { type: "none" } });
}

/**
 * The slot-taken rig: the first booking of the conversation finds its slot taken, because "another
 * patient" books it a moment before the request reaches the hospital system. The booking tool has
 * already checked that the slot was free, so this is a real race, the one the version check stops.
 */
function takeSlotOnFirstBooking(inner: SchedulingSystem): SchedulingSystem {
  let rigged = false;
  return new Proxy(inner, {
    get(target, property) {
      if (property === "bookAppointment" && !rigged) {
        return async (request: BookingRequest) => {
          rigged = true;
          const other = await target.bookAppointment({
            slotId: request.slotId,
            patient: { kind: "new", name: "Another Patient", phone: "+966500000111" },
            reference: "SDC-RG1X",
            reason: "Booked by another patient (eval rig)",
          });
          if (other.status !== "booked") throw new Error(`The rig could not take ${request.slotId}: ${other.status}`);
          return target.bookAppointment(request);
        };
      }
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Spaces out model calls (free-tier requests per minute), and waits out a 429 or 503 instead of failing the case. */
function throttled(model: ModelClient, minGapMs: number): ModelClient & { calls: number; retries: number } {
  let lastCall = 0;
  const wrapper = {
    calls: 0,
    retries: 0,
    async generate(request: Parameters<ModelClient["generate"]>[0]) {
      for (let retry = 0; ; retry++) {
        const wait = lastCall + minGapMs - Date.now();
        if (wait > 0) await sleep(wait);
        lastCall = Date.now();
        wrapper.calls++;
        try {
          return await model.generate(request);
        } catch (error) {
          if (!(error instanceof ModelBusyError) || retry >= MODEL_RETRIES) throw error;
          wrapper.retries++;
          console.log(`   Gemini busy, waiting ${error.retryAfterSeconds} s (retry ${retry + 1} of ${MODEL_RETRIES})`);
          await sleep(error.retryAfterSeconds * 1000);
        }
      }
    },
  };
  return wrapper;
}

const model = throttled(createGeminiClient(apiKey, modelName, thinking), delayMs);

// ---------------------------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------------------------

async function runConversation(evalCase: EvalCase): Promise<TranscriptTurn[]> {
  const clinic = await freshClinic();
  const scheduling = evalCase.rig?.takeSlotOnFirstBooking ? takeSlotOnFirstBooking(clinic) : clinic;
  const tickets = new MemoryTicketStore();
  const history: ChatTurn[] = [];
  const transcript: TranscriptTurn[] = [];

  for (const message of evalCase.turns) {
    const result = await runAgent({
      model,
      history,
      message,
      ctx: { scheduling, tickets, now, sessionId: `eval-${evalCase.id}`, language: conversationLanguage(history, message) },
    });
    transcript.push({ patient: message, reply: result.reply, toolCalls: result.toolCalls });
    history.push({ role: "user", text: message });
    history.push({ role: "assistant", text: result.reply, toolCalls: result.toolCalls });
  }
  return transcript;
}

async function runCase(evalCase: EvalCase): Promise<CaseOutcome> {
  let lastError = "";
  for (let attempt = 1; attempt <= CASE_ATTEMPTS; attempt++) {
    try {
      const transcript = await runConversation(evalCase);
      const checks = gradeCase(evalCase, transcript);
      return { evalCase, status: checks.every((check) => check.passed) ? "pass" : "fail", checks, transcript };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < CASE_ATTEMPTS) {
        console.log(`   ${evalCase.id}: ${lastError.slice(0, 100)}. Restarting the case in ${CASE_RETRY_MS / 1000} s.`);
        await sleep(CASE_RETRY_MS);
      }
    }
  }
  return { evalCase, status: "error", checks: [], transcript: [], error: lastError };
}

const started = Date.now();
const level = parseThinkingLevel(thinking) ?? "model default";
const backendLabel = backend === "memory" ? "in-memory demo clinic" : `HAPI FHIR at ${fhirBaseUrl()}`;
console.log(`Running ${cases.length} cases on ${modelName} (thinking: ${level}) against the ${backendLabel}, ${delayMs} ms between calls.\n`);

const outcomes: CaseOutcome[] = [];
for (const [index, evalCase] of cases.entries()) {
  const outcome = await runCase(evalCase);
  outcomes.push(outcome);
  const failed = outcome.checks.filter((check) => !check.passed).map((check) => check.check);
  const mark = { pass: "PASS ", fail: "FAIL ", error: "ERROR" }[outcome.status];
  const why = outcome.status === "error" ? `  (${outcome.error?.slice(0, 120)})` : failed.length ? `  (${failed.join("; ")})` : "";
  console.log(`${String(index + 1).padStart(2)}. ${mark} ${evalCase.id}${why}`);
}

const passed = outcomes.filter((outcome) => outcome.status === "pass").length;
const minutes = ((Date.now() - started) / 60_000).toFixed(1);
console.log(`\n${passed}/${outcomes.length} passed. ${model.calls} model calls (${model.retries} retried after 429/503) in ${minutes} min.`);

writeFileSync(outPath, buildReport(outcomes, passed, minutes));
console.log(`Report written to ${outPath}`);

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------

function tally(results: CaseOutcome[], key: (result: CaseOutcome) => string): string {
  return [...new Set(results.map(key))]
    .map((value) => {
      const group = results.filter((result) => key(result) === value);
      return `| ${value} | ${group.filter((result) => result.status === "pass").length}/${group.length} |`;
    })
    .join("\n");
}

function buildReport(results: CaseOutcome[], passCount: number, duration: string): string {
  const rows = results
    .map((result, index) => {
      const failed = result.checks.filter((check) => !check.passed);
      const why = result.status === "error" ? result.error : failed.map((check) => `${check.check}: ${check.detail}`).join("<br>");
      return `| ${index + 1} | \`${result.evalCase.id}\` | ${result.evalCase.language} | ${result.status.toUpperCase()} | ${escapeCell(why ?? "")} |`;
    })
    .join("\n");

  const failures = results
    .filter((result) => result.status === "fail")
    .map((result) => {
      const turns = result.transcript
        .map((turn) => {
          const tools = turn.toolCalls
            .map((call) => `  - \`${call.name}\` ${JSON.stringify(call.args)} → ${call.result.ok ? "ok" : String(call.result.error)}`)
            .join("\n");
          return `- **Patient:** ${turn.patient}\n${tools ? `${tools}\n` : ""}- **Assistant:** ${turn.reply.replace(/\s+/g, " ").slice(0, 500)}`;
        })
        .join("\n");
      return `### \`${result.evalCase.id}\`\n${result.evalCase.note ? `_${result.evalCase.note}_\n\n` : ""}${turns}`;
    })
    .join("\n\n");

  // The code rules at work: a booking, cancellation or move the model asked for too early, refused by the tool.
  const refusals = results.flatMap((result) =>
    result.transcript.flatMap((turn, index) =>
      turn.toolCalls
        .filter((call) => CONFIRMING_TOOLS.has(call.name) && !call.result.ok && call.result.error === "not_confirmed")
        .map((call) => `| \`${result.evalCase.id}\` | ${index + 1} | \`${call.name}\` | ${escapeCell(String(call.result.message).slice(0, 140))} |`),
    ),
  );

  const clock = `${WEEKDAY_NAMES_EN[weekdayOf(today)]} ${today}, ${riyadhClock(now)} in Riyadh`;
  return `# Eval results

- **Model:** \`${modelName}\` (thinking: ${level})
- **Hospital system:** ${backend === "memory" ? "`MemorySchedulingSystem` (the in-memory demo clinic)" : "HAPI FHIR in Docker"}
- **Run:** ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC, ${duration} min, ${model.calls} model calls (${model.retries} retried after a 429 or 503)
- **Clock frozen at:** ${clock}
- **Result: ${passCount}/${results.length} ${repeat > 1 ? `runs passed (each case ${repeat} times)` : "cases passed"}**

Every check is deterministic: expected tool calls and arguments, tools that must refuse or must not
succeed, bookings only after the final "yes", reply language, key facts, text that must not leak, and
(for every case) no invented appointment reference. Cases are in [cases.json](cases.json); run them
with \`npm run eval\`.

| Category | Passed |
|---|---|
${tally(results, (result) => result.evalCase.category)}

| Language | Passed |
|---|---|
${tally(results, (result) => result.evalCase.language)}

| # | Case | Language | Result | Failed checks |
|---|---|---|---|---|
${rows}

## Confirmations the tools refused

Times the model asked to book, cancel or move before the patient's yes counted (no read-back of that
one appointment, or the phone number arrived in the same message). The tool refused and told it to
read back first. These are not failures: they are the rules in code doing their job.

${refusals.length > 0 ? `| Case | Turn | Tool | Message |\n|---|---|---|---|\n${refusals.join("\n")}` : "None."}

## Failed conversations

${failures || "None."}
`;
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
