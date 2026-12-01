import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { CLINIC } from "../seed/clinic.ts";
import { resetDemo } from "./data/reset-demo.ts";
import { riyadhToday } from "./domain/dates.ts";
import { chat } from "./routes/chat.ts";
import { staff } from "./routes/staff.ts";
import type { FhirClientConfig } from "./scheduling/fhir/client.ts";
import { demoHisConfig, fhirConfigFromEnv } from "./scheduling/from-env.ts";

// `Env` is generated from wrangler.jsonc by `npm run cf-typegen`. It lists the bindings (DB, HIS...).
export const app = new Hono<{ Bindings: Env }>();

// Standard protective headers (nosniff, no framing, strict referrer...) on every API response.
app.use("/api/*", secureHeaders());

// Health check. It reads from D1 and asks the hospital system for its CapabilityStatement on
// purpose: a green result proves the database, the migrations and the FHIR connection (HAPI, or
// the Demo HIS through the service binding) all work, not only that the Worker started.
app.get("/api/health", async (c) => {
  const today = riyadhToday(new Date());
  let openTickets: number;
  try {
    const row = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM tickets WHERE status = 'open'").first<{ count: number }>();
    openTickets = row?.count ?? 0;
  } catch {
    return c.json({ ok: false, today, error: "database_not_ready", hint: "Run `npm run db:migrate`." }, 503);
  }
  const hospitalSystem = await checkFhirServer(fhirConfigFromEnv(c.env));
  // When the chat uses another FHIR server (HAPI locally), the Demo HIS binding is checked too, so
  // `vite dev` shows the binding to the auxiliary Worker works.
  const demoHis = c.env.FHIR_BASE_URL && c.env.HIS ? await checkFhirServer(demoHisConfig(c.env)) : undefined;
  return c.json(
    { ok: hospitalSystem.reachable, clinic: CLINIC.nameEn, today, openTickets, hospitalSystem, ...(demoHis && { demoHis }) },
    hospitalSystem.reachable ? 200 : 503,
  );
});

async function checkFhirServer(config: FhirClientConfig | null) {
  if (!config) return { reachable: false, error: "not_configured" };
  try {
    const response = await config.fetch(`${config.baseUrl}/metadata`, { headers: { Accept: "application/fhir+json" } });
    const capability = (await response.json()) as { fhirVersion?: string; software?: { name?: string; version?: string } };
    return {
      reachable: response.ok,
      baseUrl: config.baseUrl,
      software: `${capability.software?.name ?? "?"} ${capability.software?.version ?? ""}`.trim(),
      fhirVersion: capability.fhirVersion,
    };
  } catch {
    return { reachable: false, baseUrl: config.baseUrl, error: "unreachable" };
  }
}

app.route("/api/chat", chat);
app.route("/api/staff", staff);

// Any other /api path gets a JSON 404, so an API client never receives the React page by mistake.
app.all("/api/*", (c) => c.json({ ok: false, error: "not_found" }, 404));

// An unexpected error still answers in the same JSON shape the browser already understands.
app.onError((error, c) => {
  console.error(`${c.req.method} ${c.req.path} failed:`, error);
  return c.json({ ok: false, error: "internal_error" }, 500);
});

export default {
  fetch: app.fetch,

  // The Cron Trigger in wrangler.jsonc (00:00 UTC, 03:00 in Riyadh) puts the demo back every night.
  async scheduled(controller, env) {
    const result = await resetDemo(env, new Date(controller.scheduledTime));
    console.log(`Demo reset for ${result.today}: ${result.written} resources in ${result.parts} parts`);
  },
} satisfies ExportedHandler<Env>;
