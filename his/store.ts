// How the Demo HIS keeps resources in D1 (schema: his/migrations/0001_init.sql).
// Rows in, FHIR resources out, and the statements that write them.

import { idFromReference } from "../fhir/references.ts";
import type { ClinicResource, Slot } from "../fhir/types.ts";
import { FhirError } from "./outcome.ts";
import { searchColumns, toUtc } from "./search-columns.ts";

/** The resource types this server holds. Anything else gets a 404 "not supported". */
export const SUPPORTED_TYPES = [
  "Organization",
  "Location",
  "HealthcareService",
  "Practitioner",
  "PractitionerRole",
  "Schedule",
  "Slot",
  "Patient",
  "Appointment",
] as const;
export type SupportedType = (typeof SUPPORTED_TYPES)[number];

export function isSupportedType(type: string): type is SupportedType {
  return (SUPPORTED_TYPES as readonly string[]).includes(type);
}

export interface ResourceRow {
  type: string;
  id: string;
  version_id: number;
  last_updated: string;
  body: string;
}

export interface SlotRow {
  id: string;
  version_id: number;
  last_updated: string;
  schedule_id: string;
  status: Slot["status"];
  start_text: string;
  end_text: string;
  start_utc: string;
}

export interface StoredResource {
  resource: ClinicResource;
  version: number;
}

// ---- Rows → resources ------------------------------------------------------------------------------

export function resourceFromRow(row: ResourceRow): ClinicResource {
  return {
    resourceType: row.type,
    id: row.id,
    meta: { versionId: String(row.version_id), lastUpdated: row.last_updated },
    ...JSON.parse(row.body),
  } as ClinicResource;
}

/** A Slot is stored as columns only; its JSON is built here. */
export function slotFromRow(row: SlotRow): Slot {
  return {
    resourceType: "Slot",
    id: row.id,
    meta: { versionId: String(row.version_id), lastUpdated: row.last_updated },
    schedule: { reference: `Schedule/${row.schedule_id}` },
    status: row.status,
    start: row.start_text,
    end: row.end_text,
  };
}

// ---- Reads -----------------------------------------------------------------------------------------

export async function readResource(db: D1Database, type: SupportedType, id: string): Promise<StoredResource | null> {
  if (type === "Slot") {
    const row = await db.prepare("SELECT * FROM slots WHERE id = ?").bind(id).first<SlotRow>();
    return row ? { resource: slotFromRow(row), version: row.version_id } : null;
  }
  const row = await db.prepare("SELECT * FROM resources WHERE type = ? AND id = ?").bind(type, id).first<ResourceRow>();
  return row ? { resource: resourceFromRow(row), version: row.version_id } : null;
}

/** A specific version: the current one, or an earlier one from the history table. */
export async function readVersion(db: D1Database, type: SupportedType, id: string, version: number): Promise<ClinicResource | null> {
  const current = await readResource(db, type, id);
  if (current?.version === version) return current.resource;
  const row = await db
    .prepare("SELECT type, id, version_id, last_updated, body FROM history WHERE type = ? AND id = ? AND version_id = ?")
    .bind(type, id, version)
    .first<ResourceRow>();
  return row ? resourceFromRow(row) : null;
}

// ---- Writes ----------------------------------------------------------------------------------------

/** The JSON kept for a resource: everything except resourceType, id and meta, which come from columns. */
function bodyOf(resource: ClinicResource): string {
  const { resourceType: _type, id: _id, meta: _meta, ...rest } = resource;
  return JSON.stringify(rest);
}

/** The columns of a Slot row, after checking the Slot has what this server needs. */
export function slotColumns(slot: Slot): Omit<SlotRow, "id" | "version_id" | "last_updated"> {
  const scheduleId = idFromReference(slot.schedule?.reference, "Schedule");
  const start = Date.parse(slot.start);
  const end = Date.parse(slot.end);
  if (!scheduleId || Number.isNaN(start) || Number.isNaN(end) || !slot.status) {
    throw new FhirError(400, "invalid", "A Slot needs schedule (a Schedule reference), status, start and end (instants with a time zone).");
  }
  return { schedule_id: scheduleId, status: slot.status, start_text: slot.start, end_text: slot.end, start_utc: toUtc(slot.start) };
}

