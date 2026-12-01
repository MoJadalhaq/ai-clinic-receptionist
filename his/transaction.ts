// FHIR transaction Bundles for the Demo HIS: POST [base] with Bundle.type "transaction".
// Every entry is applied, or none is (docs/PLAN.md, decision 6).
//
// How: entries are checked in code first (types, ids, If-Match against the versions just read),
// then everything is written in ONE D1 batch, which D1 runs as a single SQL transaction. The If-Match
// check is done twice: once in code, to answer quickly, and once by the version trigger inside the
// batch, which catches another write that slipped in between the read and the batch
// (his/d1-probes.test.ts proves the trigger rolls back the whole batch).

import type { Bundle, BundleEntry, ClinicResource } from "../fhir/types.ts";
import { FhirError } from "./outcome.ts";
import { insertStatement, isSupportedType, readResource, updateStatements } from "./store.ts";
import type { StoredResource, SupportedType } from "./store.ts";

const MAX_ENTRIES = 50;

interface PlannedEntry {
  method: "POST" | "PUT";
  type: SupportedType;
  id: string;
  resource: ClinicResource;
  /** For PUT: what is stored now. */
  current?: StoredResource;
}

export async function processTransaction(db: D1Database, body: unknown, now: Date): Promise<Bundle> {
  const bundle = body as Bundle<ClinicResource> | null;
  if (bundle?.resourceType !== "Bundle" || bundle.type !== "transaction") {
    throw new FhirError(400, "invalid", 'POST to the base URL takes a Bundle of type "transaction" (batch Bundles are not supported).');
  }
  const entries = bundle.entry ?? [];
  if (entries.length === 0 || entries.length > MAX_ENTRIES) {
    throw new FhirError(400, "invalid", `A transaction needs 1 to ${MAX_ENTRIES} entries.`);
  }

  // 1. Work out what each entry does, and give every new resource its id.
  const planned = entries.map(planEntry);
  const targets = planned.filter((entry) => entry.method === "PUT").map((entry) => `${entry.type}/${entry.id}`);
  if (new Set(targets).size !== targets.length) throw new FhirError(400, "invalid", "A transaction can update each resource only once.");

  // 2. Point references to new resources (urn:uuid:...) at their real ids.
  const newIds = new Map<string, string>();
  entries.forEach((entry, index) => {
    const plan = planned[index]!;
    if (plan.method === "POST" && entry.fullUrl?.startsWith("urn:uuid:")) newIds.set(entry.fullUrl, `${plan.type}/${plan.id}`);
  });
  for (const plan of planned) plan.resource = { ...replaceReferences(plan.resource, newIds), id: plan.id } as ClinicResource;

  // 3. Read what PUT entries replace, and check their If-Match.
  for (const [index, plan] of planned.entries()) {
    if (plan.method !== "PUT") continue;
    plan.current = (await readResource(db, plan.type, plan.id)) ?? undefined;
    if (!plan.current) throw new FhirError(404, "not-found", `${plan.type}/${plan.id} doesn't exist (this server doesn't create resources with PUT).`);
    const expected = expectedVersion(entries[index]!.request?.ifMatch);
    if (expected !== null && expected !== plan.current.version) throw versionConflict(plan);
  }

  // 4. Write everything in one batch.
  const at = now.toISOString();
  const statements = planned.flatMap((plan) =>
    plan.method === "POST" ? [insertStatement(db, plan.resource, plan.id, at)] : updateStatements(db, plan.current!, plan.resource, at),
  );
  try {
    await db.batch(statements);
  } catch (error) {
    // Another write changed a resource between step 3 and the batch: the trigger rolled it all back.
    if (error instanceof Error && error.message.includes("version_conflict")) {
      throw new FhirError(412, "conflict", "A resource in this transaction was changed by someone else while it was being processed. Nothing was written; read it again and retry.");
    }
    throw error;
  }

  return {
    resourceType: "Bundle",
    type: "transaction-response",
    entry: planned.map((plan) => {
      const version = plan.method === "POST" ? 1 : plan.current!.version + 1;
      return {
        response: {
          status: plan.method === "POST" ? "201 Created" : "200 OK",
          location: `${plan.type}/${plan.id}/_history/${version}`,
          etag: `W/"${version}"`,
          lastModified: at,
        },
      };
    }),
  };
}

function planEntry(entry: BundleEntry<ClinicResource>): PlannedEntry {
  const resource = entry.resource;
  const method = entry.request?.method;
  if (!resource || (method !== "POST" && method !== "PUT")) {
    throw new FhirError(400, "not-supported", "Each entry needs a resource and request.method POST or PUT (this server doesn't support GET or DELETE in transactions).");
  }
  const type = resource.resourceType;
  if (!isSupportedType(type)) throw new FhirError(400, "not-supported", `This server doesn't store ${type} resources.`);

  if (method === "POST") {
    if (entry.request?.url !== type) throw new FhirError(400, "invalid", `A POST entry for a ${type} needs request.url "${type}".`);
    // Server-assigned id, as for any create: clients can't choose it.
    return { method, type, id: crypto.randomUUID(), resource };
  }

  const match = /^([A-Za-z]+)\/([A-Za-z0-9\-.]{1,64})$/.exec(entry.request?.url ?? "");
  if (!match || match[1] !== type || (resource.id && resource.id !== match[2])) {
    throw new FhirError(400, "invalid", `A PUT entry needs request.url "${type}/[id]" matching the resource's id.`);
  }
  return { method, type, id: match[2]!, resource };
}

/** 'W/"3"' or '"3"' or '3' → 3. Null when there is no If-Match. */
function expectedVersion(ifMatch: string | undefined): number | null {
  if (!ifMatch) return null;
  const version = Number(/^(?:W\/)?"?(\d+)"?$/.exec(ifMatch.trim())?.[1]);
  if (!Number.isInteger(version)) throw new FhirError(400, "invalid", `ifMatch "${ifMatch}" should look like W/"3".`);
  return version;
}

function versionConflict(plan: PlannedEntry): FhirError {
  return new FhirError(
    412,
    "conflict",
    `${plan.type}/${plan.id} is at version ${plan.current!.version}, not the version in ifMatch. Nothing was written; read it again and retry.`,
  );
}

/** A copy of the value with every {"reference": "urn:uuid:..."} that names a new resource replaced by its real "Type/id". */
function replaceReferences<T>(value: T, newIds: Map<string, string>): T {
  if (Array.isArray(value)) return value.map((item) => replaceReferences(item, newIds)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        key === "reference" && typeof item === "string" && newIds.has(item) ? newIds.get(item) : replaceReferences(item, newIds),
      ]),
    ) as T;
  }
  return value;
}
