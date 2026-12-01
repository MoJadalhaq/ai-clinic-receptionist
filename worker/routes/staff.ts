// /api/staff: what the staff dashboard reads, and the two things it can change.
//
// Demo mode: there is no sign-in, so anyone can open the dashboard. That is acceptable because all
// data is fictional and reset every night, and it is made safe on the server:
//   - phone numbers leave the Worker masked, and patient names in the hospital data too;
//   - chat session ids never leave: conversations are told apart by a short tag;
//   - the two actions that change data are rate-limited per visitor, and Reset has a daily cap
//     (a full reset writes about 8,100 D1 rows, and the Free plan allows 100,000 a day).

import { Hono } from "hono";
import type {
  FhirCallDetailSuccess,
  ResetDemoSuccess,
  ResolveTicketSuccess,
  StaffDoctorWeek,
  StaffFailure,
  StaffOverview,
  StaffSchedule,
  StaffTicket,
  TicketConversationSuccess,
} from "../../shared/api-types.ts";
import type { Ticket } from "../../shared/types.ts";
import { readTicketConversation } from "../data/conversations.ts";
import { callStats, chatTag, listRecentCalls, listSessionCalls, readCall } from "../data/integration-log.ts";
import { resetDemo } from "../data/reset-demo.ts";
import { listTickets, resolveTicket, ticketSessionId } from "../data/tickets.ts";
import { addDays, riyadhInstant, riyadhToday } from "../domain/dates.ts";
import { maskPhone, maskPhonesInText } from "../domain/phone.ts";
import { maskName } from "../scheduling/fhir/masking.ts";
import { fhirConfigFromEnv, schedulingFromEnv } from "../scheduling/from-env.ts";

const RETRY_SECONDS = 60;
const SCHEDULE_DAYS = 7;
/**
 * Resets allowed per Riyadh day for the whole demo, on top of the nightly one. A reset writes about
 * 8,100 D1 rows (measured, staff.test.ts), and the Free plan allows 100,000 a day for all databases:
 * these 6 resets stay under half of that, leaving the rest for chats, bookings and logs.
 */
export const RESETS_PER_DAY = 5;

export const staff = new Hono<{ Bindings: Env }>();

// Read-only and polled every few seconds: the receptionist's own data, from D1 only. Not rate-limited.
staff.get("/overview", async (c) => {
  const now = new Date();
  const today = riyadhToday(now);
  const startOfToday = new Date(Date.parse(riyadhInstant(today, "00:00"))).toISOString();
  const [tickets, calls, fhirToday, messages] = await Promise.all([
    listTickets(c.env.DB),
    listRecentCalls(c.env.DB),
    callStats(c.env.DB, startOfToday),
    c.env.DB.prepare("SELECT count FROM usage_counters WHERE day = ? AND key = 'global'").bind(today).first<{ count: number }>(),
  ]);
  const body: StaffOverview = { ok: true, today, messagesToday: messages?.count ?? 0, fhirToday, tickets: tickets.map(toStaffTicket), calls };
  // Always fresh: a cached answer would hide a ticket that just arrived.
  c.header("cache-control", "no-store");
  return c.json(body);
});

// The week as the hospital system sees it: polled less often (it costs FHIR calls and D1 reads in the HIS).
staff.get("/schedule", async (c) => {
  const scheduling = schedulingFromEnv(c.env);
  const config = fhirConfigFromEnv(c.env);
  if (!scheduling || !config) return c.json(failure("hospital_unavailable"), 503);

  const today = riyadhToday(new Date());
  const days = Array.from({ length: SCHEDULE_DAYS }, (_, index) => addDays(today, index));
  const from = riyadhInstant(today, "00:00");
  const to = riyadhInstant(addDays(today, SCHEDULE_DAYS), "00:00");
  try {
    const [doctors, slots, appointments, capability] = await Promise.all([
      scheduling.findDoctors({}),
      scheduling.listSlots(from, to),
      scheduling.listAppointments(from, to),
      config.fetch(`${config.baseUrl}/metadata`, { headers: { Accept: "application/fhir+json" } }).then((response) => response.json() as Promise<{ software?: { name?: string; version?: string } }>),
    ]);
    const weeks: StaffDoctorWeek[] = doctors.map((doctor) => ({
      id: doctor.id,
      nameEn: doctor.nameEn,
      nameAr: doctor.nameAr,
      department: doctor.department,
      days: days.map((date) => {
        const ofDay = slots.filter((slot) => slot.doctorId === doctor.id && slot.date === date);
        return { free: ofDay.filter((slot) => slot.status === "free").length, busy: ofDay.filter((slot) => slot.status === "busy").length };
      }),
      appointments: appointments
        .filter((appointment) => appointment.doctorId === doctor.id)
        .map((appointment) => ({ reference: appointment.reference, date: appointment.date, time: appointment.time, patient: maskName(appointment.patient.name) })),
    }));
    const body: StaffSchedule = {
      ok: true,
      days,
      hospitalSystem: `${capability.software?.name ?? "FHIR server"} ${capability.software?.version ?? ""}`.trim(),
      doctors: weeks,
    };
    c.header("cache-control", "no-store");
    return c.json(body);
  } catch (error) {
    console.error("Staff schedule failed:", error);
    return c.json(failure("hospital_unavailable"), 503);
  }
});

