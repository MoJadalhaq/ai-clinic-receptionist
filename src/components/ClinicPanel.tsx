import type { ReactNode } from "react";
import { DEPARTMENTS } from "../../seed/clinic.ts";
import { shiftRange } from "../lib/format.ts";
import { useStrings, useUiStore } from "../store/ui-store.ts";
import { AboutButton } from "./AboutDialog.tsx";
import { Credit } from "./Credit.tsx";

/**
 * The facts a patient looks for before typing anything: when the clinic is open, which departments it
 * has, and what to do in an emergency. Beside the chat on wide screens, closable (the choice is
 * remembered); on phones the welcome screen carries the short version. What the receptionist can do
 * is the welcome screen's heading, so it isn't repeated here.
 */
export function ClinicPanel() {
  const t = useStrings();
  const language = useUiStore((state) => state.language);
  const open = useUiStore((state) => state.panelOpen);
  const togglePanel = useUiStore((state) => state.togglePanel);
  if (!open) return null;

  return (
    <aside
      id="clinic-panel"
      aria-label={t.panel.label}
      className="hidden w-80 shrink-0 overflow-y-auto border-e border-sage bg-sage-soft [scrollbar-width:thin] lg:block"
    >
      <div className="flex items-center justify-between gap-2 border-b border-sage py-2 ps-6 pe-3">
        <h2 className="text-sm font-medium text-neutral-900">{t.panel.label}</h2>
        <button
          type="button"
          onClick={togglePanel}
          aria-controls="clinic-panel"
          aria-label={t.panel.hide}
          title={t.panel.hide}
          className="press flex size-8 items-center justify-center rounded-md text-neutral-600 hover:bg-sage hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          <svg viewBox="0 0 24 24" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="flex flex-col gap-6 px-6 py-5 text-sm">
        <Section title={t.panel.hoursTitle}>
          <p className="text-neutral-900">{t.panel.days}</p>
          <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-y-1 tabular-nums">
            <dt className="text-neutral-600">{t.panel.morning}</dt>
            <dd dir="ltr" className="text-end text-neutral-900 rtl:text-start">{shiftRange("morning")}</dd>
            <dt className="text-neutral-600">{t.panel.evening}</dt>
            <dd dir="ltr" className="text-end text-neutral-900 rtl:text-start">{shiftRange("evening")}</dd>
            <dt className="text-neutral-600">{t.panel.friday}</dt>
            <dd className="text-end text-neutral-900">{t.panel.closed}</dd>
          </dl>
        </Section>

        <Section title={t.panel.departmentsTitle}>
          <ul className="flex flex-col gap-1">
            {DEPARTMENTS.map((department) => (
              <li key={department.code} className="flex items-baseline justify-between gap-3">
                <span className="text-neutral-900">{language === "ar" ? department.nameAr : department.nameEn}</span>
                <span className="shrink-0 text-xs text-neutral-600 tabular-nums">{t.panel.minutes(department.appointmentMinutes)}</span>
              </li>
            ))}
          </ul>
        </Section>

        <p className="rounded-md border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 leading-relaxed text-red-900 dark:text-red-200">
          <span className="font-semibold">{t.panel.emergencyTitle}:</span> {t.panel.emergency}
        </p>

        <div className="flex flex-col gap-1 border-t border-sage pt-4 text-neutral-600">
          <AboutButton className="w-fit" />
          <Credit />
        </div>
      </div>
    </aside>
  );
}

/**
 * Brings the closed panel back. Only on wide screens (the panel never shows on phones), and only
 * while it's closed: when it's open, its own close button is right there.
 */
export function ClinicPanelButton() {
  const t = useStrings();
  const open = useUiStore((state) => state.panelOpen);
  const togglePanel = useUiStore((state) => state.togglePanel);
  if (open) return null;

  return (
    <button
      type="button"
      onClick={togglePanel}
      aria-controls="clinic-panel"
      aria-expanded={false}
      className="press hidden h-9 shrink-0 items-center gap-2 rounded-md px-2.5 text-sm font-medium text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-brand-600 lg:flex"
    >
      {/* A window with its side column: the panel. Mirrored in Arabic, where the panel is on the right. */}
      <svg viewBox="0 0 24 24" className="size-4.5 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M9 4v16" />
      </svg>
      {t.panel.show}
    </button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium text-neutral-600">{title}</h3>
      {children}
    </section>
  );
}
