// Waits until the FHIR server answers GET [base]/metadata with 200.
//
//   npm run hapi:wait                    default: up to 180 seconds
//   npm run hapi:wait -- --timeout=300
//
// HAPI is a Java server: after `docker compose up` it takes a minute or so before it answers.
// /metadata returns the CapabilityStatement, the server's description of itself. When it comes
// back, the FHIR layer is ready, not just the container. The same script runs locally and in CI.

import { FHIR_JSON, fhirBaseUrl } from "./fhir-http.ts";

const POLL_EVERY_MS = 2000;
const timeoutArg = process.argv.find((arg) => arg.startsWith("--timeout="));
const timeoutMs = Number(timeoutArg?.split("=")[1] ?? 180) * 1000;

const baseUrl = fhirBaseUrl();
const started = Date.now();
console.log(`Waiting for ${baseUrl}/metadata (up to ${timeoutMs / 1000} s)...`);

while (Date.now() - started < timeoutMs) {
  try {
    const response = await fetch(`${baseUrl}/metadata`, {
      headers: { Accept: FHIR_JSON },
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      const capability = (await response.json()) as { fhirVersion?: string; software?: { name?: string; version?: string } };
      const seconds = Math.round((Date.now() - started) / 1000);
      console.log(
        `Ready after ${seconds} s: ${capability.software?.name ?? "FHIR server"} ${capability.software?.version ?? ""}, FHIR ${capability.fhirVersion ?? "?"}`,
      );
      process.exit(0);
    }
  } catch {
    // Not listening yet, or still starting up. Try again.
  }
  await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
}

console.error(`No answer from ${baseUrl}/metadata after ${timeoutMs / 1000} s. Is Docker Desktop running? Try: docker compose logs hapi`);
process.exit(1);
