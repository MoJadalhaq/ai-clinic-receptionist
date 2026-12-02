import type { StaffFhirCall } from "../../../shared/api-types.ts";
import { fetchCall } from "../../api/staff-client.ts";
import { formatClock } from "../../lib/format.ts";
import { useStrings } from "../../store/ui-store.ts";
import { FhirCallView } from "../FhirCallView.tsx";

/** FHIR calls with their time and chat tag; each one's JSON is fetched when it is opened. */
export function CallLog({ calls, showChat = true }: { calls: StaffFhirCall[]; showChat?: boolean }) {
  const t = useStrings();
  if (calls.length === 0) return <p className="py-6 text-center text-sm text-neutral-500">{t.staff.log.empty}</p>;

  return (
    <ol className="flex flex-col gap-2">
      {calls.map((call) => (
        <div key={call.id}>
          <p className="mb-1 flex gap-2 text-xs text-neutral-500 tabular-nums">
            <span>{formatClock(call.at)}</span>
            {showChat && call.chat && <span>· {t.staff.tickets.chat(call.chat)}</span>}
          </p>
          <FhirCallView
            call={call}
            loadBodies={async () => {
              const result = await fetchCall(call.id);
              return result.ok ? { requestBody: result.call.requestBody, responseBody: result.call.responseBody } : null;
            }}
          />
        </div>
      ))}
    </ol>
  );
}
