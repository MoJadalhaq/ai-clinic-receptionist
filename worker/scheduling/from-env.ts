import { createFhirSchedulingSystem } from "./fhir-scheduling-system.ts";
import type { SchedulingSystem } from "./scheduling-system.ts";

/**
 * The hospital system this Worker talks to, from configuration (docs/PLAN.md, decision 3).
 *
 * FHIR_BASE_URL points at any FHIR R4 server reachable over the network: HAPI in Docker locally
 * (set in .dev.vars). Pointing the receptionist at another hospital's FHIR server is this one
 * setting, plus FHIR_AUTH_TOKEN if that server wants a bearer token. Phase 4 adds the Demo HIS,
 * reached through a service binding instead of a URL. Null when nothing is configured.
 */
export function schedulingFromEnv(env: Env): SchedulingSystem | null {
  if (!env.FHIR_BASE_URL) return null;
  return createFhirSchedulingSystem({
    baseUrl: env.FHIR_BASE_URL,
    fetch: (url, init) => fetch(url, init),
    auth: env.FHIR_AUTH_TOKEN ? { type: "bearer", token: env.FHIR_AUTH_TOKEN } : { type: "none" },
  });
}