const RESOURCE_INSERT =
  "INSERT INTO resources (type, id, version_id, last_updated, body, active, status, start_utc, phone, identifier, patient_id, practitioner_id) VALUES ";
const SLOT_INSERT = "INSERT INTO slots (id, version_id, last_updated, schedule_id, status, start_text, end_text, start_utc) VALUES ";

/** One INSERT for a new resource at version 1. */
export function insertStatement(db: D1Database, resource: ClinicResource, id: string, now: string): D1PreparedStatement {
  return insertManyStatements(db, [{ ...resource, id } as ClinicResource], now)[0]!;
}

/**
 * INSERTs for many new resources at version 1, several rows per statement. D1 allows 100 bound
 * parameters per statement, so 8 resources (12 values each) or 12 slots (8 values each) fit in one.
 * Fewer, larger statements keep the nightly reset inside the Free plan's CPU budget.
 */
export function insertManyStatements(db: D1Database, resources: ClinicResource[], now: string): D1PreparedStatement[] {
  const slots = resources.filter((resource): resource is Slot => resource.resourceType === "Slot");
  const others = resources.filter((resource) => resource.resourceType !== "Slot");
  const statements: D1PreparedStatement[] = [];

  for (let start = 0; start < others.length; start += 8) {
    const chunk = others.slice(start, start + 8);
    const values = chunk.flatMap((resource) => {
      const columns = searchColumns(resource);
      return [
        resource.resourceType,
        resource.id,
        1,
        now,
        bodyOf(resource),
        columns.active,
        columns.status,
        columns.start_utc,
        columns.phone,
        columns.identifier,
        columns.patient_id,
        columns.practitioner_id,
      ];
    });
    statements.push(db.prepare(RESOURCE_INSERT + chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")).bind(...values));
  }

  for (let start = 0; start < slots.length; start += 12) {
    const chunk = slots.slice(start, start + 12);
    const values = chunk.flatMap((slot) => {
      const columns = slotColumns(slot);
      return [slot.id, 1, now, columns.schedule_id, columns.status, columns.start_text, columns.end_text, columns.start_utc];
    });
    statements.push(db.prepare(SLOT_INSERT + chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ")).bind(...values));
  }
  return statements;
}

/**
 * The statements that replace `current` with `next`: update the row to version + 1, then copy the
 * version it replaced into history. If another write moved the version on since `current` was read,
 * the version trigger aborts the UPDATE, and with it the whole batch (his/migrations/0001_init.sql).
 *
 * The UPDATE must come first. The first version of this code wrote history first, and the
 * 10-parallel booking test caught it: every loser of the race tried to insert the same history row
 * as the winner, hit the history table's primary key before the trigger could speak, and got a
 * 500 instead of a clean 412. (Nothing was double-booked: the batch still rolled back.)
 */
export function updateStatements(db: D1Database, current: StoredResource, next: ClinicResource, now: string): D1PreparedStatement[] {
  const { resource } = current;
  const history = db
    .prepare("INSERT INTO history (type, id, version_id, last_updated, body) VALUES (?, ?, ?, ?, ?)")
    .bind(resource.resourceType, resource.id, current.version, resource.meta?.lastUpdated ?? now, JSON.stringify(resource));
  const newVersion = current.version + 1;

  if (next.resourceType === "Slot") {
    const columns = slotColumns(next);
    const update = db
      .prepare("UPDATE slots SET version_id = ?, last_updated = ?, schedule_id = ?, status = ?, start_text = ?, end_text = ?, start_utc = ? WHERE id = ?")
      .bind(newVersion, now, columns.schedule_id, columns.status, columns.start_text, columns.end_text, columns.start_utc, resource.id);
    return [update, history];
  }

  const columns = searchColumns(next);
  const update = db
    .prepare(
      `UPDATE resources SET version_id = ?, last_updated = ?, body = ?, active = ?, status = ?, start_utc = ?, phone = ?,
                            identifier = ?, patient_id = ?, practitioner_id = ?
       WHERE type = ? AND id = ?`,
    )
    .bind(
      newVersion,
      now,
      bodyOf(next),
      columns.active,
      columns.status,
      columns.start_utc,
      columns.phone,
      columns.identifier,
      columns.patient_id,
      columns.practitioner_id,
      resource.resourceType,
      resource.id,
    );
  return [update, history];
}
