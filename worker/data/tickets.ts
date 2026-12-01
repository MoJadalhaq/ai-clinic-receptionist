// Handoff tickets: the receptionist's own data, stored in its D1 database (not in the hospital system).
//
// Two implementations behind one small interface, like the scheduling system: D1 for the Worker,
// an array for the evals and the terminal chat. The staff dashboard's reads come in Phase 4.

import type { Ticket } from "../../shared/types.ts";

export type NewTicket = Omit<Ticket, "id" | "status" | "resolvedAt">;

export interface TicketStore {
  createTicket(ticket: NewTicket): Promise<Ticket>;
}

interface TicketRow {
  id: number;
  session_id: string | null;
  reason: Ticket["reason"];
  urgency: Ticket["urgency"];
  summary_en: string;
  summary_ar: string;
  patient_name: string | null;
  phone: string | null;
  appointment_reference: string | null;
  notes: string | null;
  language: Ticket["language"];
  status: Ticket["status"];
  created_at: string;
  resolved_at: string | null;
}

export class D1TicketStore implements TicketStore {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  async createTicket(ticket: NewTicket): Promise<Ticket> {
    const row = await this.db
      .prepare(
        `INSERT INTO tickets (session_id, reason, urgency, summary_en, summary_ar, patient_name, phone,
                              appointment_reference, notes, language, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
         RETURNING *`,
      )
      .bind(
        ticket.sessionId,
        ticket.reason,
        ticket.urgency,
        ticket.summaryEn,
        ticket.summaryAr,
        ticket.patientName,
        ticket.phone,
        ticket.appointmentReference,
        ticket.notes,
        ticket.language,
        ticket.createdAt,
      )
      .first<TicketRow>();
    if (!row) throw new Error("The ticket was not stored");
    return toTicket(row);
  }
}

export class MemoryTicketStore implements TicketStore {
  readonly tickets: Ticket[] = [];

  async createTicket(ticket: NewTicket): Promise<Ticket> {
    const stored: Ticket = { ...ticket, id: this.tickets.length + 1, status: "open", resolvedAt: null };
    this.tickets.push(stored);
    return stored;
  }
}

// ---- Reads for the staff dashboard (D1 only) ----

/** The dashboard shows the most recent rows only, so a busy demo day can't make every refresh slow. */
export const TICKET_LIST_LIMIT = 100;

export async function listTickets(db: D1Database): Promise<Ticket[]> {
  const { results } = await db.prepare("SELECT * FROM tickets ORDER BY id DESC LIMIT ?").bind(TICKET_LIST_LIMIT).all<TicketRow>();
  return results.map(toTicket);
}

/** Marks a ticket as handled. Resolving it again keeps the first resolvedAt. Null when there is no such ticket. */
export async function resolveTicket(db: D1Database, id: number, resolvedAt: string): Promise<Ticket | null> {
  const row = await db
    .prepare("UPDATE tickets SET status = 'resolved', resolved_at = COALESCE(resolved_at, ?) WHERE id = ? RETURNING *")
    .bind(resolvedAt, id)
    .first<TicketRow>();
  return row ? toTicket(row) : null;
}

/** The chat session a ticket came from: undefined when there's no such ticket, null when it didn't come from a chat. */
export async function ticketSessionId(db: D1Database, id: number): Promise<string | null | undefined> {
  const row = await db.prepare("SELECT session_id FROM tickets WHERE id = ?").bind(id).first<{ session_id: string | null }>();
  return row ? row.session_id : undefined;
}

export function toTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    sessionId: row.session_id,
    reason: row.reason,
    urgency: row.urgency,
    summaryEn: row.summary_en,
    summaryAr: row.summary_ar,
    patientName: row.patient_name,
    phone: row.phone,
    appointmentReference: row.appointment_reference,
    notes: row.notes,
    language: row.language,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}
