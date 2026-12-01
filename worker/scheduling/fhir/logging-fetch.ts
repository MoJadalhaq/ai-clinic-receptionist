// The integration log's recorder: a wrapper around the FHIR client's `fetch`.
//
// It sits between FhirSchedulingSystem and the network (or the service binding), so it sees exactly
// the HTTP that goes over the wire, and the adapter doesn't need to know it exists. For every call
// it keeps the method, path, status, duration and the masked bodies (masking.ts).

import type { FhirCall } from "../../../shared/api-types.ts";
import { maskPhone } from "../../domain/phone.ts";
import type { FhirClientConfig } from "./client.ts";
import { bodyForLog } from "./masking.ts";

/**
 * Most FHIR calls in one chat turn. A booking turn needs about 5. The service binding allows
 * 32 Worker invocations per request on Cloudflare (docs/PLAN.md, section 2), so a model stuck
 * in a loop is stopped well before that, with an error the tool turns into "try again or hand off".
 */
export const MAX_CALLS_PER_TURN = 25;

export class FhirCallRecorder {
  readonly calls: FhirCall[] = [];
  private readonly maxCalls: number;

  constructor(maxCalls = MAX_CALLS_PER_TURN) {
    this.maxCalls = maxCalls;
  }

  /** The same configuration, with a fetch that records every call. */
  wrap(config: FhirClientConfig): FhirClientConfig {
    const send = config.fetch;
    return {
      ...config,
      fetch: async (url, init) => {
        if (this.calls.length >= this.maxCalls) {
          throw new Error(`More than ${this.maxCalls} FHIR calls in one turn: stopping here.`);
        }
        const requestText = typeof init.body === "string" ? init.body : null;
        const started = Date.now();
        const call: FhirCall = {
          at: new Date(started).toISOString(),
          operation: operationOf(init.method ?? "GET", url, config.baseUrl, requestText),
          method: init.method ?? "GET",
          path: pathOf(url, config.baseUrl),
          status: null,
          durationMs: 0,
          requestBody: bodyForLog(requestText),
          responseBody: null,
        };
        this.calls.push(call);
        try {
          const response = await send(url, init);
          call.status = response.status;
          // A clone, so the FHIR client still gets to read the original body.
          call.responseBody = bodyForLog(await response.clone().text());
          return response;
        } finally {
          call.durationMs = Date.now() - started;
        }
      },
    };
  }
}

/**
 * The URL relative to the FHIR base, decoded so it reads like the FHIR spec writes it, with the
 * phone search parameter masked. (Only that parameter: ids like slot-dr-derm-1-20261210-0900 also
 * look like phone numbers to a pattern, and must stay readable.)
 */
export function pathOf(url: string, baseUrl: string): string {
  const relative = url.startsWith(baseUrl) ? url.slice(baseUrl.length).replace(/^\//, "") : url;
  let readable = relative;
  try {
    readable = decodeURIComponent(relative.replace(/\+/g, " "));
  } catch {
    // Not valid percent-encoding: keep it as it was sent.
  }
  return readable.replace(/([?&]phone=)([^&]*)/g, (_, name: string, phone: string) => `${name}${maskPhone(phone)}`) || "(base)";
}

/** A short label for the drawer and the dashboard: "search Slot", "read Slot", "transaction: book"... */
export function operationOf(method: string, url: string, baseUrl: string, requestText: string | null): string {
  const relative = url.startsWith(baseUrl) ? url.slice(baseUrl.length).replace(/^\//, "") : url;
  if (method === "POST" && relative === "") return `transaction: ${transactionKind(requestText)}`;
  const [path = "", query] = relative.split("?");
  if (path === "metadata") return "capabilities";
  const [type, id] = path.split("/");
  if (!type) return method === "GET" && query ? "search (next page)" : `${method.toLowerCase()} (base)`;
  if (id) return `read ${type}`;
  return query?.includes("_offset=") || query?.includes("_getpages=") ? `search ${type} (next page)` : `search ${type}`;
}

/** What a transaction does, from its entries: a new Appointment is a booking, a cancelled one a cancellation... */
function transactionKind(requestText: string | null): string {
  try {
    const bundle = JSON.parse(requestText ?? "{}") as { entry?: { resource?: { resourceType?: string; status?: string }; request?: { method?: string } }[] };
    const appointment = bundle.entry?.find((entry) => entry.resource?.resourceType === "Appointment");
    if (appointment?.request?.method === "POST") return "book";
    if (appointment?.resource?.status === "cancelled") return "cancel";
    if (appointment) return "reschedule";
  } catch {
    // Not JSON: fall through.
  }
  return "other";
}
