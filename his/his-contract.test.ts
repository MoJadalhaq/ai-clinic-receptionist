// The scheduling contract against the Demo HIS, through FhirSchedulingSystem: the same suite the
// in-memory system and HAPI FHIR pass (worker/scheduling/scheduling.contract.ts).
//
// It runs in the Workers runtime with a real D1 database. The adapter's `fetch` calls the HIS app
// directly, so the FHIR requests and responses are exactly the ones a service binding would carry.

import { env } from "cloudflare:workers";
import { createFhirSchedulingSystem } from "../worker/scheduling/fhir-scheduling-system.ts";
import { describeSchedulingContract } from "../worker/scheduling/scheduling.contract.ts";
import { hisApp } from "./index.ts";
import { resetClinic } from "./reset.ts";

const BASE_URL = "https://demo-his.internal/fhir";

describeSchedulingContract({
  name: "FhirSchedulingSystem on the Demo HIS",
  load: async (seed) => {
    await resetClinic(env.HIS_DB, seed.today, 0, 1, new Date());
    return createFhirSchedulingSystem({
      baseUrl: BASE_URL,
      fetch: async (url, init) => hisApp.fetch(new Request(url, init), { HIS_DB: env.HIS_DB }),
      auth: { type: "none" },
    });
  },
});
