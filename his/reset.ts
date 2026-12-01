// Puts the demo clinic back to its starting state, dated from today (the nightly reset and the
// dashboard's Reset button). Not FHIR: an admin route only the receptionist can reach, through the
// service binding.
//
// The Workers Free plan gives each request 10 ms of CPU, and rebuilding ~3,000 resources takes more
// (in production, 20 ms for a third of it on a cold isolate). So the reset runs in parts, each its
// own request with its own 10 ms, in order and with the same `today`:
//
//   part 0              wipes the old clinic and generates the seed, and writes nothing else. It is
//                       usually the night's first request, on a cold isolate, so it does the least.
//   parts 1 to parts-1  each write one share of the clinic.
//
// Every part needs the whole seed to know its share. The parts are sent one after another, so they
// usually reach the same, now warm isolate, which keeps the seed from part 0 instead of generating
// it again. With parts = 1, part 0 does everything (the tests use that).

import { buildClinicSeed } from "../seed/generate.ts";
import type { ClinicSeed } from "../seed/generate.ts";
import { clinicResourceCount, clinicResourceSlice, clinicSlotRange } from "../seed/to-fhir.ts";
import { FhirError } from "./outcome.ts";
import { insertManyStatements } from "./store.ts";

/** D1 counts a batch as one query (50 per request on the Free plan); statements are grouped to stay well under. */
const STATEMENTS_PER_BATCH = 50;
/**
 * How much a resource costs to write, relative to the others: a Slot is a few plain columns, while a
 * Patient or Appointment is built as FHIR, turned into JSON, and indexed. Measured: 2,210 Slots and
 * 747 other resources took the same time (about 3 ms each, warm), so one counts 1 and the other 3.
 */
const SLOT_WEIGHT = 1;
const OTHER_WEIGHT = 3;

export interface ResetResult {
  today: string;
  part: number;
  parts: number;
  /** Resources written by this part. */
  written: number;
}

export async function resetClinic(db: D1Database, today: string, part: number, parts: number, now: Date): Promise<ResetResult> {
  if (!Number.isInteger(parts) || parts < 1 || parts > 10 || !Number.isInteger(part) || part < 0 || part >= parts) {
    throw new FhirError(400, "invalid", "part must be 0 to parts - 1, and parts 1 to 10.");
  }
  const seed = seedFor(today);
  const [from, to] = parts === 1 ? [0, clinicResourceCount(seed)] : part === 0 ? [0, 0] : shareOf(seed, part, parts - 1);
  const mine = clinicResourceSlice(seed, from, to);

  const statements = [
    ...(part === 0
      ? [db.prepare("DELETE FROM resources"), db.prepare("DELETE FROM slots"), db.prepare("DELETE FROM history")]
      : []),
    ...insertManyStatements(db, mine, now.toISOString()),
  ];
  for (let start = 0; start < statements.length; start += STATEMENTS_PER_BATCH) {
    await db.batch(statements.slice(start, start + STATEMENTS_PER_BATCH));
  }
  return { today, part, parts, written: mine.length };
}

/**
 * The resources share number `share` (1 to `shares`) writes, as [from, to) in `clinicResources`'
 * order: consecutive runs of about equal weight, so no share is much heavier than another.
 */
export function shareOf(seed: ClinicSeed, share: number, shares: number): [from: number, to: number] {
  const total = clinicResourceCount(seed);
  const [slotsFrom, slotsTo] = clinicSlotRange(seed);
  const slots = slotsTo - slotsFrom;
  const weightBefore = (index: number) => {
    // Weight of the resources before `index`: slots before it count 1, everything else 3.
    const slotsBefore = Math.min(Math.max(index - slotsFrom, 0), slots);
    return slotsBefore * SLOT_WEIGHT + (index - slotsBefore) * OTHER_WEIGHT;
  };
  const boundary = (cut: number) => {
    // The first index whose weight-before reaches `cut` of the total weight. A binary search: it runs
    // on cold isolates too.
    const target = (weightBefore(total) * cut) / shares;
    let low = 0;
    let high = total;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (weightBefore(middle) < target) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  return [boundary(share - 1), share === shares ? total : boundary(share)];
}

/** The last seed generated in this isolate. Generating it is deterministic, so reuse is safe. */
let lastSeed: ClinicSeed | undefined;

function seedFor(today: string): ClinicSeed {
  if (lastSeed?.today !== today) lastSeed = buildClinicSeed(today);
  return lastSeed;
}
