import { defineConfig } from "vitest/config";

// Tests that talk to a real HAPI FHIR server (docker compose, see docker-compose.yml).
//
// They run in plain Node rather than the Workers runtime: they only need `fetch`, and this keeps
// them independent of whether the local Workers runtime can reach localhost:8080.
// Run with `npm run test:hapi` after `npm run hapi:up`.
export default defineConfig({
  test: {
    include: ["test/hapi/**/*.test.ts"],
    // One HAPI server is shared: the contract suite wipes it, so test files must not overlap.
    fileParallelism: false,
    // HAPI is a Java server: the first requests after start-up can be slow.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
