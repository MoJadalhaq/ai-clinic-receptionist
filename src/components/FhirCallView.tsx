import { useState } from "react";
import { useStrings } from "../store/ui-store.ts";

/** What a FHIR call row needs. Bodies are either already here (the chat drawer) or fetched when opened (the dashboard). */
export interface FhirCallSummary {
  operation: string;
  method: string;
  path: string;
  status: number | null;
  durationMs: number;
  requestBody?: string | null;
  responseBody?: string | null;
}

type Bodies = { requestBody: string | null; responseBody: string | null };

function statusStyle(status: number | null): string {
  if (status !== null && status < 300) return "bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200";
  if (status !== null && status < 500) return "bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200";
  return "bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200";
}

/**
 * One FHIR call: method, what it did, the status and how long it took, the exact path, and (on demand)
 * the request and response JSON. FHIR is written left to right whatever the page language, so the
 * technical parts keep dir="ltr" inside an Arabic page.
 */
export function FhirCallView({ call, loadBodies }: { call: FhirCallSummary; loadBodies?: () => Promise<Bodies | null> }) {
  const t = useStrings();
  const [open, setOpen] = useState(false);
  const [bodies, setBodies] = useState<Bodies | null>(
    call.requestBody !== undefined || call.responseBody !== undefined ? { requestBody: call.requestBody ?? null, responseBody: call.responseBody ?? null } : null,
  );
  const [loading, setLoading] = useState(false);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !bodies && loadBodies) {
      setLoading(true);
      setBodies(await loadBodies());
      setLoading(false);
    }
  }

  return (
    <li className="rounded-xl border border-slate-200 bg-surface p-3 text-sm">
      <div dir="ltr" className="flex flex-wrap items-center gap-2">
        <span className={`rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold ${call.method === "GET" ? "bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200" : "bg-violet-100 dark:bg-violet-900/50 text-violet-800 dark:text-violet-200"}`}>
          {call.method}
        </span>
        <span className="font-medium text-slate-800">{call.operation}</span>
        <span className={`ms-auto rounded-full px-2 py-0.5 font-mono text-xs ${statusStyle(call.status)}`}>{call.status ?? "—"}</span>
        <span className="font-mono text-xs text-slate-500 tabular-nums">{call.durationMs} ms</span>
      </div>
      <p dir="ltr" className="mt-1.5 text-start font-mono text-xs break-all text-slate-600">
        {call.path}
      </p>
      <button type="button" onClick={() => void toggle()} className="mt-2 text-xs font-medium text-teal-700 dark:text-teal-300 underline underline-offset-2">
        {open ? t.calls.hideJson : t.calls.showJson}
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          {loading && <p className="text-xs text-slate-500">{t.calls.loading}</p>}
          {bodies?.requestBody && <JsonBlock label={t.calls.request} json={bodies.requestBody} />}
          {bodies?.responseBody && <JsonBlock label={t.calls.response} json={bodies.responseBody} />}
          {bodies && !bodies.requestBody && !bodies.responseBody && <p className="text-xs text-slate-500">{t.calls.noBody}</p>}
        </div>
      )}
    </li>
  );
}

function JsonBlock({ label, json }: { label: string; json: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-slate-500">{label}</p>
      <pre dir="ltr" className="max-h-80 overflow-auto rounded-lg bg-slate-100 p-2 text-start font-mono text-[11px] leading-snug text-slate-800">
        {json}
      </pre>
    </div>
  );
}
