// Puts the demo clinic back to its starting state, dated from today (the nightly reset and the
// dashboard's Reset button). Not FHIR: an admin route only the receptionist can reach, through the
// service binding.
//
// The Workers Free plan gives each request 10 ms of CPU, and rebuilding ~3,000 resources is close to
// that. So the reset can run in parts: each part is its own request (with its own 10 ms), rebuilds
// the seed (cheap: about 2 to 3 ms) and writes one share of it. Part 0 also wipes the old data, so
// the parts must run in order, and with the same `today`.

import { buildClinicSeed } from "../seed/generate.ts";
import { clinicResources } from "../seed/to-fhir.ts";
import { FhirError } from "./outcome.ts";
import { insertManyStatements } from "./store.ts";

/** D1 counts a batch as one query (50 per request on the Free plan); statements are grouped to stay well under. */
const STATEMENTS_PER_BATCH = 50;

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
  const resources = clinicResources(buildClinicSeed(today));
  const share = Math.ceil(resources.length / parts);
  const mine = resources.slice(part * share, (part + 1) * share);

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
