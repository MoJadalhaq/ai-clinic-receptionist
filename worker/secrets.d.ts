// Secrets are not in wrangler.jsonc, so `wrangler types` only sees them when a local .dev.vars
// exists. Declaring them here keeps type checking working on build machines that have no .dev.vars.

interface Env {
  GEMINI_API_KEY: string;
  /** Optional: a bearer token for a FHIR server that requires one. Empty or unset means no auth. */
  FHIR_AUTH_TOKEN: string;
}
