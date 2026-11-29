// Loads the demo clinic into a FHIR server (HAPI from docker-compose.yml by default).
//
//   npm run hapi:seed     load (or refresh) the clinic for the 14 days from today
//   npm run hapi:reset    wipe everything on the server first, then load
//
// The clinic is built by seed/generate.ts and turned into FHIR by seed/to-fhir.ts, the same code
// that will feed the Demo HIS, so every backend starts from the same data.

import { buildClinicSeed } from "../seed/generate.ts";
import { riyadhToday } from "../worker/domain/dates.ts";
import { fhirBaseUrl } from "./fhir-http.ts";
import { expungeEverything, loadClinic } from "./load-clinic.ts";

const baseUrl = fhirBaseUrl();
const started = Date.now();

try {
  if (process.argv.includes("--reset")) {
    await expungeEverything(baseUrl);
    console.log("Wiped the server with $expunge.");
  }

  const today = riyadhToday(new Date());
  const seed = buildClinicSeed(today);
  console.log(`Loading the clinic for ${today}: ${seed.slots.length} slots, ${seed.appointments.length} appointments.`);
  await loadClinic(baseUrl, seed, (done, total) => process.stdout.write(`  ${done}/${total} transactions\r`));
  console.log(`\nDone in ${((Date.now() - started) / 1000).toFixed(1)} s. Try: ${baseUrl}/Practitioner?gender=female`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
