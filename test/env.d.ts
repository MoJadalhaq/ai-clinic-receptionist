// Adds the test-only bindings from vitest.config.ts to the Worker's Env type.

declare namespace Cloudflare {
  interface Env {
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
    /** The Demo HIS's database, so its tests run in this same runtime. */
    HIS_DB: D1Database;
    HIS_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
