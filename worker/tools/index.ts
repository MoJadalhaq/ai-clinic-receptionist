import { bookAppointment } from "./book-appointment.ts";
import { cancelAppointment } from "./cancel-appointment.ts";
import { findAppointment } from "./find-appointment.ts";
import { findDoctors } from "./find-doctors.ts";
import { findFreeSlots } from "./find-free-slots.ts";
import { getClinicInfo } from "./get-clinic-info.ts";
import { handoffToStaff } from "./handoff-to-staff.ts";
import { rescheduleAppointment } from "./reschedule-appointment.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolHandler, ToolResult } from "./tool-types.ts";

export type { ToolContext, ToolResult } from "./tool-types.ts";

/** The tools the assistant can call, by the name the model uses. */
export const TOOLS = {
  get_clinic_info: getClinicInfo,
  find_doctors: findDoctors,
  find_free_slots: findFreeSlots,
  book_appointment: bookAppointment,
  find_appointment: findAppointment,
  cancel_appointment: cancelAppointment,
  reschedule_appointment: rescheduleAppointment,
  handoff_to_staff: handoffToStaff,
} satisfies Record<string, ToolHandler>;

export type ToolName = keyof typeof TOOLS;

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(TOOLS, name);
}

/**
 * Runs one tool call from the model and always returns a result the model can read.
 * A bug, or the hospital system being unreachable, becomes an "internal_error" result, so the
 * assistant can apologise and hand off instead of the whole chat request failing.
 */
export async function runTool(name: string, rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  if (!isToolName(name)) {
    return fail("unknown_tool", `There is no tool "${name}". Available tools: ${Object.keys(TOOLS).join(", ")}.`);
  }
  try {
    return await TOOLS[name](rawArgs, ctx);
  } catch (error) {
    console.error(`Tool ${name} failed:`, error);
    return fail(
      "internal_error",
      "The tool failed because of a technical problem (the hospital system may be unreachable). Apologise briefly and offer to hand the patient to staff.",
    );
  }
}
