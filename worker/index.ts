import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { CLINIC } from "../seed/clinic.ts";
import { riyadhToday } from "./domain/dates.ts";
import { chat } from "./routes/chat.ts";

// `Env` is generated from wrangler.jsonc by `npm run cf-typegen`. It lists the bindings (here: DB).
export const app = new Hono<{ Bindings: Env }>();

// Standard protective headers (nosniff, no framing, strict referrer...) on every API response.
app.use("/api/*", secureHeaders());

// Health check. It reads from D1 on purpose: a green result proves the database binding and
// the migrations are in place, not only that the Worker started.
app.get("/api/health", async (c) => {
  const today = riyadhToday(new Date());
  try {
    const row = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM tickets WHERE status = 'open'").first<{
      count: number;
    }>();
    return c.json({ ok: true, clinic: CLINIC.nameEn, today, openTickets: row?.count ?? 0 });
  } catch {
    return c.json({ ok: false, today, error: "database_not_ready", hint: "Run `npm run db:migrate`." }, 503);
  }
});

app.route("/api/chat", chat);

// Any other /api path gets a JSON 404, so an API client never receives the React page by mistake.
app.all("/api/*", (c) => c.json({ ok: false, error: "not_found" }, 404));

// An unexpected error still answers in the same JSON shape the browser already understands.
app.onError((error, c) => {
  console.error(`${c.req.method} ${c.req.path} failed:`, error);
  return c.json({ ok: false, error: "internal_error" }, 500);
});

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
