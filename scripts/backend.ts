// Which hospital system the terminal tools talk to: HAPI FHIR (the default) or the in-memory clinic.
//
//   --backend=hapi     FhirSchedulingSystem against FHIR_BASE_URL (HAPI in Docker: `npm run hapi:up`)
//   --backend=memory   MemorySchedulingSystem with today's demo clinic: no Docker, nothing saved

import { buildClinicSeed } from "../seed/generate.ts";
import { riyadhToday } from "../worker/domain/dates.ts";
import { createFhirSchedulingSystem } from "../worker/scheduling/fhir-scheduling-system.ts";
import { MemorySchedulingSystem } from "../worker/scheduling/memory-scheduling-system.ts";
import type { SchedulingSystem } from "../worker/scheduling/scheduling-system.ts";
import { fhirBaseUrl } from "./fhir-http.ts";

export function backendFromArgs(args: string[]): { scheduling: SchedulingSystem; label: string } {
  const backend = args.find((arg) => arg.startsWith("--backend="))?.split("=")[1] ?? "hapi";
  if (backend === "memory") {
    return { scheduling: new MemorySchedulingSystem(buildClinicSeed(riyadhToday(new Date()))), label: "in-memory demo clinic" };
  }
  if (backend !== "hapi") {
    console.error(`Unknown --backend=${backend}. Use hapi or memory.`);
    process.exit(1);
  }
  const baseUrl = fhirBaseUrl();
  const token = process.env.FHIR_AUTH_TOKEN;
  return {
    scheduling: createFhirSchedulingSystem({
      baseUrl,
      fetch: (url, init) => fetch(url, init),
      auth: token ? { type: "bearer", token } : { type: "none" },
    }),
    label: `FHIR server at ${baseUrl}`,
  };
}

/** The command-line arguments without the --backend flag. */
export function argsWithoutBackend(args: string[]): string[] {
  return args.filter((arg) => !arg.startsWith("--backend="));
}
