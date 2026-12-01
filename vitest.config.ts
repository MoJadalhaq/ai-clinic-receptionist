import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside the Workers runtime (the same engine as production), not in Node.
// Each run gets its own empty local D1 databases: the receptionist's (DB) and the Demo HIS's (HIS_DB).
// The tests that need HAPI FHIR in Docker are separate: see vitest.hapi.config.ts.
export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      // The real migration files are read here, in Node, and handed to the test runtime as bindings.
      // test/apply-migrations.ts then runs them, so tests use the production schemas.
      const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
      const hisMigrations = await readD1Migrations(path.join(import.meta.dirname, "his", "migrations"));
      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // The Demo HIS's database. Its tests call the HIS app directly with this binding, so no
          // second Worker (or service binding) is needed to test it.
          d1Databases: ["HIS_DB"],
          bindings: {
            TEST_MIGRATIONS: migrations,
            HIS_MIGRATIONS: hisMigrations,
            // The same values on every machine: without these, .dev.vars would point the tests at your
            // local HAPI and real Gemini key, and a test could pass only where Docker happens to run
            // (CI's first run found one). Tests that need a hospital system or a key pass their own.
            FHIR_BASE_URL: "",
            FHIR_AUTH_TOKEN: "",
            GEMINI_API_KEY: "",
          },
          // wrangler.jsonc binds HIS to the clinic-demo-his Worker, which doesn't run in tests.
          // Nothing in the tests goes through the binding, so a stub that says so is enough.
          serviceBindings: {
            HIS: () => new Response("The HIS service binding is not available in tests: call hisApp directly.", { status: 503 }),
          },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./test/apply-migrations.ts"],
    exclude: ["test/hapi/**", "node_modules/**"],
  },
});
