import type { StaffOverview } from "../../../shared/api-types.ts";
import { useStrings } from "../../store/ui-store.ts";

/**
 * Today's key numbers, as one strip with hairline dividers (the 1px gaps show the border colour
 * behind the cells), so they read as one set rather than four floating cards.
 * Numbers people read don't animate: they just update.
 */
export function StatsRow({ overview }: { overview: StaffOverview }) {
  const t = useStrings();
  const open = overview.tickets.filter((ticket) => ticket.status === "open");
  const urgent = open.filter((ticket) => ticket.urgency === "high").length;
  const fhir = overview.fhirToday;

  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-neutral-200 bg-neutral-200 sm:grid-cols-4">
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
    <div className="bg-surface px-4 py-3.5">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums">{value}</dd>
      {note && <dd className={`mt-0.5 text-xs leading-relaxed ${alert ? "text-red-700 dark:text-red-300" : "text-neutral-500"}`}>{note}</dd>}
    </div>
  );
}
