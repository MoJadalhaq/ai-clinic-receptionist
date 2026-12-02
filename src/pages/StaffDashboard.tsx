import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { StaffOverview, StaffSchedule } from "../../shared/api-types.ts";
import type { StaffClientError } from "../api/staff-client.ts";
import { fetchOverview, fetchSchedule, resetDemoData } from "../api/staff-client.ts";
import { AboutButton } from "../components/AboutDialog.tsx";
import { Credit } from "../components/Credit.tsx";
import { Header } from "../components/Header.tsx";
import { CallLog } from "../components/staff/CallLog.tsx";
import { ScheduleView } from "../components/staff/ScheduleView.tsx";
import { StatsRow } from "../components/staff/StatsRow.tsx";
import { TicketList } from "../components/staff/TicketList.tsx";
import { useStrings } from "../store/ui-store.ts";

/** The receptionist's own data (tickets, the log) comes from its D1: cheap, so every 5 seconds. */
const OVERVIEW_POLL_MS = 5000;
/** The week comes from the hospital system over FHIR: a few calls and ~1,100 slots, so once a minute. */
const SCHEDULE_POLL_MS = 60_000;
/**
 * After this long without a click, key or scroll, polling stops until someone is back. One overview
 * poll read 480 D1 rows on a busy day (measured), so a dashboard left open on a screen would use up
 * the Free plan's 5 million rows a day in about 11 hours.
 */
const IDLE_AFTER_MS = 10 * 60_000;

type Tab = "tickets" | "schedule" | "log";

export function StaffDashboard() {
  const t = useStrings();
  const idle = useIdle(IDLE_AFTER_MS);
  const overview = usePolling<StaffOverview>(fetchOverview, OVERVIEW_POLL_MS, idle);
  const schedule = usePolling<StaffSchedule>(fetchSchedule, SCHEDULE_POLL_MS, idle);
  const [tab, setTab] = useState<Tab>("tickets");
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [resetting, setResetting] = useState(false);
  const firstTicketIds = useRef<Set<number> | null>(null);

  // Tickets that arrive after the page was opened are marked "New".
  if (overview.data && firstTicketIds.current === null) firstTicketIds.current = new Set(overview.data.tickets.map((ticket) => ticket.id));
  const isNew = (id: number) => firstTicketIds.current !== null && !firstTicketIds.current.has(id);

  async function handleReset() {
    if (!window.confirm(t.staff.confirmReset)) return;
    setResetting(true);
    const result = await resetDemoData();
    setResetting(false);
    if (!result.ok) return setNotice({ text: t.staff.errors[result.error], error: true });
    setNotice({ text: result.hospitalSystem === "rebuilt" ? t.staff.resetDone : t.staff.resetHapi, error: false });
    firstTicketIds.current = null;
    await Promise.all([overview.refresh(), schedule.refresh()]);
  }

  const showError = (error: StaffClientError) => setNotice({ text: t.staff.errors[error], error: true });
  const openTickets = overview.data?.tickets.filter((ticket) => ticket.status === "open").length ?? 0;

  return (
    <div className="min-h-dvh bg-neutral-50">
      <Header page="staff" />

      <main className="mx-auto max-w-6xl px-4 py-6 tabular-nums lg:px-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h2 className="text-xl font-semibold tracking-tight text-neutral-900">{t.staff.label}</h2>
          <p className={`flex items-center gap-1.5 text-xs ${overview.offline ? "text-red-700 dark:text-red-300" : "text-neutral-500"}`} aria-live="polite">
            <span aria-hidden="true" className={`size-2 rounded-full ${overview.offline ? "bg-red-500" : idle ? "bg-neutral-400" : "bg-emerald-500"}`} />
            {overview.offline ? t.staff.offline : idle ? t.staff.paused : t.staff.live}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-sm text-amber-950 dark:text-amber-100">
          <p className="min-w-0 flex-1 basis-72 leading-relaxed">
            {t.staff.demoNotice} <AboutButton />
          </p>
          <button
            type="button"
            onClick={() => void handleReset()}
            disabled={resetting}
            className="press shrink-0 rounded-md border border-amber-300 dark:border-amber-800 bg-surface px-3 py-1.5 font-medium hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-60"
          >
            {resetting ? t.staff.resetting : t.staff.reset}
          </button>
        </div>

        {notice && (
          <p role="status" className={`mt-3 text-sm ${notice.error ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-400"}`}>
            {notice.text}
          </p>
        )}

        {overview.data && (
          <div className="mt-6">
            <StatsRow overview={overview.data} />
          </div>
        )}

        {/* No overflow-x-auto here: it would also clip vertically and hide the active tab's underline. Three tabs fit on any phone. */}
        <div role="tablist" className="mt-8 flex gap-6 border-b border-neutral-200">
          <TabButton active={tab === "tickets"} onClick={() => setTab("tickets")}>
            {t.staff.tabs.tickets}
            {openTickets > 0 && <span className="ms-2 rounded-sm bg-red-600 px-1.5 text-xs font-medium text-white tabular-nums">{openTickets}</span>}
          </TabButton>
          <TabButton active={tab === "schedule"} onClick={() => setTab("schedule")}>
            {t.staff.tabs.schedule}
          </TabButton>
          <TabButton active={tab === "log"} onClick={() => setTab("log")}>
            {t.staff.tabs.log}
          </TabButton>
        </div>

        <section className="mt-5">
          {tab === "tickets" &&
            (overview.data ? (
              <TicketList tickets={overview.data.tickets} isNew={isNew} onChanged={() => void overview.refresh()} onError={showError} />
            ) : (
              <Loading />
            ))}
          {tab === "schedule" &&
            (schedule.data ? (
              <ScheduleView schedule={schedule.data} />
            ) : schedule.error ? (
              <p className="py-10 text-center text-red-700 dark:text-red-300">{t.staff.errors[schedule.error]}</p>
            ) : (
              <Loading />
            ))}
          {tab === "log" &&
            (overview.data ? (
              <>
                <p className="mb-3 text-sm text-neutral-600">{t.staff.log.caption}</p>
                <CallLog calls={overview.data.calls} />
              </>
            ) : (
              <Loading />
            ))}
        </section>

        <Credit className="mt-10 text-center text-xs text-neutral-500" />
      </main>
    </div>
  );
}

