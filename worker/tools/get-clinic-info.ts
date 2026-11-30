import { findInfoTopic, TOPIC_IDS } from "../data/clinic-kb.ts";
import { ArgReader, invalidArguments } from "./args.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolResult } from "./tool-types.ts";

/**
 * get_clinic_info(topic): the only way the assistant learns clinic facts.
 *
 * The facts are not pasted into the assistant's instructions. It has to ask for a topic,
 * which leaves a record of where every answer came from, and an unknown topic gives it
 * a clear signal to hand off to staff.
 */
export async function getClinicInfo(rawArgs: unknown, _ctx: ToolContext): Promise<ToolResult> {
  const args = new ArgReader(rawArgs);
  const topic = args.string("topic", 40);
  if (args.problems.length > 0) return invalidArguments(args.problems);

  const info = findInfoTopic(topic);
  if (!info) {
    return fail(
      "unknown_topic",
      `There is no topic "${topic}". Pick one from "topics". If none covers the patient's question, the clinic information does not have the answer: call handoff_to_staff with reason "other".`,
      { topics: TOPIC_IDS },
    );
  }
  return { ok: true, topic, info_en: info.en, info_ar: info.ar };
}
