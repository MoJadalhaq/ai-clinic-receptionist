// Puts the demo back to its starting state: the nightly Cron Trigger and the dashboard's Reset button.
//
//   - The hospital system: the Demo HIS rebuilds its clinic, dated from today, in RESET_PARTS
//     requests through the service binding (each one its own Free-plan CPU budget; his/reset.ts).
//     HAPI (local development, FHIR_BASE_URL set) is left alone: `npm run hapi:reset` does that.
//   - The receptionist's own data: tickets, chat logs and the integration log are cleared. Today's
//     message counters are kept on purpose, or pressing Reset would hand out a fresh daily AI budget.

import { riyadhToday } from "../domain/dates.ts";
import { DEMO_HIS_BASE_URL } from "../scheduling/from-env.ts";

/**
 * How many requests the Demo HIS rebuild is split into: part 0 wipes and generates the seed, the
 * other 7 each write a share of about equal weight (his/reset.ts). With 3 parts, production measured
 * 20, 8 and 19 ms of CPU per part, over the Free plan's 10 ms (docs/PLAN.md, Phase 6).
 */
export const RESET_PARTS = 8;
/**
 * A cold isolate pays V8's warm-up on its first part (12 to 16 ms measured cold), which can go over
 * the Free plan's 10 ms. So a failed rebuild is run once more from part 0, on the now-warm isolate.
 * Starting over is safe: part 0 wipes the clinic first.
 */
const REBUILD_ATTEMPTS = 2;

export interface DemoResetResult {
  today: string;
  hospitalSystem: "rebuilt" | "not_reset";
  parts: number;
  written: number;
}

export async function resetDemo(env: Env, now: Date): Promise<DemoResetResult> {
  const today = riyadhToday(now);
  let written = 0;
  // The Demo HIS is rebuilt whenever it is bound, even locally while the chat uses HAPI, so it is
  // ready the moment FHIR_BASE_URL is emptied. HAPI itself is never touched from here.
  const rebuildHis = Boolean(env.HIS);

  if (rebuildHis) {
    for (let attempt = 1; ; attempt++) {
      try {
        written = await rebuildDemoHis(env.HIS, today);
        break;
      } catch (error) {
        if (attempt >= REBUILD_ATTEMPTS) throw error;
        console.warn(`Demo HIS rebuild attempt ${attempt} failed, starting over:`, error);
      }
    }
  }

  await env.DB.batch([
    env.DB.prepare("DELETE FROM tickets"),
    env.DB.prepare("DELETE FROM conversations"),
    env.DB.prepare("DELETE FROM integration_log"),
    env.DB.prepare("DELETE FROM usage_counters WHERE day < ?").bind(today),
  ]);
  // What the chat books in: rebuilt if that's the Demo HIS, untouched if it's a FHIR server at a URL.
  const chatUsesHis = rebuildHis && !env.FHIR_BASE_URL;
  return { today, hospitalSystem: chatUsesHis ? "rebuilt" : "not_reset", parts: rebuildHis ? RESET_PARTS : 0, written };
}

/** All parts in order, with the same `today`: part 0 wipes the old clinic before writing its share. */
async function rebuildDemoHis(his: Fetcher, today: string): Promise<number> {
  const origin = new URL(DEMO_HIS_BASE_URL).origin;
  let written = 0;
  for (let part = 0; part < RESET_PARTS; part++) {
    const response = await his.fetch(`${origin}/admin/reset?today=${today}&part=${part}&parts=${RESET_PARTS}`, { method: "POST" });
    if (!response.ok) throw new Error(`Demo HIS reset part ${part} failed: HTTP ${response.status} ${await response.text()}`);
    written += ((await response.json()) as { written: number }).written;
  }
  return written;
}
