// The Demo HIS: a small hospital information system (fictional) that speaks a subset of FHIR R4.
//
// HAPI FHIR, the reference server used locally, is a Java server and can't run on Cloudflare
// Workers. The live site uses this Worker instead. It implements only what the receptionist's FHIR
// adapter uses, with the same JSON shapes, search parameters, versions and transactions, and the
// same contract tests pass against both (docs/PLAN.md, decision 5).
//
// It has no public route: the receptionist reaches it through a service binding only.
//
//   GET  /fhir/metadata                     the CapabilityStatement (what this server supports)
//   GET  /fhir/[type]/[id]                  read
//   GET  /fhir/[type]/[id]/_history/[vid]   read one version
//   GET  /fhir/[type]?...                   search
//   POST /fhir                              transaction Bundle
//   POST /admin/reset?today=&part=&parts=   rebuild the demo clinic (not FHIR)

import { Hono } from "hono";
import { riyadhToday } from "../worker/domain/dates.ts";
import { capabilityStatement } from "./capability-statement.ts";
import { errorResponse, FhirError, fhirResponse } from "./outcome.ts";
import { resetClinic } from "./reset.ts";
import { runSearch } from "./search.ts";
import { isSupportedType, readResource, readVersion } from "./store.ts";
import type { SupportedType } from "./store.ts";
import { processTransaction } from "./transaction.ts";

export interface HisEnv {
  HIS_DB: D1Database;
}

export const hisApp = new Hono<{ Bindings: HisEnv }>();

/** The FHIR base URL as the caller sees it, e.g. "https://demo-his.internal/fhir". Used for fullUrl and paging links. */
function baseUrlOf(url: string): string {
  return `${new URL(url).origin}/fhir`;
}

function supportedType(type: string): SupportedType {
  if (!isSupportedType(type)) throw new FhirError(404, "not-supported", `This server doesn't support ${type} resources.`);
  return type;
}

hisApp.get("/fhir/metadata", (c) => fhirResponse(capabilityStatement(baseUrlOf(c.req.url), new Date())));

hisApp.post("/fhir", async (c) => {
  const body = await c.req.json().catch(() => null);
  return fhirResponse(await processTransaction(c.env.HIS_DB, body, new Date()));
});

hisApp.get("/fhir/:type/:id/_history/:version", async (c) => {
  const type = supportedType(c.req.param("type"));
  const version = Number(c.req.param("version"));
  const resource = Number.isInteger(version) ? await readVersion(c.env.HIS_DB, type, c.req.param("id"), version) : null;
  if (!resource) throw new FhirError(404, "not-found", `${type}/${c.req.param("id")} has no version ${c.req.param("version")}.`);
  return fhirResponse(resource, 200, { ETag: `W/"${resource.meta?.versionId}"` });
});

hisApp.get("/fhir/:type/:id", async (c) => {
  const type = supportedType(c.req.param("type"));
  const stored = await readResource(c.env.HIS_DB, type, c.req.param("id"));
  if (!stored) throw new FhirError(404, "not-found", `${type}/${c.req.param("id")} doesn't exist.`);
  return fhirResponse(stored.resource, 200, { ETag: `W/"${stored.version}"`, "Last-Modified": new Date(stored.resource.meta!.lastUpdated!).toUTCString() });
});

hisApp.get("/fhir/:type", async (c) => {
  const type = supportedType(c.req.param("type"));
  return fhirResponse(await runSearch(c.env.HIS_DB, type, new URL(c.req.url), baseUrlOf(c.req.url)));
});

// Creating or updating one resource at a time isn't supported: writes go through transactions,
// which is all the receptionist uses. Saying so beats a confusing 404.
hisApp.on(["POST", "PUT", "PATCH", "DELETE"], ["/fhir/:type", "/fhir/:type/:id"], () => {
  throw new FhirError(405, "not-supported", "This server takes writes only as transaction Bundles: POST them to the base URL.");
});

hisApp.post("/admin/reset", async (c) => {
  const now = new Date();
  const today = c.req.query("today") ?? riyadhToday(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new FhirError(400, "invalid", "today must be YYYY-MM-DD.");
  const result = await resetClinic(c.env.HIS_DB, today, Number(c.req.query("part") ?? 0), Number(c.req.query("parts") ?? 1), now);
  return c.json(result);
});

hisApp.all("*", (c) => {
  throw new FhirError(404, "not-found", `No such route: ${c.req.method} ${new URL(c.req.url).pathname}`);
});

hisApp.onError((error) => {
  if (error instanceof FhirError) return errorResponse(error);
  console.error("Demo HIS error:", error);
  return errorResponse(new FhirError(500, "exception", "The server failed while handling this request."));
});

export default {
  fetch: hisApp.fetch,
} satisfies ExportedHandler<HisEnv>;
