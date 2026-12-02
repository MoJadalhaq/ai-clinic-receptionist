import type { StaffSchedule } from "../../../shared/api-types.ts";
import { formatDate, formatDayHeader } from "../../lib/format.ts";
import { useStrings, useUiStore } from "../../store/ui-store.ts";

/** A cell's colour says how full the doctor is that day. */
function cellStyle(free: number, total: number): string {
  if (total === 0) return "text-neutral-400";
  if (free === 0) return "bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300";
  if (free / total < 0.25) return "bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300";
  return "bg-neutral-50 text-neutral-900";
}

/**
 * The week as the hospital system sees it: free and booked slots per doctor and day, then each
 * doctor's appointments. Everything here comes live from FHIR (HAPI or the Demo HIS), not from the
 * receptionist's own database: the hospital system is the source of truth.
 */
export function ScheduleView({ schedule }: { schedule: StaffSchedule }) {
  const t = useStrings();
  const language = useUiStore((state) => state.language);
  const fridays = schedule.days.map((date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 5);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-neutral-600">
        {t.staff.schedule.hospital(schedule.hospitalSystem)}. {t.staff.schedule.caption}
      </p>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-surface">
        <table className="w-full min-w-[40rem] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500">
              <th className="px-3 py-2 text-start font-medium">{t.staff.schedule.doctor}</th>
              {schedule.days.map((date) => {
                const header = formatDayHeader(date, language);
                return (
                  <th key={date} className="px-1 py-2 text-center font-medium">
                    <span className="block">{header.weekday}</span>
                    <span className="block text-neutral-700">{header.day}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {schedule.doctors.map((doctor) => (
              <tr key={doctor.id} className="border-b border-neutral-100 last:border-0">
                <th scope="row" className="px-3 py-2 text-start font-normal">
                  <span className="block font-medium text-neutral-800">{language === "ar" ? doctor.nameAr : doctor.nameEn}</span>
                </th>
                {doctor.days.map((day, index) => {
                  const total = day.free + day.busy;
                  return (
                    <td key={schedule.days[index]} className="px-1 py-1.5 text-center">
                      <span
                        title={total > 0 ? t.staff.schedule.free(day.free, total) : undefined}
                        className={`inline-block min-w-14 rounded-sm px-1.5 py-1 text-xs ${total > 0 ? "font-mono" : ""} ${cellStyle(day.free, total)}`}
                      >
                        {total > 0 ? `${day.free}/${total}` : fridays[index] ? t.staff.schedule.closed : t.staff.schedule.off}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <h3 className="mb-2 font-medium text-neutral-800">{t.staff.schedule.appointments}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {schedule.doctors.map((doctor) => (
            <details key={doctor.id} className="rounded-lg border border-neutral-200 bg-surface p-3 text-sm">
              <summary className="cursor-pointer font-medium text-neutral-800">
                {language === "ar" ? doctor.nameAr : doctor.nameEn} <span className="text-neutral-500 tabular-nums">({doctor.appointments.length})</span>
              </summary>
              {doctor.appointments.length === 0 ? (
                <p className="mt-2 text-neutral-500">{t.staff.schedule.noAppointments}</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-1 tabular-nums">
                  {doctor.appointments.map((appointment) => (
                    <li key={appointment.reference} className="flex flex-wrap gap-x-2 text-neutral-700">
                      <span>{formatDate(appointment.date, language)}</span>
                      <bdi dir="ltr">{appointment.time}</bdi>
                      <bdi className="font-mono text-xs leading-5">{appointment.reference}</bdi>
                      <bdi className="text-neutral-500">{appointment.patient}</bdi>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}
