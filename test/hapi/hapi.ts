// Helpers for the tests that talk to HAPI FHIR in Docker. Plain fetch, no FHIR library:
// the point of these tests is to see exactly what goes over the wire.

import { FHIR_JSON, fhirBaseUrl } from "../../scripts/fhir-http.ts";

export const BASE_URL = fhirBaseUrl();

/** Makes every id and identifier in one test run unique, so runs never collide with each other or the seed. */
export const RUN_ID = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export interface FhirResponse {
  status: number;
  /** The ETag header: the resource's version, e.g. W/"2". */
  etag: string | null;
  body: any;
}

/** One FHIR REST call. `path` is relative to the base URL ("Slot/x", "Slot?status=free", "" for a transaction). */
export async function fhir(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  options: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<FhirResponse> {
  const response = await fetch(path ? `${BASE_URL}/${path}` : BASE_URL, {
    method,
    headers: {
      Accept: FHIR_JSON,
      ...(options.body !== undefined && { "Content-Type": FHIR_JSON }),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  return { status: response.status, etag: response.headers.get("etag"), body: text ? JSON.parse(text) : null };
}

/** The resources in a search result Bundle (entries that matched, not _include extras). */
export function matches(bundle: any): any[] {
  return (bundle?.entry ?? []).filter((entry: any) => entry.search?.mode !== "include").map((entry: any) => entry.resource);
}

/** True when the server answers /metadata within 3 seconds. */
export async function isFhirServerUp(): Promise<boolean> {
  try {
    const response = await fetch(`${BASE_URL}/metadata`, { headers: { Accept: FHIR_JSON }, signal: AbortSignal.timeout(3000) });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Whether to run the HAPI tests. Locally they are skipped when HAPI isn't running (with a hint).
 * In CI (CI=true) HAPI must be up, so a missing server fails the run instead of skipping silently.
 */
export async function shouldRunHapiTests(): Promise<boolean> {
  const up = await isFhirServerUp();
  if (!up && process.env.CI) throw new Error(`HAPI FHIR is not answering at ${BASE_URL}, and CI requires it.`);
  if (!up) console.warn(`Skipping HAPI tests: nothing answers at ${BASE_URL}/metadata. Start Docker Desktop, then run: npm run hapi:up`);
  return up;
}
