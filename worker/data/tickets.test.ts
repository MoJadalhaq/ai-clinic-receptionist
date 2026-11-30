import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { D1TicketStore, MemoryTicketStore } from "./tickets.ts";
import type { NewTicket, TicketStore } from "./tickets.ts";

const ticket: NewTicket = {
  sessionId: "session-1",
  reason: "emergency",
  urgency: "high",
  summaryEn: "Possible emergency: chest pain.",
  summaryAr: "حالة طارئة محتملة: ألم في الصدر.",
  patientName: null,
  phone: "+966500000123",
  appointmentReference: null,
  notes: null,
  language: "ar",
  createdAt: "2026-12-08T07:00:00.000Z",
};

// Both stores must behave the same way.
for (const [name, create] of [
  ["D1TicketStore", () => new D1TicketStore(env.DB)],
  ["MemoryTicketStore", () => new MemoryTicketStore()],
] as [string, () => TicketStore][]) {
  describe(name, () => {
    it("stores a ticket as open and returns it with its new id", async () => {
      const created = await create().createTicket(ticket);
      expect(created).toEqual({ ...ticket, id: created.id, status: "open", resolvedAt: null });
      expect(created.id).toBeGreaterThan(0);
    });

    it("keeps the Arabic summary and an empty patient intact", async () => {
      const created = await create().createTicket({ ...ticket, phone: null, sessionId: null });
      expect(created).toMatchObject({ summaryAr: "حالة طارئة محتملة: ألم في الصدر.", phone: null, sessionId: null });
    });
  });
}
