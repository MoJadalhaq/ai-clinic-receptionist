import type { AppointmentCard as Appointment, ChatEvent, TicketCard as Ticket } from "../../shared/api-types.ts";
import type { Urgency } from "../../shared/types.ts";
import { formatDate } from "../lib/format.ts";
import { useStrings, useUiStore } from "../store/ui-store.ts";

export function EventCard({ event }: { event: ChatEvent }) {
  if (event.type === "ticket_created") return <TicketCard ticket={event.ticket} />;
  return <AppointmentCard appointment={event.appointment} kind={event.type} />;
}

type AppointmentEvent = Exclude<ChatEvent["type"], "ticket_created">;

/** The appointment as the hospital system now holds it: built from the tool's result, never from the model's words. */
function AppointmentCard({ appointment, kind }: { appointment: Appointment; kind: AppointmentEvent }) {
  const t = useStrings();
  const language = useUiStore((state) => state.language);
  const cancelled = kind === "appointment_cancelled";
  const title = { appointment_booked: t.appointment.booked, appointment_cancelled: t.appointment.cancelled, appointment_rescheduled: t.appointment.rescheduled }[kind];
  const doctor = language === "ar" ? appointment.doctor_name_ar : appointment.doctor_name_en;
  const department = language === "ar" ? appointment.department_ar : appointment.department_en;

  return (
    <section
      className={`w-full max-w-sm self-start rounded-2xl border p-4 text-slate-800 origin-top tabular-nums transition-[opacity,scale] duration-300 ease-out starting:scale-[0.96] starting:opacity-0 ${
        cancelled
          ? "border-slate-300 bg-slate-100"
          : "border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50"
      }`}
    >
      <h2 className={`text-sm font-semibold ${cancelled ? "text-slate-600" : "text-teal-800 dark:text-teal-200"}`}>
        {cancelled ? "✕" : "✓"} {title}
      </h2>
      <p className="mt-2 text-xs text-slate-500">{t.appointment.reference}</p>
      <p
        dir="ltr"
        className={`text-start font-mono text-2xl font-semibold tracking-wider ${cancelled ? "text-slate-500 line-through" : "text-slate-900"}`}
      >
        {appointment.reference}
      </p>
      <p className="mt-2 font-medium">{doctor}</p>
      <p className="text-sm text-slate-600">{department}</p>
      <p className="mt-1 text-sm">
        {formatDate(appointment.date, language)} ·{" "}
        <bdi dir="ltr">
          {appointment.time}–{appointment.end_time}
        </bdi>
      </p>
      <p className="mt-2 text-sm text-slate-600">
        {t.appointment.patient}: <bdi>{appointment.patient_name}</bdi>
        {appointment.reason && (
          <>
            <br />
            {t.appointment.reason}: <bdi>{appointment.reason}</bdi>
          </>
        )}
      </p>
      <p className={`mt-3 border-t pt-2 text-xs text-slate-600 ${cancelled ? "border-slate-300" : "border-teal-200 dark:border-teal-800"}`}>
        {cancelled ? t.appointment.cancelledNote : t.appointment.arriveEarly}
      </p>
    </section>
  );
}

const URGENCY_STYLE: Record<Urgency, string> = {
  high: "bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200",
  normal: "bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200",
  low: "bg-slate-200 text-slate-700",
};

function TicketCard({ ticket }: { ticket: Ticket }) {
  const t = useStrings();
  const urgency = (ticket.urgency in URGENCY_STYLE ? ticket.urgency : "normal") as Urgency;
  const emergency = ticket.reason === "emergency";

  return (
    <section
      className={`w-full max-w-sm self-start rounded-2xl border p-4 text-slate-800 origin-top tabular-nums transition-[opacity,scale] duration-300 ease-out starting:scale-[0.96] starting:opacity-0 ${
        emergency ? "border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40" : "border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40"
      }`}
    >
      <h2 className={`text-sm font-semibold ${emergency ? "text-red-800 dark:text-red-200" : "text-amber-900 dark:text-amber-200"}`}>
        ↗ {emergency ? t.ticket.emergencyTitle : t.ticket.title}
      </h2>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{t.ticket.number(ticket.id)}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${URGENCY_STYLE[urgency]}`}>{t.ticket.urgency[urgency]}</span>
      </div>
      <p className="mt-2 text-xs text-slate-600">{emergency ? t.ticket.emergencyNote : t.ticket.note}</p>
    </section>
  );
}
