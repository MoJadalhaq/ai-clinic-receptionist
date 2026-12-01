-- The integration log: every FHIR call the receptionist made to the hospital system during a chat.
-- Patient names, phone numbers and visit reasons are masked before they get here
-- (worker/scheduling/fhir/masking.ts). The nightly reset empties it, with the tickets and chat logs.

CREATE TABLE integration_log (
  id            INTEGER PRIMARY KEY,
  session_id    TEXT,                -- the chat it belongs to
  created_at    TEXT NOT NULL,       -- when the call started, UTC ISO
  operation     TEXT NOT NULL,       -- "search Slot", "transaction: book"...
  method        TEXT NOT NULL,
  path          TEXT NOT NULL,       -- relative to the FHIR base, decoded, phone masked
  status        INTEGER,             -- HTTP status; NULL when no answer came back
  duration_ms   INTEGER NOT NULL,
  request_body  TEXT,
  response_body TEXT
);

-- The calls of one chat, for the dashboard's conversation view.
CREATE INDEX integration_log_by_session ON integration_log (session_id, id);
