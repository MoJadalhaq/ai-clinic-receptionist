// FHIR search for the Demo HIS: GET [type]?param=value&...
//
// Only the parameters below are supported, the same list the CapabilityStatement publishes.
// Anything else is refused with a 400, never silently ignored: if our adapter ever relied on a
// parameter this server doesn't support, a test would fail instead of a search quietly returning
// too much. (FHIR lets servers ignore unknown parameters; being strict is a choice that suits a demo.)

import type { Bundle, BundleEntry, ClinicResource } from "../fhir/types.ts";
import { FhirError } from "./outcome.ts";
import { toUtc } from "./search-columns.ts";
import { resourceFromRow, slotFromRow } from "./store.ts";
import type { ResourceRow, SlotRow, SupportedType } from "./store.ts";

type Condition = { sql: string; binds: unknown[] };
type ParameterHandler = (values: string[]) => Condition;

/** A comma means OR in FHIR: "Schedule/a,Schedule/b". Each value may also carry its type prefix. */
function list(value: string, type?: string): string[] {
  const items = value.split(",").map((item) => item.trim()).filter(Boolean);
  if (items.length === 0 || items.length > 50) throw new FhirError(400, "invalid", "A search value must list 1 to 50 items.");
  return type ? items.map((item) => item.replace(new RegExp(`^(.*/)?${type}/`), "")) : items;
}

const inList = (column: string, items: string[]): Condition => ({ sql: `${column} IN (${items.map(() => "?").join(", ")})`, binds: items });

const PREFIXES: Record<string, string> = { eq: "=", gt: ">", ge: ">=", lt: "<", le: "<=" };
// A full instant with a time zone. Plain dates ("2026-12-10") are not supported here: their meaning
// would depend on a time zone this server would have to guess.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** A date parameter such as ge2026-12-10T00:00:00+03:00, compared as UTC text. */
function dateCondition(column: string): ParameterHandler {
  return (values) => {
    const parts = values.map((value) => {
      const prefix = /^(eq|gt|ge|lt|le)/.exec(value)?.[1] ?? "eq";
      const instant = value.slice(/^(eq|gt|ge|lt|le)/.test(value) ? 2 : 0);
      if (!INSTANT.test(instant)) {
        throw new FhirError(400, "invalid", `"${value}": this server needs an instant with a time zone, like ge2026-12-10T00:00:00%2B03:00 (the + written as %2B).`);
      }
      return { sql: `${column} ${PREFIXES[prefix]} ?`, binds: [toUtc(instant)] };
    });
    return { sql: parts.map((part) => part.sql).join(" AND "), binds: parts.flatMap((part) => part.binds) };
  };
}

function tokenBoolean(column: string): ParameterHandler {
  return (values) => {
    const value = values.at(-1);
    if (value !== "true" && value !== "false") throw new FhirError(400, "invalid", `${column} must be true or false.`);
    return { sql: `${column} = ?`, binds: [value === "true" ? 1 : 0] };
  };
}

/** Repeated parameters are combined with AND; the values inside one are combined with OR. */
const each =
  (toCondition: (value: string) => Condition): ParameterHandler =>
  (values) => {
    const conditions = values.map(toCondition);
    return { sql: conditions.map((condition) => `(${condition.sql})`).join(" AND "), binds: conditions.flatMap((condition) => condition.binds) };
  };

const ID: ParameterHandler = each((value) => inList("id", list(value)));

/** identifier=system|value finds that exact identifier; identifier=value matches the value in any system. */
const IDENTIFIER: ParameterHandler = each((value) =>
  value.includes("|") ? { sql: "identifier = ?", binds: [value] } : { sql: "identifier LIKE ?", binds: [`%|${value}`] },
);

interface TypeSearch {
  table: "resources" | "slots";
  parameters: Record<string, ParameterHandler>;
  /** The _sort value allowed, and the column it sorts on. */
  sort?: { name: string; column: string };
  /** The _include value allowed: "Type:param", and which column holds the included resource's id. */
  include?: { name: string; type: SupportedType; column: string };
}

export const SEARCHES: Record<SupportedType, TypeSearch> = {
  Organization: { table: "resources", parameters: { _id: ID } },
  Location: { table: "resources", parameters: { _id: ID } },
  HealthcareService: { table: "resources", parameters: { _id: ID } },
  Practitioner: { table: "resources", parameters: { _id: ID } },
  PractitionerRole: {
    table: "resources",
    parameters: { _id: ID, active: tokenBoolean("active") },
    include: { name: "PractitionerRole:practitioner", type: "Practitioner", column: "practitioner_id" },
  },
  Schedule: { table: "resources", parameters: { _id: ID, active: tokenBoolean("active") } },
  Slot: {
    table: "slots",
    parameters: {
      _id: ID,
      schedule: each((value) => inList("schedule_id", list(value, "Schedule"))),
      status: each((value) => inList("status", list(value))),
      start: dateCondition("start_utc"),
    },
    sort: { name: "start", column: "start_utc" },
  },
  Patient: { table: "resources", parameters: { _id: ID, phone: each((value) => ({ sql: "phone = ?", binds: [value] })) } },
  Appointment: {
    table: "resources",
    parameters: {
      _id: ID,
      identifier: IDENTIFIER,
      patient: each((value) => inList("patient_id", list(value, "Patient"))),
      practitioner: each((value) => inList("practitioner_id", list(value, "Practitioner"))),
      status: each((value) => inList("status", list(value))),
      date: dateCondition("start_utc"),
    },
    sort: { name: "date", column: "start_utc" },
    include: { name: "Appointment:patient", type: "Patient", column: "patient_id" },
  },
};

