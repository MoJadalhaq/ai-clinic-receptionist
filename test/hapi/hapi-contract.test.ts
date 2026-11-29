// The scheduling contract against HAPI FHIR, through FhirSchedulingSystem: the same suite the
// in-memory system passes (worker/scheduling/scheduling.contract.ts).
//
// The suite wipes HAPI and loads its own clinic (dated 2031). Afterwards the server gets today's
// demo clinic back, so running the tests leaves HAPI as `npm run hapi:reset` would.

import { afterAll, describe } from "vitest";
import { buildClinicSeed } from "../../seed/generate.ts";
import { expungeEverything, loadClinic } from "../../scripts/load-clinic.ts";
import { riyadhToday } from "../../worker/domain/dates.ts";
import { createFhirSchedulingSystem } from "../../worker/scheduling/fhir-scheduling-system.ts";
import { describeSchedulingContract } from "../../worker/scheduling/scheduling.contract.ts";
import { BASE_URL, shouldRunHapiTests } from "./hapi.ts";

const runTests = await shouldRunHapiTests();

describe.skipIf(!runTests)("HAPI FHIR", () => {
  describeSchedulingContract({
    name: "FhirSchedulingSystem on HAPI FHIR",
    load: async (seed) => {
      await expungeEverything(BASE_URL);
      await loadClinic(BASE_URL, seed);
      return createFhirSchedulingSystem({ baseUrl: BASE_URL, fetch: (url, init) => fetch(url, init), auth: { type: "none" } });
    },
  });

  afterAll(async () => {
    await expungeEverything(BASE_URL);
    await loadClinic(BASE_URL, buildClinicSeed(riyadhToday(new Date())));
  }, 120_000);
});
