// Small helpers for the scripts that talk to a FHIR server from Node.
// (The receptionist's real FHIR client arrives in Phase 2, in worker/scheduling/fhir/client.ts.)

export const FHIR_JSON = "application/fhir+json";

/** The server's base URL: FHIR_BASE_URL from .dev.vars, or HAPI from docker-compose.yml. */
export function fhirBaseUrl(): string {
  return (process.env.FHIR_BASE_URL ?? "http://localhost:8080/fhir").replace(/\/+$/, "");
}

/** POSTs a FHIR resource (a Bundle, Parameters...) to `url` and returns the status and parsed body. */
export async function postFhir(url: string, body: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": FHIR_JSON, Accept: FHIR_JSON },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** The first diagnostics line of an OperationOutcome, or a slice of whatever came back. */
export function describeFailure(body: any): string {
  return body?.issue?.[0]?.diagnostics ?? JSON.stringify(body).slice(0, 300);
}
