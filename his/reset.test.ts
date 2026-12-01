// The reset in parts, and the shortcuts that made it fit the Free plan's CPU budget: they must not
// change what ends up in the database.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { buildClinicSeed } from "../seed/generate.ts";
import { clinicResourceCount, clinicSlotRange } from "../seed/to-fhir.ts";
import { RESET_PARTS } from "../worker/data/reset-demo.ts";
import { resetClinic, shareOf } from "./reset.ts";
import { toUtc } from "./search-columns.ts";

const TODAY = "2026-12-01";
const NOW = new Date("2026-12-01T00:00:05Z");

async function tables() {
  const resources = await env.HIS_DB.prepare("SELECT type, id, version_id, last_updated, body, active, status, start_utc, phone, identifier, patient_id, practitioner_id FROM resources ORDER BY type, id").all();
  const slots = await env.HIS_DB.prepare("SELECT * FROM slots ORDER BY id").all();
  return { resources: resources.results, slots: slots.results };
}

describe("resetClinic in parts", () => {
  it("writes exactly what a single-request reset writes", async () => {
    await resetClinic(env.HIS_DB, TODAY, 0, 1, NOW);
    const whole = await tables();

    let written = 0;
    for (let part = 0; part < RESET_PARTS; part++) written += (await resetClinic(env.HIS_DB, TODAY, part, RESET_PARTS, NOW)).written;

    expect(written).toBe(clinicResourceCount(buildClinicSeed(TODAY)));
    const inParts = await tables();
    expect(inParts.slots).toEqual(whole.slots);
    expect(inParts.resources).toEqual(whole.resources);
  });

  it("gives part 0 only the wipe, so the night's first (cold) request does the least", async () => {
    expect((await resetClinic(env.HIS_DB, TODAY, 0, RESET_PARTS, NOW)).written).toBe(0);
    expect((await env.HIS_DB.prepare("SELECT count(*) AS n FROM slots").first<{ n: number }>())?.n).toBe(0);
  });
});

describe("shareOf", () => {
  const seed = buildClinicSeed(TODAY);
  const total = clinicResourceCount(seed);
  const shares = RESET_PARTS - 1;
  const ranges = Array.from({ length: shares }, (_, index) => shareOf(seed, index + 1, shares));

  it("covers every resource once, in order", () => {
    expect(ranges[0]![0]).toBe(0);
    expect(ranges.at(-1)![1]).toBe(total);
    for (let index = 1; index < ranges.length; index++) expect(ranges[index]![0]).toBe(ranges[index - 1]![1]);
  });

  it("cuts shares of about equal weight: slots count 1, other resources 3", () => {
    const [slotsFrom, slotsTo] = clinicSlotRange(seed);
    const weight = ([from, to]: [number, number]) => {
      let sum = 0;
      for (let index = from; index < to; index++) sum += index >= slotsFrom && index < slotsTo ? 1 : 3;
      return sum;
    };
    const weights = ranges.map(weight);
    const average = weights.reduce((a, b) => a + b, 0) / weights.length;
    for (const share of weights) expect(Math.abs(share - average)).toBeLessThanOrEqual(3);
  });
});

describe("toUtc", () => {
  it("shifts Riyadh instants without Date, and gives Date's exact text", () => {
    const start = Date.UTC(2026, 0, 1);
    for (let step = 0; step < 2000; step++) {
      // Every 4 h 23 min over about a year: all hours, including the ones that cross midnight in UTC.
      const riyadh = new Date(start + step * 263 * 60_000 + 3 * 3_600_000).toISOString().slice(0, 19);
      const instant = `${riyadh}+03:00`;
      expect(toUtc(instant)).toBe(new Date(instant).toISOString());
    }
  });

  it("leaves other forms, and impossible dates, to Date, exactly as before", () => {
    expect(toUtc("2026-12-10T13:40:00Z")).toBe("2026-12-10T13:40:00.000Z");
    expect(toUtc("2026-12-10T16:40:00.250+03:00")).toBe("2026-12-10T13:40:00.250Z");
    // V8 rolls 30 February over into March; the fast path must not answer differently.
    expect(toUtc("2026-02-30T10:00:00+03:00")).toBe(new Date("2026-02-30T10:00:00+03:00").toISOString());
    expect(() => toUtc("not an instant")).toThrow(RangeError);
  });
});