// The chat behind a ticket, and the FHIR calls made during it. Fetched when staff open it.
staff.get("/tickets/:id/conversation", async (c) => {
  const id = c.req.param("id");
  if (!/^\d{1,9}$/.test(id)) return c.json(failure("invalid_request"), 400);
  const [messages, sessionId] = await Promise.all([readTicketConversation(c.env.DB, Number(id)), ticketSessionId(c.env.DB, Number(id))]);
  if (messages === null) return c.json(failure("not_found"), 404);
  const calls = sessionId ? await listSessionCalls(c.env.DB, sessionId) : [];
  const body: TicketConversationSuccess = { ok: true, messages, calls };
  return c.json(body);
});

// One FHIR call with its (already masked) request and response bodies.
staff.get("/calls/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^\d{1,9}$/.test(id)) return c.json(failure("invalid_request"), 400);
  const call = await readCall(c.env.DB, Number(id));
  if (!call) return c.json(failure("not_found"), 404);
  const body: FhirCallDetailSuccess = { ok: true, call };
  return c.json(body);
});

staff.post("/tickets/:id/resolve", async (c) => {
  if (!(await withinLimit(c.env, c.req.header("cf-connecting-ip")))) return c.json(failure("rate_limited", RETRY_SECONDS), 429);
  const id = c.req.param("id");
  if (!/^\d{1,9}$/.test(id)) return c.json(failure("invalid_request"), 400);
  const ticket = await resolveTicket(c.env.DB, Number(id), new Date().toISOString());
  if (!ticket) return c.json(failure("not_found"), 404);
  const body: ResolveTicketSuccess = { ok: true, ticket: toStaffTicket(ticket) };
  return c.json(body);
});

staff.post("/reset", async (c) => {
  if (!(await withinLimit(c.env, c.req.header("cf-connecting-ip")))) return c.json(failure("rate_limited", RETRY_SECONDS), 429);
  const now = new Date();
  // A global daily cap, counted like the chat's message budget (one atomic upsert).
  const count = await c.env.DB.prepare(
    "INSERT INTO usage_counters (day, key, count) VALUES (?, 'resets', 1) ON CONFLICT (day, key) DO UPDATE SET count = count + 1 RETURNING count",
  )
    .bind(riyadhToday(now))
    .first<{ count: number }>();
  if ((count?.count ?? 0) > RESETS_PER_DAY) return c.json(failure("reset_limit"), 429);

  try {
    const result = await resetDemo(c.env, now);
    const body: ResetDemoSuccess = { ok: true, today: result.today, hospitalSystem: result.hospitalSystem };
    return c.json(body);
  } catch (error) {
    console.error("Reset failed:", error);
    return c.json(failure("hospital_unavailable"), 503);
  }
});

/**
 * Reuses the chat's burst limiter with its own key per visitor ("staff:<ip>"), so clicking
 * Reset doesn't use up chat messages, and the other way round.
 */
async function withinLimit(env: Env, ip: string | undefined): Promise<boolean> {
  const { success } = await env.CHAT_RATE_LIMITER.limit({ key: `staff:${ip ?? "local"}` });
  return success;
}

function failure(error: StaffFailure["error"], retryAfterSeconds?: number): StaffFailure {
  return retryAfterSeconds ? { ok: false, error, retryAfterSeconds } : { ok: false, error };
}

export function toStaffTicket({ sessionId, phone, ...ticket }: Ticket): StaffTicket {
  return {
    ...ticket,
    summaryEn: maskPhonesInText(ticket.summaryEn),
    summaryAr: maskPhonesInText(ticket.summaryAr),
    phone: phone === null ? null : maskPhone(phone),
    chat: chatTag(sessionId),
  };
}
