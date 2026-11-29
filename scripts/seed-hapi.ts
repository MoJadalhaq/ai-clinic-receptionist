// Loads the demo clinic into a FHIR server (HAPI from docker-compose.yml by default).
//
//   npm run hapi:seed     load (or refresh) the clinic for the 14 days from today
//   npm run hapi:reset    wipe everything on the server first, then load
//
// The clinic is built by seed/generate.ts and turned into FHIR by seed/to-fhir.ts, the same code
// that will feed the Demo HIS, so every backend starts from the same data.

import { buildClinicSeed } from "../seed/generate.ts";
import { clinicResources, toTransactionBundles } from "../seed/to-fhir.ts";
import { riyadhToday } from "../worker/domain/dates.ts";
import { describeFailure, fhirBaseUrl, postFhir } from "./fhir-http.ts";

const baseUrl = fhirBaseUrl();
const started = Date.now();

if (process.argv.includes("--reset")) {
  // $expunge is a HAPI operation that permanently deletes data. expungeEverything wipes the server.
  // It only works because docker-compose.yml sets hapi.fhir.expunge_enabled.
  const result = await postFhir(`${baseUrl}/$expunge`, {
    resourceType: "Parameters",
    parameter: [{ name: "expungeEverything", valueBoolean: true }],
  });
  if (result.status !== 200) fail(`$expunge failed (HTTP ${result.status}): ${describeFailure(result.body)}`);
  console.log("Wiped the server with $expunge.");
}

const today = riyadhToday(new Date());
const seed = buildClinicSeed(today);
const bundles = toTransactionBundles(clinicResources(seed));
console.log(`Loading the clinic for ${today}: ${seed.slots.length} slots, ${seed.appointments.length} appointments, in ${bundles.length} transactions.`);

for (const [index, bundle] of bundles.entries()) {
  // A transaction Bundle goes to the server's base URL. All its entries are written, or none are.
  const result = await postFhir(baseUrl, bundle);
  if (result.status !== 200) {
    fail(`Transaction ${index + 1} of ${bundles.length} failed (HTTP ${result.status}): ${describeFailure(result.body)}`);
  }
  process.stdout.write(`  ${index + 1}/${bundles.length}\r`);
}

console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s. Try: ${baseUrl}/Practitioner?gender=female`);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
