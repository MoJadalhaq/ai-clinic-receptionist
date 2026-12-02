import type { ReactNode } from "react";
import type { AppointmentCard as Appointment, ChatEvent, TicketCard as Ticket } from "../../shared/api-types.ts";
import type { Urgency } from "../../shared/types.ts";
import { formatDate } from "../lib/format.ts";
import { useStrings, useUiStore } from "../store/ui-store.ts";

export function EventCard({ event }: { event: ChatEvent }) {
  if (event.type === "ticket_created") return <TicketCard ticket={event.ticket} />;
  return <AppointmentCard appointment={event.appointment} kind={event.type} />;
}

type AppointmentEvent = Exclude<ChatEvent["type"], "ticket_created">;

/**
 * A card that arrives with a reply: grows in from 96% at the top edge (it hangs under the message),
 * 250ms, never from nothing. Same frame for appointments and tickets, so they read as one family.
 */
function Card({ status, statusClass, aside, children, footer }: { status: string; statusClass: string; aside: ReactNode; children: ReactNode; footer: string }) {
  return (
    <section className="w-full max-w-md origin-top self-start overflow-hidden rounded-lg border border-neutral-200 bg-surface text-sm text-neutral-900 tabular-nums transition-[opacity,scale] duration-250 ease-out starting:scale-[0.96] starting:opacity-0">
      <header className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-2.5">
        <h2 className={`flex items-center gap-2 font-medium ${statusClass}`}>
          <span aria-hidden="true" className="size-2 rounded-full bg-current" />
          {status}
        </h2>
        {aside}
      </header>
      {children}
      <p className="border-t border-neutral-200 bg-neutral-50 px-4 py-2.5 text-xs leading-relaxed text-neutral-600">{footer}</p>
    </section>
  );
}

/** Label and value rows, labels in one column so the values line up. */
function Rows({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 px-4 py-3">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-neutral-500">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The appointment as the hospital system now holds it: built from the tool's result, never from the model's words. */
function AppointmentCard({ appointment, kind }: { appointment: Appointment; kind: AppointmentEvent }) {
  const t = useStrings();
  const language = useUiStore((state) => state.language);
  const cancelled = kind === "appointment_cancelled";
  const status = { appointment_booked: t.appointment.booked, appointment_cancelled: t.appointment.cancelled, appointment_rescheduled: t.appointment.rescheduled }[kind];
  const rows: [string, ReactNode][] = [
    [t.appointment.doctor, language === "ar" ? appointment.doctor_name_ar : appointment.doctor_name_en],
    [t.appointment.department, language === "ar" ? appointment.department_ar : appointment.department_en],
    [t.appointment.date, formatDate(appointment.date, language)],
    [
      t.appointment.time,
      <bdi key="time" dir="ltr">
        {appointment.time}–{appointment.end_time}
      </bdi>,
    ],
    [t.appointment.patient, <bdi key="patient">{appointment.patient_name}</bdi>],
  ];
  if (appointment.reason) rows.push([t.appointment.reason, <bdi key="reason">{appointment.reason}</bdi>]);

  return (
    <Card
      status={status}
      statusClass={cancelled ? "text-neutral-500" : "text-emerald-700 dark:text-emerald-400"}
      aside={
        <p className="flex items-baseline gap-2">
          <span className="text-xs text-neutral-500">{t.appointment.reference}</span>
          <span dir="ltr" className={`font-mono text-base font-semibold tracking-wide ${cancelled ? "text-neutral-500 line-through" : "text-neutral-900"}`}>
            {appointment.reference}
          </span>
        </p>
      }
      footer={cancelled ? t.appointment.cancelledNote : t.appointment.arriveEarly}
    >
      <Rows rows={rows} />
    </Card>
  );
}

const URGENCY_STYLE: Record<Urgency, string> = {
  high: "text-red-700 dark:text-red-300",
  normal: "text-amber-800 dark:text-amber-300",
  low: "text-neutral-600",
};

function TicketCard({ ticket }: { ticket: Ticket }) {
  const t = useStrings();
  const urgency = (ticket.urgency in URGENCY_STYLE ? ticket.urgency : "normal") as Urgency;
  const emergency = ticket.reason === "emergency";

  return (
    <Card
      status={emergency ? t.ticket.emergencyTitle : t.ticket.title}
      statusClass={emergency ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300"}
      aside={<span className="font-medium text-neutral-900">{t.ticket.number(ticket.id)}</span>}
      footer={emergency ? t.ticket.emergencyNote : t.ticket.note}
    >
      <p className={`px-4 py-3 font-medium ${URGENCY_STYLE[urgency]}`}>{t.ticket.urgency[urgency]}</p>
    </Card>
  );
}
