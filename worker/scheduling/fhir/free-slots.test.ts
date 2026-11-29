// What parseFreeSlots must do. These fail until free-slots.ts is written.
// Run just these:  npx vitest run worker/scheduling/fhir/free-slots.test.ts
//
// The Bundles are written out by hand so you can see exactly what a FHIR server sends back
// for a Slot search (GET Slot?schedule=...&status=free&start=ge...&start=lt...).

import { describe, expect, it } from "vitest";
import type { Bundle } from "../../../fhir/types.ts";
import { parseFreeSlots } from "./free-slots.ts";

/** Schedule id → doctor id, as FhirSchedulingSystem builds it from the clinic's directory. */
const doctorBySchedule = new Map([
  ["sched-dr-derm-1", "dr-derm-1"],
  ["sched-dr-derm-2", "dr-derm-2"],
]);

/** A searchset Bundle around some entries, the way a server sends a page of results. */
function searchset(entry: unknown[]): Bundle {
  return {
    resourceType: "Bundle",
    type: "searchset",
    total: entry.length,
    link: [{ relation: "self", url: "http://localhost:8080/fhir/Slot?status=free" }],
    entry,
  } as Bundle;
}

/** One search result entry holding a Slot. */
function slotEntry(id: string, schedule: string, start: string, end: string, status = "free") {
  return {
    fullUrl: `http://localhost:8080/fhir/Slot/${id}`,
    resource: {
      resourceType: "Slot",
      id,
      meta: { versionId: "1", lastUpdated: "2026-11-29T05:51:00.508+00:00" },
      schedule: { reference: schedule },
      status,
      start,
      end,
    },
    search: { mode: "match" },
  };
}

describe("parseFreeSlots", () => {
  it("turns each free Slot into a FreeSlot with its doctor and its Riyadh date and time", () => {
    const bundle = searchset([
      slotEntry("slot-a", "Schedule/sched-dr-derm-1", "2026-12-10T09:00:00+03:00", "2026-12-10T09:20:00+03:00"),
      slotEntry("slot-b", "Schedule/sched-dr-derm-2", "2026-12-10T16:40:00+03:00", "2026-12-10T17:00:00+03:00"),
    ]);

    expect(parseFreeSlots(bundle, doctorBySchedule)).toEqual([
      {
        slotId: "slot-a",
        doctorId: "dr-derm-1",
        start: "2026-12-10T09:00:00+03:00",
        end: "2026-12-10T09:20:00+03:00",
        date: "2026-12-10",
        time: "09:00",
      },
      {
        slotId: "slot-b",
        doctorId: "dr-derm-2",
        start: "2026-12-10T16:40:00+03:00",
        end: "2026-12-10T17:00:00+03:00",
        date: "2026-12-10",
        time: "16:40",
      },
    ]);
  });

  it("returns an empty list for a search that found nothing (the Bundle has no entry array)", () => {
    const empty = { resourceType: "Bundle", type: "searchset", total: 0 } as Bundle;
    expect(parseFreeSlots(empty, doctorBySchedule)).toEqual([]);
  });

  it("ignores entries that aren't Slots: a warning OperationOutcome, an _include'd Schedule", () => {
    const bundle = searchset([
      {
        resource: { resourceType: "OperationOutcome", issue: [{ severity: "warning", code: "processing", diagnostics: "Unknown parameter" }] },
        search: { mode: "outcome" },
      },
      slotEntry("slot-a", "Schedule/sched-dr-derm-1", "2026-12-10T09:00:00+03:00", "2026-12-10T09:20:00+03:00"),
      {
        resource: { resourceType: "Schedule", id: "sched-dr-derm-1", active: true, actor: [{ reference: "PractitionerRole/role-dr-derm-1" }] },
        search: { mode: "include" },
      },
    ]);

    expect(parseFreeSlots(bundle, doctorBySchedule).map((slot) => slot.slotId)).toEqual(["slot-a"]);
  });

  it("skips slots that aren't free, even though the search asked for status=free", () => {
    const bundle = searchset([
      slotEntry("slot-busy", "Schedule/sched-dr-derm-1", "2026-12-10T09:00:00+03:00", "2026-12-10T09:20:00+03:00", "busy"),
      slotEntry("slot-tentative", "Schedule/sched-dr-derm-1", "2026-12-10T09:20:00+03:00", "2026-12-10T09:40:00+03:00", "busy-tentative"),
      slotEntry("slot-free", "Schedule/sched-dr-derm-1", "2026-12-10T09:40:00+03:00", "2026-12-10T10:00:00+03:00"),
    ]);

    expect(parseFreeSlots(bundle, doctorBySchedule).map((slot) => slot.slotId)).toEqual(["slot-free"]);
  });

  it("skips slots whose Schedule isn't in the map (a doctor we can't book)", () => {
    const bundle = searchset([
      slotEntry("slot-unknown", "Schedule/sched-somebody-else", "2026-12-10T09:00:00+03:00", "2026-12-10T09:20:00+03:00"),
      slotEntry("slot-known", "Schedule/sched-dr-derm-2", "2026-12-10T16:00:00+03:00", "2026-12-10T16:20:00+03:00"),
    ]);

    expect(parseFreeSlots(bundle, doctorBySchedule).map((slot) => slot.slotId)).toEqual(["slot-known"]);
  });

  it("finds the Schedule id in an absolute reference too, which servers are allowed to send", () => {
    const bundle = searchset([
      slotEntry("slot-a", "http://localhost:8080/fhir/Schedule/sched-dr-derm-1", "2026-12-10T09:00:00+03:00", "2026-12-10T09:20:00+03:00"),
    ]);

    expect(parseFreeSlots(bundle, doctorBySchedule)).toMatchObject([{ slotId: "slot-a", doctorId: "dr-derm-1" }]);
  });

  it("reads a start written in UTC as Riyadh time, including one that falls on the next Riyadh day", () => {
    const bundle = searchset([
      slotEntry("slot-afternoon", "Schedule/sched-dr-derm-2", "2026-12-10T13:40:00Z", "2026-12-10T14:00:00Z"),
      slotEntry("slot-late", "Schedule/sched-dr-derm-2", "2026-12-10T22:15:00Z", "2026-12-10T22:35:00Z"),
    ]);

    expect(parseFreeSlots(bundle, doctorBySchedule).map(({ slotId, date, time }) => ({ slotId, date, time }))).toEqual([
      { slotId: "slot-afternoon", date: "2026-12-10", time: "16:40" },
      { slotId: "slot-late", date: "2026-12-11", time: "01:15" },
    ]);
  });

  it("sorts by moment, not by text: 14:00 UTC is 17:00 in Riyadh, after 16:40+03:00", () => {
    const bundle = searchset([
      slotEntry("slot-17-00", "Schedule/sched-dr-derm-2", "2026-12-10T14:00:00Z", "2026-12-10T14:20:00Z"),
      slotEntry("slot-16-40", "Schedule/sched-dr-derm-2", "2026-12-10T16:40:00+03:00", "2026-12-10T17:00:00+03:00"),
    ]);

    expect(parseFreeSlots(bundle, doctorBySchedule).map((slot) => slot.slotId)).toEqual(["slot-16-40", "slot-17-00"]);
  });
});
