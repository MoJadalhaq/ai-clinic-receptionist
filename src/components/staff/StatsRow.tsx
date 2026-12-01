import type { StaffOverview } from "../../../shared/api-types.ts";
import { useStrings } from "../../store/ui-store.ts";

/** Today's key numbers. Numbers people read don't animate: they just update. */
export function StatsRow({ overview }: { overview: StaffOverview }) {
  const t = useStrings();
  const open = overview.tickets.filter((ticket) => ticket.status === "open");
  const urgent = open.filter((ticket) => ticket.urgency === "high").length;
  const fhir = overview.fhirToday;

  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label={t.staff.stats.openTickets} value={String(open.length)} note={urgent > 0 ? t.staff.stats.highPriority(urgent) : undefined} alert={urgent > 0} />
      <Stat label={t.staff.stats.messagesToday} value={String(overview.messagesToday)} />
      <Stat label={t.staff.stats.fhirCalls} value={String(fhir.calls)} note={fhir.errors > 0 ? t.staff.stats.errors(fhir.errors) : undefined} alert={fhir.errors > 0} />
      <Stat
        label={t.staff.stats.bookings}
        value={String(fhir.bookings)}
        note={`${t.staff.stats.medianCall}: ${fhir.medianMs === null ? t.staff.stats.none : `${fhir.medianMs} ms`} · ${t.staff.stats.medianBooking(fhir.medianBookingMs)}`}
      />
    </dl>
  );
}

function Stat({ label, value, note, alert }: { label: string; value: string; note?: string; alert?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-surface p-3">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{value}</dd>
      {note && <dd className={`mt-0.5 text-xs ${alert ? "text-red-700 dark:text-red-300" : "text-slate-500"}`}>{note}</dd>}
    </div>
  );
}
