// Chat with the receptionist from the terminal, using the real Gemini API.
//
//   npm run chat                                   interactive, against HAPI (empty line to quit)
//   npm run chat -- --backend=memory               against the in-memory clinic, no Docker needed
//   npm run chat -- "first message" "second one"   sends each message in turn, then exits
//   npm run chat -- --delay=20000 "one" "two"      waits 20 s between scripted messages
//
// The --delay is for the Gemini free tier's requests-per-minute limit: one patient message can
// take 2 to 4 model calls, so a scripted conversation sent at full speed gets 429s halfway.
//
// Reads GEMINI_API_KEY, GEMINI_MODEL and FHIR_BASE_URL from .dev.vars. Bookings go into the
// hospital system you chose; handoff tickets stay in memory (nothing is written to D1).

import { createInterface } from "node:readline/promises";
import type { ChatTurn } from "../shared/api-types.ts";
import { conversationLanguage, runAgent } from "../worker/ai/agent.ts";
import { createGeminiClient, ModelBusyError } from "../worker/ai/gemini.ts";
import { MemoryTicketStore } from "../worker/data/tickets.ts";
import { riyadhClock, riyadhToday } from "../worker/domain/dates.ts";
import { argsWithoutBackend, backendFromArgs } from "./backend.ts";

const apiKey = process.env.GEMINI_API_KEY;
const modelName = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
if (!apiKey) {
  console.error("GEMINI_API_KEY is missing. Copy .dev.vars.example to .dev.vars and add your key.");
  process.exit(1);
}

const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

const model = createGeminiClient(apiKey, modelName, process.env.GEMINI_THINKING_LEVEL);
const { scheduling, label } = backendFromArgs(process.argv.slice(2));
const tickets = new MemoryTicketStore();
const sessionId = `cli-${crypto.randomUUID()}`;
const history: ChatTurn[] = [];

async function send(message: string): Promise<void> {
  let result;
  try {
    result = await runAgent({
      model,
      history,
      message,
      ctx: { scheduling, tickets, now: new Date(), sessionId, language: conversationLanguage(history, message) },
    });
  } catch (error) {
    const reason =
      error instanceof ModelBusyError
        ? `Gemini is busy or the quota is used up. Try again in ${error.retryAfterSeconds} s.`
        : `The request failed: ${error instanceof Error ? error.message : String(error)}. Check your connection and try again.`;
    console.log(`${DIM}  ${reason}${RESET}\n`);
    return;
  }

  for (const { name, args, result: toolResult } of result.toolCalls) {
    const outcome = toolResult.ok ? "ok" : `failed: ${toolResult.error}`;
    console.log(`${DIM}  -> ${name} ${JSON.stringify(args)} (${outcome})${RESET}`);
  }
  console.log(`Receptionist: ${result.reply}\n`);

  history.push({ role: "user", text: message });
  history.push({ role: "assistant", text: result.reply, toolCalls: result.toolCalls });
}

const now = new Date();
console.log(`${DIM}Model: ${modelName}. Hospital system: ${label}. Now in Riyadh: ${riyadhToday(now)} ${riyadhClock(now)}.${RESET}\n`);

const delayMs = Number(process.argv.find((arg) => arg.startsWith("--delay="))?.split("=")[1] ?? 0);
const scripted = argsWithoutBackend(process.argv.slice(2)).filter((arg) => !arg.startsWith("--delay="));
if (scripted.length > 0) {
  for (const [index, message] of scripted.entries()) {
    if (index > 0 && delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    console.log(`Patient: ${message}`);
    await send(message);
  }
} else {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  for (;;) {
    const message = (await terminal.question("Patient: ")).trim();
    if (!message) break;
    await send(message);
  }
  terminal.close();
}
