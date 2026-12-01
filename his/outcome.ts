// FHIR responses and errors for the Demo HIS. Every error is an OperationOutcome, FHIR's standard
// error body, so a FHIR client (ours, or any other) can read what went wrong.

import type { OperationOutcome } from "../fhir/types.ts";

export const FHIR_JSON = "application/fhir+json; charset=utf-8";

/** An error a handler can throw; the app turns it into an HTTP status with an OperationOutcome. */
export class FhirError extends Error {
  readonly status: number;
  readonly code: string;

  /** `code` is from FHIR's IssueType value set: invalid, not-found, conflict, not-supported... */
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function operationOutcome(code: string, diagnostics: string, severity: "error" | "information" = "error"): OperationOutcome {
  return { resourceType: "OperationOutcome", issue: [{ severity, code, diagnostics }] };
}

export function fhirResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": FHIR_JSON, ...headers } });
}

export function errorResponse(error: FhirError): Response {
  return fhirResponse(operationOutcome(error.code, error.message), error.status);
}
