import { DEPARTMENT_CODES } from "../../shared/types.ts";
import { findDateRangeProblem, lastBookableDay, nextOpenDay } from "../domain/clinic-hours.ts";
import { addDays, riyadhClock, riyadhInstant, riyadhToday } from "../domain/dates.ts";
import { PARTS_OF_DAY, partOfDayIsOver } from "../domain/parts-of-day.ts";
import type { Doctor } from "../scheduling/scheduling-system.ts";
import { ArgReader, invalidArguments } from "./args.ts";
import { dateRangeFailure } from "./shared-failures.ts";
import { fail } from "./tool-types.ts";
import type { ToolContext, ToolResult } from "./tool-types.ts";
import { alternatives, groupByDoctor, searchFreeSlots, SLOTS_OFFERED } from "./views.ts";
import type { SlotSearch } from "./views.ts";

/**
 * find_free_slots(department | doctor_id, from_date, to_date?, part_of_day?)
 *
 * Up to 6 free slots, nearest first, grouped by doctor, live from the hospital system.
 * The calendar rules are checked here, in code: no Fridays, no past dates or times, nothing past
 * the 14-day calendar. When nothing fits, the result carries the next open options so the model
 * can offer something instead of a bare "no".
 */
export async function findFreeSlots(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const args = new ArgReader(rawArgs);
  const department = args.optionalOneOf("department", DEPARTMENT_CODES);
  const doctorId = args.optionalString("doctor_id", 64);
  const fromDate = args.date("from_date");
  const toDate = args.has("to_date") ? args.date("to_date") : fromDate;
  const partOfDay = args.optionalOneOf("part_of_day", PARTS_OF_DAY);
  if (args.problems.length > 0) return invalidArguments(args.problems);

  if (!department && !doctorId) {
    return fail(
      "missing_department_or_doctor",
      'Pass department or doctor_id. If you don\'t know which department the patient needs, ask what the visit is for; get_clinic_info with topic "departments" says which department usually sees what.',
    );
  }

  const doctors = await ctx.scheduling.findDoctors({});
  const doctor = doctorId ? doctors.find((candidate) => candidate.id === doctorId) : undefined;
  if (doctorId && !doctor) {
    return fail("unknown_doctor", `There is no doctor "${doctorId}". Call find_doctors to get the doctor_id.`);
  }
  const search: SlotSearch = { department: doctor?.department ?? department ?? undefined, doctorId: doctor?.id, partOfDay };
  const today = riyadhToday(ctx.now);

  const problem = findDateRangeProblem(fromDate, toDate, today);
  if (problem === "friday_only") {
    return dateRangeFailure(problem, today, { next_open_options: await nextOptions(ctx, search, nextOpenDay(fromDate), doctors) });
  }
  if (problem === "from_in_past") {
    return dateRangeFailure(problem, today, { next_open_options: await nextOptions(ctx, search, today, doctors) });
  }
  if (problem) return dateRangeFailure(problem, today);

  // "This morning" when the morning is already over: say so, and offer the next mornings.
  if (partOfDay && fromDate === today && toDate === today && partOfDayIsOver(partOfDay, riyadhClock(ctx.now))) {
    return fail("time_passed", `That part of today is already over (it is ${riyadhClock(ctx.now)} in Riyadh). Tell the patient, and offer the next open options.`, {
      next_open_options: await nextOptions(ctx, search, addDays(today, 1), doctors),
    });
  }

  // Never offer a slot that has already started: the window opens now at the earliest.
  const windowStart = Math.max(Date.parse(riyadhInstant(fromDate, "00:00")), ctx.now.getTime());
  const lastDay = toDate < lastBookableDay(today) ? toDate : lastBookableDay(today);
  const slots = await searchFreeSlots(
    ctx.scheduling,
    search,
    new Date(windowStart).toISOString(),
    riyadhInstant(addDays(lastDay, 1), "00:00"),
    SLOTS_OFFERED,
  );

  const result = { ok: true as const, from_date: fromDate, to_date: lastDay, part_of_day: partOfDay, slots_by_doctor: groupByDoctor(slots, doctors) };
  if (slots.length > 0) return result;

  return {
    ...result,
    next_open_options: await nextOptions(ctx, search, addDays(lastDay, 1), doctors),
    note: "Nothing is free in that window. Tell the patient, and offer the next open options (or ask whether another day, time or doctor suits them).",
  };
}

async function nextOptions(ctx: ToolContext, search: SlotSearch, fromDate: string, doctors: Doctor[]) {
  return groupByDoctor(await alternatives(ctx.scheduling, search, fromDate, ctx.now), doctors);
}
