import type { FhirClientConfig } from "./fhir/client.ts";
import { createFhirSchedulingSystem } from "./fhir-scheduling-system.ts";
import type { SchedulingSystem } from "./scheduling-system.ts";

/**
 * The FHIR base URL used for the Demo HIS through the service binding. The host is never looked up
 * (the binding delivers the request to the HIS Worker), but a request needs a full URL with a host,
 * and the HIS writes this same base into its links (fullUrl, next page).
 */
export const DEMO_HIS_BASE_URL = "https://demo-his.internal/fhir";

/**
 * Where the hospital system is, from configuration (docs/PLAN.md, decision 3):
 *   - FHIR_BASE_URL set: any FHIR R4 server on the network, e.g. HAPI in Docker (set in .dev.vars),
 *     with FHIR_AUTH_TOKEN if that server wants a bearer token.
 *   - otherwise: the Demo HIS Worker through the HIS service binding, as on the live site.
 * Pointing the receptionist at another hospital's FHIR server is the first of these: one setting.
 */
export function fhirConfigFromEnv(env: Env): FhirClientConfig | null {
  if (env.FHIR_BASE_URL) {
    return {
      baseUrl: env.FHIR_BASE_URL,
      fetch: (url, init) => fetch(url, init),
      auth: env.FHIR_AUTH_TOKEN ? { type: "bearer", token: env.FHIR_AUTH_TOKEN } : { type: "none" },
    };
  }
  return env.HIS ? demoHisConfig(env) : null;
}

/** The Demo HIS through its service binding. */
export function demoHisConfig(env: Env): FhirClientConfig {
  // An arrow function, so the binding's fetch keeps its own `this`.
  return { baseUrl: DEMO_HIS_BASE_URL, fetch: (url, init) => env.HIS.fetch(url, init), auth: { type: "none" } };
}

export function schedulingFromEnv(env: Env): SchedulingSystem | null {
  const config = fhirConfigFromEnv(env);
  return config ? createFhirSchedulingSystem(config) : null;
}
