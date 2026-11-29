// A small FHIR R4 REST client: read, search (with paging), and transaction Bundles.
//
// It is the only code that builds FHIR URLs or looks at HTTP statuses. Everything above it works
// with resources. It knows nothing about clinics, so it would work against any FHIR server.

import type { AnyResource, Bundle, BundleEntry, ClinicResource, OperationOutcome } from "../../../fhir/types.ts";

/** How we prove who we are to the FHIR server. Production would use SMART Backend Services (INTEGRATION.md). */
export type FhirAuth = { type: "none" } | { type: "bearer"; token: string };

export interface FhirClientConfig {
  /** e.g. "http://localhost:8080/fhir" (HAPI) or "https://demo-his.internal/fhir" (the Demo HIS, Phase 4). */
  baseUrl: string;
  /**
   * How to send a request. The global `fetch` for a server on the network, or a service
   * binding's fetch for the Demo HIS. Pass the binding as an arrow function,
   * `(url, init) => env.HIS.fetch(url, init)`, so it keeps its own `this`.
   */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  auth: FhirAuth;
}

/** Search parameters. An array repeats the parameter: start: ["ge…", "lt…"] means start=ge…&start=lt…. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** The FHIR server said no, or answered with something we can't use. */
export class FhirRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type TransactionResult =
  | { ok: true; bundle: Bundle }
  /** A version check (If-Match) failed: someone changed a resource first. Nothing was written. */
  | { ok: false; reason: "version_conflict" };

const FHIR_JSON = "application/fhir+json";

export class FhirClient {
  private readonly baseUrl: string;
  private readonly send: (url: string, init: RequestInit) => Promise<Response>;
  private readonly authorization: string | null;

  constructor(config: FhirClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    // Called through a local constant, never as `this.config.fetch(...)`: the Workers runtime
    // throws "Illegal invocation" when the global fetch is called with some other object as `this`.
    const fetchFn = config.fetch;
    this.send = (url, init) => fetchFn(url, init);
    this.authorization = config.auth.type === "bearer" ? `Bearer ${config.auth.token}` : null;
  }

  /** GET [type]/[id]. Null when the resource doesn't exist (404) or was deleted (410). */
  async read<T extends ClinicResource>(type: T["resourceType"], id: string): Promise<{ resource: T; version: string } | null> {
    const response = await this.request("GET", `${this.baseUrl}/${type}/${encodeURIComponent(id)}`);
    if (response.status === 404 || response.status === 410) return null;
    const resource = (await this.parse(response, `read ${type}/${id}`)) as T;
    return { resource, version: versionOf(resource, response) };
  }

  /** GET [type]?params: one page of results as a searchset Bundle. */
  async search(type: string, params: SearchParams): Promise<Bundle> {
    const url = `${this.baseUrl}/${type}?${toQuery(params)}`;
    return (await this.parse(await this.request("GET", url), `search ${type}`)) as Bundle;
  }

  /** The next page of a search, or null on the last page. */
  async nextPage(bundle: Bundle): Promise<Bundle | null> {
    const next = bundle.link?.find((link) => link.relation === "next")?.url;
    if (!next) return null;
    // The server writes the full URL of the next page. Only follow it to our own server: a link
    // anywhere else would receive our Authorization header.
    if (!next.startsWith(`${this.baseUrl}/`) && !next.startsWith(`${this.baseUrl}?`)) {
      throw new FhirRequestError(502, `The next-page link leaves the FHIR server: ${next}`);
    }
    return (await this.parse(await this.request("GET", next), "next page")) as Bundle;
  }

  /**
   * Every result of a search, following next-page links up to `maxPages` pages.
   * `matches` are the results; `included` are resources added by `_include`.
   */
  async searchAll<T extends ClinicResource>(
    type: T["resourceType"],
    params: SearchParams,
    maxPages = 5,
  ): Promise<{ matches: T[]; included: ClinicResource[] }> {
    const matches: T[] = [];
    const included: ClinicResource[] = [];
    let page: Bundle | null = await this.search(type, params);
    for (let pages = 1; page; pages++) {
      for (const entry of page.entry ?? []) {
        if (!entry.resource || entry.resource.resourceType === "OperationOutcome" || entry.resource.resourceType === "Bundle") continue;
        if (entry.search?.mode === "include") included.push(entry.resource);
        else if (entry.resource.resourceType === type) matches.push(entry.resource as T);
      }
      page = pages < maxPages ? await this.nextPage(page) : null;
    }
    return { matches, included };
  }

  /**
   * POST [base] with a transaction Bundle: every entry is applied, or none is.
   * A failed If-Match comes back as a result (409 from HAPI, 412 from servers that follow the
   * HTTP spec to the letter), because the caller can recover from it. Anything else throws.
   */
  async transaction(entries: BundleEntry<ClinicResource>[]): Promise<TransactionResult> {
    const bundle: Bundle<ClinicResource> = { resourceType: "Bundle", type: "transaction", entry: entries };
    const response = await this.request("POST", this.baseUrl, bundle);
    if (response.status === 409 || response.status === 412) {
      await response.body?.cancel();
      return { ok: false, reason: "version_conflict" };
    }
    return { ok: true, bundle: (await this.parse(response, "transaction")) as Bundle };
  }

  private request(method: "GET" | "POST", url: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = { Accept: FHIR_JSON };
    if (body !== undefined) headers["Content-Type"] = FHIR_JSON;
    if (this.authorization) headers.Authorization = this.authorization;
    return this.send(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  }

  /** The JSON body of a successful response; a FhirRequestError with the server's own words otherwise. */
  private async parse(response: Response, what: string): Promise<AnyResource> {
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON (a proxy's HTML error page, say). Reported below.
    }
    if (!response.ok) {
      const outcome = body as OperationOutcome | null;
      const detail = outcome?.issue?.[0]?.diagnostics ?? text.slice(0, 200);
      throw new FhirRequestError(response.status, `FHIR ${what} failed (HTTP ${response.status}): ${detail}`);
    }
    if (!body || typeof body !== "object") throw new FhirRequestError(502, `FHIR ${what}: the response is not JSON`);
    return body as AnyResource;
  }
}

/**
 * URL-encodes the parameters. This matters for times: the + in "+03:00" must travel as %2B,
 * or the server decodes it as a space. HAPI happens to forgive that (test/hapi), other servers needn't.
 */
export function toQuery(params: SearchParams): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(name, item);
  }
  return query.toString();
}

/** The version as an If-Match value, e.g. "3" → 'W/"3"' (W/ marks a "weak" ETag, which FHIR uses). */
export function ifMatch(version: string): string {
  return `W/"${version}"`;
}

/** meta.versionId, or the version inside the ETag header (W/"3" → "3"). */
function versionOf(resource: ClinicResource, response: Response): string {
  return resource.meta?.versionId ?? response.headers.get("etag")?.match(/"([^"]+)"/)?.[1] ?? "";
}
