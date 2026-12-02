import { useEffect, useState } from "react";
import type { StaffFhirCall, StaffTicket, TranscriptMessage } from "../../../shared/api-types.ts";
import type { Urgency } from "../../../shared/types.ts";
import type { StaffClientError } from "../../api/staff-client.ts";
import { fetchConversation, resolveTicket } from "../../api/staff-client.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useStrings, useUiStore } from "../../store/ui-store.ts";
import { CallLog } from "./CallLog.tsx";

const URGENCY_STYLE: Record<Urgency, string> = {
  high: "border-red-300 dark:border-red-800 text-red-800 dark:text-red-300",
  normal: "border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300",
  low: "border-neutral-300 text-neutral-600",
};

interface Props {
  tickets: StaffTicket[];
  isNew: (id: number) => boolean;
  onChanged: () => void;
  onError: (error: StaffClientError) => void;
}

export function TicketList({ tickets, isNew, onChanged, onError }: Props) {
  const t = useStrings();
  if (tickets.length === 0) return <p className="py-10 text-center text-neutral-500">{t.staff.tickets.empty}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {tickets.map((ticket) => (
        <TicketCard key={ticket.id} ticket={ticket} isNew={isNew(ticket.id)} onChanged={onChanged} onError={onError} />
      ))}
    </ul>
  );
}

function TicketCard({ ticket, isNew, onChanged, onError }: { ticket: StaffTicket; isNew: boolean } & Omit<Props, "tickets" | "isNew">) {
  const t = useStrings();
  const language = useUiStore((state) => state.language);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  // The summary in the UI's language first, the other one under it: staff may read either.
  const [main, other] = language === "ar" ? [ticket.summaryAr, ticket.summaryEn] : [ticket.summaryEn, ticket.summaryAr];

  async function resolve() {
    setSaving(true);
    const result = await resolveTicket(ticket.id);
    setSaving(false);
    if (!result.ok) return onError(result.error);
    onChanged();
  }

  return (
    <li
      className={`rounded-lg border bg-surface px-5 py-4 transition-[opacity,translate] duration-300 ease-out starting:translate-y-1 starting:opacity-0 ${ticket.status === "open" ? "border-neutral-200" : "border-neutral-200 opacity-70"}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-neutral-900">#{ticket.id}</span>
        <span className="font-medium">{t.staff.tickets.reasons[ticket.reason]}</span>
        <span className={`rounded-sm border px-1.5 text-xs leading-5 font-medium ${URGENCY_STYLE[ticket.urgency]}`}>{t.ticket.urgency[ticket.urgency]}</span>
        {isNew && <span className="rounded-sm bg-brand-700 px-1.5 text-xs leading-5 font-medium text-white dark:bg-brand-600">{t.staff.tickets.isNew}</span>}
        <span className="ms-auto text-xs text-neutral-500 tabular-nums">{formatDateTime(ticket.createdAt, language)}</span>
      </div>
      <p dir="auto" className="mt-2 text-start text-neutral-800">
        {main}
      </p>
      {other !== main && (
        <p dir="auto" className="mt-1 text-start text-sm text-neutral-500">
          {other}
        </p>
      )}
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
        {ticket.chat && <span>{t.staff.tickets.chat(ticket.chat)}</span>}
        {ticket.phone && (
          <span>
            {t.staff.tickets.phone}: <bdi dir="ltr">{ticket.phone}</bdi>
          </span>
        )}
        {ticket.appointmentReference && (
          <span>
            {t.staff.tickets.reference}: <bdi className="font-mono">{ticket.appointmentReference}</bdi>
          </span>
        )}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {ticket.status === "open" ? (
          <button
            type="button"
            onClick={() => void resolve()}
            disabled={saving}
            className="press rounded-md bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-60 dark:bg-brand-600 dark:hover:bg-brand-500"
          >
            {saving ? t.staff.tickets.saving : t.staff.tickets.resolve}
          </button>
        ) : (
          ticket.resolvedAt && <span className="text-sm text-neutral-500">{t.staff.tickets.resolvedAt(formatDateTime(ticket.resolvedAt, language))}</span>
        )}
        {ticket.chat && (
          <button type="button" onClick={() => setOpen(!open)} className="text-sm font-medium text-brand-700 dark:text-brand-300 underline-offset-2 hover:underline">
            {open ? t.staff.tickets.hideConversation : t.staff.tickets.showConversation}
          </button>
        )}
      </div>
      {open && <Conversation ticketId={ticket.id} />}
    </li>
  );
}

/** The chat behind a ticket and the FHIR calls made during it, loaded when opened. */
function Conversation({ ticketId }: { ticketId: number }) {
  const t = useStrings();
  const [data, setData] = useState<{ messages: TranscriptMessage[]; calls: StaffFhirCall[] } | "loading" | "error">("loading");

  useEffect(() => {
    let current = true; // ignore a late answer after the panel was closed
    void fetchConversation(ticketId).then((result) => {
      if (current) setData(result.ok ? { messages: result.messages, calls: result.calls } : "error");
    });
    return () => {
      current = false;
    };
  }, [ticketId]);

  if (data === "loading") return <p className="mt-3 text-sm text-neutral-500">{t.staff.tickets.loadingConversation}</p>;
  if (data === "error" || data.messages.length === 0) return <p className="mt-3 text-sm text-neutral-500">{t.staff.tickets.emptyConversation}</p>;

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-neutral-200 pt-3">
      <ol className="flex flex-col gap-2">
        {data.messages.map((message, index) => (
          <li key={index} className={`rounded-md border-s-2 px-3 py-2 text-sm ${message.role === "patient" ? "border-brand-600 bg-brand-50 dark:bg-brand-950/40" : "border-neutral-300 bg-neutral-50"}`}>
            <p className="text-xs font-medium text-neutral-500">{message.role === "patient" ? t.staff.tickets.patient : t.staff.tickets.assistant}</p>
            <p dir="auto" className="text-start whitespace-pre-wrap text-neutral-800">
              {message.text}
            </p>
            {message.tools.length > 0 && (
              <p className="mt-1 text-xs text-neutral-500">
                {t.staff.tickets.used} <span dir="ltr" className="font-mono">{message.tools.join(", ")}</span>
              </p>
            )}
          </li>
        ))}
      </ol>
      {data.calls.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-medium text-neutral-700">{t.staff.tickets.callsInChat}</h4>
          <CallLog calls={data.calls} showChat={false} />
        </div>
      )}
    </div>
  );
}
