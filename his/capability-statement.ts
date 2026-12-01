// GET /fhir/metadata: what this server can do, honestly. Every search parameter, _include and
// interaction listed here is implemented (his/search.ts, his/transaction.ts), and nothing else is.

import { SEARCHES } from "./search.ts";
import { SUPPORTED_TYPES } from "./store.ts";

const PARAMETER_TYPES: Record<string, string> = {
  _id: "token",
  active: "token",
  status: "token",
  phone: "token",
  identifier: "token",
  start: "date",
  date: "date",
  schedule: "reference",
  patient: "reference",
  practitioner: "reference",
};

export function capabilityStatement(baseUrl: string, now: Date) {
  return {
    resourceType: "CapabilityStatement",
    status: "active",
    date: now.toISOString(),
    kind: "instance",
    software: { name: "Seaside Demo HIS", version: "1.0.0" },
    implementation: {
      description:
        "A demo hospital information system (fictional) implementing only the FHIR R4 subset that the AI receptionist uses. Writes go through transaction Bundles only. Slots keep schedule, status, start and end. Date searches take instants with a time zone. Results: _count (up to 1000), _summary=count, _sort=start on Slot and _sort=date on Appointment. Unsupported search parameters are refused with a 400, not ignored.",
      url: baseUrl,
    },
    fhirVersion: "4.0.1",
    format: ["json"],
    rest: [
      {
        mode: "server",
        resource: SUPPORTED_TYPES.map((type) => {
          const search = SEARCHES[type];
          return {
            type,
            interaction: [{ code: "read" }, { code: "vread" }, { code: "search-type" }],
            versioning: "versioned",
            readHistory: true,
            updateCreate: false,
            conditionalUpdate: false,
            ...(search.include && { searchInclude: [search.include.name] }),
            searchParam: Object.keys(search.parameters).map((name) => ({ name, type: PARAMETER_TYPES[name] ?? "token" })),
          };
        }),
        interaction: [{ code: "transaction" }],
      },
    ],
  };
}
