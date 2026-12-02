import type { ReactNode } from "react";
import { DEPARTMENTS } from "../../seed/clinic.ts";
import { shiftRange } from "../lib/format.ts";
import { useStrings, useUiStore } from "../store/ui-store.ts";
import { AboutButton } from "./AboutDialog.tsx";
import { Credit } from "./Credit.tsx";

/**
 * The facts a patient looks for before typing anything: when the clinic is open, which departments it
 * has, what the receptionist can and can't do, and what to do in an emergency. Beside the chat on wide
 * screens; on phones the welcome screen carries the short version.
 */
export function ClinicPanel() {
  const t = useStrings();
  const language = useUiStore((state) => state.language);

  return (
    <aside
      aria-label={t.panel.label}
      className="hidden w-80 shrink-0 overflow-y-auto border-e border-neutral-200 bg-surface [scrollbar-width:thin] lg:block"
    >
      <div className="flex flex-col gap-6 px-6 py-5 text-sm">
        <Section title={t.panel.hoursTitle}>
          <p className="text-neutral-900">{t.panel.days}</p>
          <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-y-1 tabular-nums">
            <dt className="text-neutral-500">{t.panel.morning}</dt>
            <dd dir="ltr" className="text-end text-neutral-900 rtl:text-start">{shiftRange("morning")}</dd>
            <dt className="text-neutral-500">{t.panel.evening}</dt>
            <dd dir="ltr" className="text-end text-neutral-900 rtl:text-start">{shiftRange("evening")}</dd>
            <dt className="text-neutral-500">{t.panel.friday}</dt>
            <dd className="text-end text-neutral-900">{t.panel.closed}</dd>
          </dl>
        </Section>

        <Section title={t.panel.departmentsTitle}>
          <ul className="flex flex-col gap-1">
            {DEPARTMENTS.map((department) => (
              <li key={department.code} className="flex items-baseline justify-between gap-3">
                <span className="text-neutral-900">{language === "ar" ? department.nameAr : department.nameEn}</span>
                <span className="shrink-0 text-xs text-neutral-500 tabular-nums">{t.panel.minutes(department.appointmentMinutes)}</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t.panel.canTitle}>
          <ul className="flex flex-col gap-1 text-neutral-900">
            {t.panel.can.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden="true" className="mt-2 size-1 shrink-0 rounded-full bg-neutral-400" />
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-neutral-500">{t.panel.cannot}</p>
        </Section>

        <p className="rounded-md border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 leading-relaxed text-red-900 dark:text-red-200">
          <span className="font-semibold">{t.panel.emergencyTitle}:</span> {t.panel.emergency}
        </p>

        <div className="flex flex-col gap-1 border-t border-neutral-200 pt-4 text-neutral-500">
          <AboutButton className="w-fit" />
          <Credit />
        </div>
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-xs font-medium text-neutral-500">{title}</h2>
      {children}
    </section>
  );
}
