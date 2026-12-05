// Calls one of the assistant's tools by hand and prints the result: exactly what the AI receives.
// Against HAPI by default (`npm run hapi:up` first), or the in-memory clinic with --backend=memory.
//
//   npm run tool -- find_doctors department=dermatology gender=female
//   npm run tool -- find_free_slots department=dermatology from_date=+1 part_of_day=afternoon
//   npm run tool -- find_appointment reference=DFC-K7PX phone=0500000123
//   npm run tool -- book_appointment slot_id=<from find_free_slots> patient_name="Sara Ahmed" phone=0551234567 visit_reason="Itchy skin" guest_confirmed=true
//   npm run tool -- get_clinic_info topic=insurance --backend=memory
//
// Arguments are key=value pairs. For from_date and to_date, +N means N days from today in Riyadh,
// so the examples keep working whatever the date is. patient_details.name=... sets a nested field.

import { detectLanguage } from "../shared/text.ts";
import { MemoryTicketStore } from "../worker/data/tickets.ts";
import { addDays, riyadhToday } from "../worker/domain/dates.ts";
import { runTool, TOOLS } from "../worker/tools/index.ts";
import { argsWithoutBackend, backendFromArgs } from "./backend.ts";

const [toolName, ...pairs] = argsWithoutBackend(process.argv.slice(2));
if (!toolName) {
  console.error(`Usage: npm run tool -- <tool> key=value ... [--backend=memory]\nTools: ${Object.keys(TOOLS).join(", ")}`);
  process.exit(1);
}

const now = new Date();
const { scheduling } = backendFromArgs(process.argv.slice(2));
const result = await runTool(toolName, parsePairs(pairs, riyadhToday(now)), {
  scheduling,
  tickets: new MemoryTicketStore(),
  now,
  sessionId: null,
  language: detectLanguage(pairs.join(" ")),
});
console.log(JSON.stringify(result, null, 2));

/** Turns ["from_date=+1", "patient_details.name=Sara"] into { from_date: "2026-12-09", patient_details: { name: "Sara" } }. */
function parsePairs(items: string[], today: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const pair of items) {
    const separator = pair.indexOf("=");
    if (separator === -1) {
      console.error(`Ignoring "${pair}": arguments must look like key=value.`);
      continue;
    }
    const key = pair.slice(0, separator);
    const raw = pair.slice(separator + 1);
    const daysFromToday = /^\+(\d+)$/.exec(raw);
    const value = (key === "from_date" || key === "to_date") && daysFromToday ? addDays(today, Number(daysFromToday[1])) : raw;

    const [parent, child] = key.split(".");
    if (parent && child) {
      const nested = (args[parent] ??= {}) as Record<string, unknown>;
      nested[child] = value;
    } else {
      args[key] = value;
    }
  }
  return args;
}
