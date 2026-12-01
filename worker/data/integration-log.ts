// The integration log in D1: written after each chat turn, read by the staff dashboard.
// Everything stored here is already masked (worker/scheduling/fhir/masking.ts).

import type { FhirCall, StaffFhirCall, StaffFhirCallDetail, StaffFhirStats } from "../../shared/api-types.ts";

interface LogRow {
  id: number;
  session_id: string | null;
  created_at: string;
  operation: string;
  method: string;
  path: string;
  status: number | null;
  duration_ms: number;
  request_body?: string | null;
  response_body?: string | null;
}

const SUMMARY_COLUMNS = "id, session_id, created_at, operation, method, path, status, duration_ms";
/** How many recent calls the dashboard lists. Bodies are fetched one at a time, when opened. */
export const RECENT_CALLS = 50;

export async function saveFhirCalls(db: D1Database, sessionId: string, calls: FhirCall[]): Promise<void> {
  if (calls.length === 0) return;
  const insert = db.prepare(
    `INSERT INTO integration_log (session_id, created_at, operation, method, path, status, duration_ms, request_body, response_body)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  await db.batch(
    calls.map((call) =>
      insert.bind(sessionId, call.at, call.operation, call.method, call.path, call.status, call.durationMs, call.requestBody, call.responseBody),
    ),
  );
}

export async function listRecentCalls(db: D1Database): Promise<StaffFhirCall[]> {
  const { results } = await db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM integration_log ORDER BY id DESC LIMIT ?`).bind(RECENT_CALLS).all<LogRow>();
  return results.map(toStaffCall);
}

export async function listSessionCalls(db: D1Database, sessionId: string): Promise<StaffFhirCall[]> {
  const { results } = await db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM integration_log WHERE session_id = ? ORDER BY id`).bind(sessionId).all<LogRow>();
  return results.map(toStaffCall);
}

export async function readCall(db: D1Database, id: number): Promise<StaffFhirCallDetail | null> {
  const row = await db.prepare("SELECT * FROM integration_log WHERE id = ?").bind(id).first<LogRow>();
  return row ? { ...toStaffCall(row), requestBody: row.request_body ?? null, responseBody: row.response_body ?? null } : null;
}

/** Calls, errors and median times since `since` (UTC ISO), for the dashboard's numbers. */
export async function callStats(db: D1Database, since: string): Promise<StaffFhirStats> {
  const { results } = await db
    .prepare("SELECT operation, status, duration_ms FROM integration_log WHERE created_at >= ?")
    .bind(since)
    .all<Pick<LogRow, "operation" | "status" | "duration_ms">>();
  const bookings = results.filter((row) => row.operation === "transaction: book" && row.status === 200);
  return {
    calls: results.length,
    errors: results.filter((row) => row.status === null || row.status >= 500).length,
    medianMs: median(results.map((row) => row.duration_ms)),
    bookings: bookings.length,
    medianBookingMs: median(bookings.map((row) => row.duration_ms)),
  };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/**
 * A short tag to tell conversations apart on the public dashboard ("7F3A"), without exposing the
 * session id. Tickets and FHIR calls of the same chat get the same tag.
 */
export function chatTag(sessionId: string | null): string | null {
  return sessionId ? sessionId.replace(/[^A-Za-z0-9]/g, "").slice(-4).toUpperCase() : null;
}

function toStaffCall(row: LogRow): StaffFhirCall {
  return {
    id: row.id,
    chat: chatTag(row.session_id),
    at: row.created_at,
    operation: row.operation,
    method: row.method,
    path: row.path,
    status: row.status,
    durationMs: row.duration_ms,
  };
}