const DEFAULT_COUNT = 50;
// Large enough for a week of slots in one page (the staff grid): about 1,100.
const MAX_COUNT = 1000;
const RESULT_PARAMETERS = ["_count", "_offset", "_sort", "_include", "_summary"];

interface ParsedSearch {
  where: Condition[];
  count: number;
  offset: number;
  sortColumn: string;
  include: TypeSearch["include"] | null;
  summaryCount: boolean;
}

export function parseSearch(type: SupportedType, params: URLSearchParams): ParsedSearch {
  const search = SEARCHES[type];
  const where: Condition[] = [];
  for (const name of new Set(params.keys())) {
    if (RESULT_PARAMETERS.includes(name)) continue;
    const handler = search.parameters[name];
    if (!handler) {
      const supported = [...Object.keys(search.parameters), ...RESULT_PARAMETERS].join(", ");
      throw new FhirError(400, "not-supported", `This server doesn't support the search parameter "${name}" on ${type}. Supported: ${supported}.`);
    }
    where.push(handler(params.getAll(name)));
  }

  const count = integerParam(params, "_count", DEFAULT_COUNT, 1, MAX_COUNT);
  const offset = integerParam(params, "_offset", 0, 0, 100_000);
  const sort = params.get("_sort");
  if (sort && sort !== search.sort?.name) {
    throw new FhirError(400, "not-supported", `_sort=${sort} isn't supported on ${type}${search.sort ? `; use _sort=${search.sort.name}` : ""}.`);
  }
  const include = params.get("_include");
  if (include && include !== search.include?.name) {
    throw new FhirError(400, "not-supported", `_include=${include} isn't supported on ${type}.`);
  }
  const summary = params.get("_summary");
  if (summary && summary !== "count") throw new FhirError(400, "not-supported", "Only _summary=count is supported.");

  return {
    where,
    count,
    offset,
    // Results always come in a stable order, so paging never skips or repeats a row.
    sortColumn: search.sort ? `${search.sort.column}, id` : "id",
    include: include ? search.include! : null,
    summaryCount: summary === "count",
  };
}

function integerParam(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const value = params.get(name);
  if (value === null) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new FhirError(400, "invalid", `${name} must be a whole number from ${min} to ${max}.`);
  }
  return number;
}

/**
 * Runs a search and returns a searchset Bundle. `requestUrl` is the URL that was asked for (the
 * self link); the next-page link is the same URL with _offset moved on.
 */
export async function runSearch(db: D1Database, type: SupportedType, requestUrl: URL, baseUrl: string): Promise<Bundle> {
  const parsed = parseSearch(type, requestUrl.searchParams);
  const table = SEARCHES[type].table;
  const conditions = table === "resources" ? [{ sql: "type = ?", binds: [type] as unknown[] }, ...parsed.where] : parsed.where;
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.map((condition) => `(${condition.sql})`).join(" AND ")}` : "";
  const binds = conditions.flatMap((condition) => condition.binds);
  const self = { relation: "self", url: requestUrl.toString() };

  if (parsed.summaryCount) {
    const row = await db.prepare(`SELECT COUNT(*) AS total FROM ${table} ${whereSql}`).bind(...binds).first<{ total: number }>();
    return { resourceType: "Bundle", type: "searchset", total: row?.total ?? 0, link: [self] };
  }

  // One row more than a page tells us whether there is a next page.
  const { results } = await db
    .prepare(`SELECT * FROM ${table} ${whereSql} ORDER BY ${parsed.sortColumn} LIMIT ? OFFSET ?`)
    .bind(...binds, parsed.count + 1, parsed.offset)
    .all<ResourceRow & SlotRow>();
  const hasNext = results.length > parsed.count;
  const rows = results.slice(0, parsed.count);
  const matches = rows.map((row) => (table === "slots" ? slotFromRow(row) : resourceFromRow(row)));

  const entry: BundleEntry[] = matches.map((resource) => ({
    fullUrl: `${baseUrl}/${resource.resourceType}/${resource.id}`,
    resource,
    search: { mode: "match" },
  }));
  if (parsed.include) entry.push(...(await includedEntries(db, parsed.include, rows as unknown as Record<string, unknown>[], baseUrl)));

  const link = [self];
  if (hasNext) {
    const next = new URL(requestUrl);
    next.searchParams.set("_offset", String(parsed.offset + parsed.count));
    link.push({ relation: "next", url: next.toString() });
  }
  return { resourceType: "Bundle", type: "searchset", link, entry };
}

/** The resources an _include asked for, e.g. each PractitionerRole's Practitioner, once each. */
async function includedEntries(
  db: D1Database,
  include: NonNullable<TypeSearch["include"]>,
  rows: Record<string, unknown>[],
  baseUrl: string,
): Promise<BundleEntry[]> {
  const ids = [...new Set(rows.map((row) => row[include.column]).filter((id): id is string => typeof id === "string"))];
  if (ids.length === 0) return [];
  const { results } = await db
    .prepare(`SELECT * FROM resources WHERE type = ? AND id IN (${ids.map(() => "?").join(", ")})`)
    .bind(include.type, ...ids)
    .all<ResourceRow>();
  return results.map((row) => {
    const resource: ClinicResource = resourceFromRow(row);
    return { fullUrl: `${baseUrl}/${include.type}/${resource.id}`, resource, search: { mode: "include" as const } };
  });
}