function Loading() {
  const t = useStrings();
  return <p className="py-10 text-center text-neutral-500">{t.staff.loading}</p>;
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`-mb-px flex shrink-0 items-center border-b-2 pb-2.5 text-sm font-medium transition-colors ${
        active ? "border-brand-700 text-neutral-900 dark:border-brand-400" : "border-transparent text-neutral-500 hover:text-neutral-900"
      }`}
    >
      {children}
    </button>
  );
}

/** True after `afterMs` without a click, key, scroll or mouse move; false again on the next one. */
function useIdle(afterMs: number): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), afterMs);
    const onActivity = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), afterMs);
      setIdle(false);
    };
    const events = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"] as const;
    for (const name of events) window.addEventListener(name, onActivity, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, onActivity);
    };
  }, [afterMs]);
  return idle;
}

/**
 * Loads data and reloads it every `intervalMs`, only while the tab is visible and not `paused`: a
 * dashboard left open in a background tab, or on a screen nobody is using, costs no database reads
 * or FHIR calls. Reloads at once when it resumes. Keeps the last good data if a refresh fails.
 */
function usePolling<T extends { ok: true }>(load: () => Promise<T | { ok: false; error: StaffClientError }>, intervalMs: number, paused: boolean) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<StaffClientError | null>(null);

  const refresh = useCallback(async () => {
    const result = await load();
    if (result.ok) {
      setData(result);
      setError(null);
    } else {
      setError(result.error);
    }
  }, [load]);

  useEffect(() => {
    if (paused) return;
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, intervalMs);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, intervalMs, paused]);

  return { data, error, offline: error !== null && data !== null, refresh };
}
