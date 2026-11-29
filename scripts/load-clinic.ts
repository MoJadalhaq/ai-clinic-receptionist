// Loads a demo clinic into a FHIR server. Shared by `npm run hapi:seed` and the HAPI tests.

import type { ClinicSeed } from "../seed/generate.ts";
import { clinicResources, toTransactionBundles } from "../seed/to-fhir.ts";
import { describeFailure, postFhir } from "./fhir-http.ts";

/**
 * Permanently deletes everything on the server with HAPI's $expunge operation.
 * Works only because docker-compose.yml sets hapi.fhir.expunge_enabled. HAPI-specific: other
 * servers have their own way to reset (the Demo HIS gets an admin route in Phase 4).
 */
export async function expungeEverything(baseUrl: string): Promise<void> {
  const result = await postFhir(`${baseUrl}/$expunge`, {
    resourceType: "Parameters",
    parameter: [{ name: "expungeEverything", valueBoolean: true }],
  });
  if (result.status !== 200) throw new Error(`$expunge failed (HTTP ${result.status}): ${describeFailure(result.body)}`);
}

/** Sends the clinic as transaction Bundles, in order. Calls `onProgress` after each one. */
export async function loadClinic(
  baseUrl: string,
  seed: ClinicSeed,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const bundles = toTransactionBundles(clinicResources(seed));
  for (const [index, bundle] of bundles.entries()) {
    // A transaction Bundle goes to the server's base URL. All its entries are written, or none are.
    const result = await postFhir(baseUrl, bundle);
    if (result.status !== 200) {
      throw new Error(`Transaction ${index + 1} of ${bundles.length} failed (HTTP ${result.status}): ${describeFailure(result.body)}`);
    }
    onProgress?.(index + 1, bundles.length);
  }
}
