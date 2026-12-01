import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { StaffOverview, StaffSchedule } from "../../shared/api-types.ts";
import type { StaffClientError } from "../api/staff-client.ts";
import { fetchOverview, fetchSchedule, resetDemoData } from "../api/staff-client.ts";
import { AboutButton } from "../components/AboutDialog.tsx";
import { Credit } from "../components/Credit.tsx";
import { Header, PageLink } from "../components/Header.tsx";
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
    <div className="min-h-dvh bg-slate-50">
      <Header label={t.staff.label} wide>
        <PageLink href="/" label={t.staff.openChat} icon="chat" />
      </Header>

      <main className="mx-auto max-w-5xl px-4 py-4 tabular-nums">
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-950 dark:text-amber-100">
          <p className="min-w-0 flex-1 basis-60">
            {t.staff.demoNotice} <AboutButton />
          </p>
          <button
            type="button"
            onClick={() => void handleReset()}
            disabled={resetting}
            className="press shrink-0 rounded-lg border border-amber-300 dark:border-amber-800 bg-surface px-3 py-1.5 font-medium hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-60"
          >
            {resetting ? t.staff.resetting : t.staff.reset}
          </button>
        </div>

        {notice && (
          <p role="status" className={`mt-3 text-sm ${notice.error ? "text-red-700 dark:text-red-300" : "text-teal-800 dark:text-teal-200"}`}>
            {notice.text}
          </p>
        )}

        {overview.data && (
          <div className="mt-4">
            <StatsRow overview={overview.data} />
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1">
            <TabButton active={tab === "tickets"} onClick={() => setTab("tickets")}>
              {t.staff.tabs.tickets}
              {openTickets > 0 && <span className="ms-1.5 rounded-full bg-red-600 px-1.5 text-xs text-white">{openTickets}</span>}
            </TabButton>
            <TabButton active={tab === "schedule"} onClick={() => setTab("schedule")}>
              {t.staff.tabs.schedule}
            </TabButton>
            <TabButton active={tab === "log"} onClick={() => setTab("log")}>
              {t.staff.tabs.log}
            </TabButton>
          </div>
          <p className={`text-xs ${overview.offline ? "text-red-700 dark:text-red-300" : "text-slate-500"}`} aria-live="polite">
            <span className={`me-1 inline-block size-2 rounded-full ${overview.offline ? "bg-red-500" : idle ? "bg-slate-400" : "bg-emerald-500"}`} />
            {overview.offline ? t.staff.offline : idle ? t.staff.paused : t.staff.live}
          </p>
        </div>

        <section className="mt-3">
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
                <p className="mb-3 text-sm text-slate-600">{t.staff.log.caption}</p>
                <CallLog calls={overview.data.calls} />
              </>
            ) : (
              <Loading />
            ))}
        </section>

        <Credit className="mt-10 text-center text-xs text-slate-500" />
      </main>
    </div>
  );
}

function Loading() {
  const t = useStrings();
  return <p className="py-10 text-center text-slate-500">{t.staff.loading}</p>;
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`press shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium ${active ? "bg-surface text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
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
