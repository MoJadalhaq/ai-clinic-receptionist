import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The cloudflare() plugin runs worker/index.ts inside the real Workers runtime during `vite dev`,
// with the bindings from wrangler.jsonc (the local D1 database). There is no separate API server.
// The Demo HIS runs next to it as an auxiliary Worker, reachable only through the HIS service binding,
// as in production. `wrangler deploy` deploys only the main Worker; the HIS is deployed on its own.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ auxiliaryWorkers: [{ configPath: "./his/wrangler.jsonc" }] })],
});
