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

/** Only the status is coloured: it's the one thing on the row that says whether something went wrong. */
function statusStyle(status: number | null): string {
  if (status !== null && status < 300) return "text-emerald-700 dark:text-emerald-400";
  if (status !== null && status < 500) return "text-amber-700 dark:text-amber-400";
  return "text-red-700 dark:text-red-400";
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
    <li className="rounded-md border border-neutral-200 bg-surface px-3 py-2.5 text-sm">
      <div dir="ltr" className="flex items-baseline gap-3">
        <span className="w-12 shrink-0 font-mono text-xs font-semibold text-neutral-900">{call.method}</span>
        <span className="min-w-0 flex-1 truncate font-medium text-neutral-900">{call.operation}</span>
        <span className={`font-mono text-xs font-medium ${statusStyle(call.status)}`}>{call.status ?? "—"}</span>
        <span className="w-14 shrink-0 text-end font-mono text-xs text-neutral-500 tabular-nums">{call.durationMs} ms</span>
      </div>
      <p dir="ltr" className="mt-1 ps-15 text-start font-mono text-xs break-all text-neutral-600">
        {call.path}
      </p>
      {/* Lined up under the operation, left to right like the row above it, in either page language. */}
      <div dir="ltr" className="mt-1.5 ps-15">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-expanded={open}
          className="text-xs font-medium text-brand-700 underline-offset-2 hover:underline dark:text-brand-300"
        >
          {open ? t.calls.hideJson : t.calls.showJson}
        </button>
      </div>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          {loading && <p className="text-xs text-neutral-500">{t.calls.loading}</p>}
          {bodies?.requestBody && <JsonBlock label={t.calls.request} json={bodies.requestBody} />}
          {bodies?.responseBody && <JsonBlock label={t.calls.response} json={bodies.responseBody} />}
          {bodies && !bodies.requestBody && !bodies.responseBody && <p className="text-xs text-neutral-500">{t.calls.noBody}</p>}
        </div>
      )}
    </li>
  );
}

function JsonBlock({ label, json }: { label: string; json: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-neutral-500">{label}</p>
      <pre dir="ltr" className="max-h-80 overflow-auto rounded-md border border-neutral-200 bg-neutral-50 p-2.5 text-start font-mono text-[11px] leading-relaxed text-neutral-800">
        {json}
      </pre>
    </div>
  );
}
