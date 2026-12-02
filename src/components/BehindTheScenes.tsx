import { useEffect } from "react";
import type { FhirCall } from "../../shared/api-types.ts";
import { useChatStore } from "../store/chat-store.ts";
import { useStrings } from "../store/ui-store.ts";
import { FhirCallView } from "./FhirCallView.tsx";

/** Every FHIR call the current chat made, grouped by the message that caused them. */
function useCallGroups() {
  const messages = useChatStore((state) => state.messages);
  return messages.flatMap((message) =>
    message.role === "assistant" && message.fhirCalls.length > 0 ? [{ id: message.id, replyTo: message.replyTo, calls: message.fhirCalls }] : [],
  );
}

/** The header button, with the number of calls so far. */
export function BehindTheScenesButton() {
  const t = useStrings();
  const open = useChatStore((state) => state.drawerOpen);
  const setOpen = useChatStore((state) => state.setDrawerOpen);
  const count = useCallGroups().reduce((total, group) => total + group.calls.length, 0);

  return (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      aria-expanded={open}
      aria-controls="behind-the-scenes"
      title={t.behind.open}
      className={`press flex h-8 min-w-8 shrink-0 items-center justify-center gap-2 rounded-md text-sm sm:h-9 sm:px-2.5 font-medium hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-600 ${open ? "bg-neutral-100 text-neutral-900" : "text-neutral-600 hover:text-neutral-900"}`}
    >
      <svg viewBox="0 0 24 24" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M8 6 2 12l6 6M16 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="hidden sm:inline">{t.behind.open}</span>
      {/* On phones the button is just the icon; the drawer itself shows the totals. */}
      <span className="hidden min-w-5 rounded-sm bg-neutral-100 px-1 text-center font-mono text-xs text-neutral-700 tabular-nums sm:inline-block">{count}</span>
    </button>
  );
}

/**
 * The Behind-the-scenes drawer: the FHIR calls this conversation made to the hospital system,
 * exactly as they went over the wire (patient details masked by the server before they got here).
 * A side panel on wide screens, a full-screen sheet on phones.
 */
export function BehindTheScenesDrawer() {
  const t = useStrings();
  const open = useChatStore((state) => state.drawerOpen);
  const setOpen = useChatStore((state) => state.setDrawerOpen);
  const groups = useCallGroups();
  const calls: FhirCall[] = groups.flatMap((group) => group.calls);
  const totalMs = calls.reduce((total, call) => total + call.durationMs, 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;
  return (
    <>
      {/* Dims the chat on phones, where the drawer covers it; a click closes the drawer. */}
      <div className="fixed inset-0 z-20 bg-black/40 sm:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
      <aside
        id="behind-the-scenes"
        aria-label={t.behind.title}
        className="fixed inset-y-0 end-0 z-30 flex w-full flex-col border-s border-neutral-200 bg-neutral-50 shadow-2xl shadow-black/10 transition-[translate,opacity] duration-250 ease-out sm:w-[30rem] starting:translate-x-4 starting:opacity-0 rtl:starting:-translate-x-4"
      >
        <div className="flex items-start gap-3 border-b border-neutral-200 bg-surface px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold tracking-tight text-neutral-900">{t.behind.title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-neutral-600">{t.behind.intro}</p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t.behind.close}
            className="press -me-2 -mt-1 flex size-9 shrink-0 items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {groups.length === 0 ? (
            <p className="mx-auto max-w-[36ch] py-10 text-center text-sm leading-relaxed text-neutral-500">{t.behind.empty}</p>
          ) : (
            <>
              <p className="mb-4 text-xs text-neutral-500 tabular-nums">{t.behind.totals(calls.length, totalMs)}</p>
              {groups.map((group) => (
                <section key={group.id} className="mb-5">
                  <h3 className="mb-2 text-xs font-medium text-neutral-500">
                    {t.behind.after} <bdi className="text-neutral-700">“{group.replyTo.length > 60 ? `${group.replyTo.slice(0, 60)}…` : group.replyTo}”</bdi>
                  </h3>
                  <ol className="flex flex-col gap-2">
                    {group.calls.map((call, index) => (
                      <FhirCallView key={`${call.at}-${index}`} call={call} />
                    ))}
                  </ol>
                </section>
              ))}
            </>
          )}
        </div>
      </aside>
    </>
  );
}
