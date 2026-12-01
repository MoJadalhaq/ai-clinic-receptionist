import type {
  FhirCallDetailSuccess,
  ResetDemoSuccess,
  ResolveTicketSuccess,
  StaffErrorCode,
  StaffOverview,
  StaffSchedule,
  TicketConversationSuccess,
} from "../../shared/api-types.ts";

export type StaffClientError = StaffErrorCode | "network_error";

type Result<T> = T | { ok: false; error: StaffClientError; retryAfterSeconds?: number };

/** Same rule as the chat client: never throws, every failure becomes an error code the page can explain. */
async function request<T extends { ok: true }>(path: string, init?: RequestInit): Promise<Result<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    return { ok: false, error: "network_error" };
  }
  const body: unknown = await response.json().catch(() => null);
  if (typeof body === "object" && body !== null && "ok" in body) return body as Result<T>;
  return { ok: false, error: "internal_error" };
}

export const fetchOverview = () => request<StaffOverview>("/api/staff/overview", { cache: "no-store" });
export const fetchSchedule = () => request<StaffSchedule>("/api/staff/schedule", { cache: "no-store" });
export const fetchConversation = (ticketId: number) => request<TicketConversationSuccess>(`/api/staff/tickets/${ticketId}/conversation`);
export const fetchCall = (callId: number) => request<FhirCallDetailSuccess>(`/api/staff/calls/${callId}`);
export const resolveTicket = (id: number) => request<ResolveTicketSuccess>(`/api/staff/tickets/${id}/resolve`, { method: "POST" });
export const resetDemoData = () => request<ResetDemoSuccess>("/api/staff/reset", { method: "POST" });
