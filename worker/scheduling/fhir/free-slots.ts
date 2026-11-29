// Turns a FHIR Slot search result into the receptionist's FreeSlot objects.
//
// Where it fits: FhirSchedulingSystem.findFreeSlots sends a search like
//   GET Slot?schedule=Schedule/sched-dr-derm-1,Schedule/sched-dr-derm-2&status=free
//          &start=ge2026-12-10T00:00:00%2B03:00&start=lt2026-12-11T00:00:00%2B03:00&_sort=start
// and hands each page of results (a "searchset" Bundle) to this function, together with a map from
// Schedule id to doctor id that it built from the clinic's directory. A Slot only knows its
// Schedule; the map is how a slot finds its doctor.

import type { Bundle, Slot } from "../../../fhir/types.ts";
import { riyadhDateAndTime } from "../../domain/dates.ts";
import type { FreeSlot } from "../scheduling-system.ts";
import { idFromReference } from "./mapping.ts";

/**
 * @param bundle            one page of a Slot search (Bundle.type "searchset")
 * @param doctorBySchedule  Schedule id → doctor id, e.g. "sched-dr-derm-1" → "dr-derm-1"
 * @returns the free slots on this page, earliest first
 */
export function parseFreeSlots(bundle: Bundle, doctorBySchedule: Map<string, string>): FreeSlot[] {
  // A search that found nothing may leave out `entry` altogether.
  const slots = (bundle.entry ?? [])
    .map((entry) => entry.resource)
    // A searchset can also carry an OperationOutcome (warnings) or resources added by _include.
    .filter((resource): resource is Slot => resource?.resourceType === "Slot")
    // We asked for status=free, but a server may ignore a parameter it doesn't support:
    // offering a busy slot would only end in "slot taken" after the patient said yes.
    .filter((slot) => slot.status === "free");

  const freeSlots: FreeSlot[] = [];
  for (const slot of slots) {
    // idFromReference also copes with absolute references ("http://host/fhir/Schedule/x").
    const doctorId = doctorBySchedule.get(idFromReference(slot.schedule.reference, "Schedule") ?? "");
    // A slot in a calendar outside our directory belongs to nobody we can book.
    if (!doctorId || !slot.id) continue;
    freeSlots.push({
      slotId: slot.id,
      doctorId,
      start: slot.start,
      end: slot.end,
      // Parsed, not sliced: the same moment may arrive as "…T13:40:00Z" or "…T16:40:00+03:00".
      ...riyadhDateAndTime(slot.start),
    });
  }

  // Compare moments, not text: "…T14:00:00Z" sorts before "…T16:40:00+03:00" as a string,
  // but it is 20 minutes later.
  return freeSlots.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
