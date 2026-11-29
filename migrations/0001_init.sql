-- Seaside Demo Clinic (fictional): the receptionist's own tables.
--
-- Patients, slots and appointments are deliberately absent: the hospital system is the source of
-- truth for those, and the receptionist reads and writes them over FHIR (docs/PLAN.md, decision 1).
-- What is left is what a receptionist product owns: handoff tickets, the chat log, usage counters.
-- CHECK constraints keep bad values out even if a bug slips past the TypeScript validation.

CREATE TABLE tickets (
  id                    INTEGER PRIMARY KEY,
  session_id            TEXT,
  reason                TEXT NOT NULL CHECK (reason IN (
                          'emergency', 'medical_question', 'complaint',
                          'insurance_approval', 'request_human', 'other')),
  urgency               TEXT NOT NULL CHECK (urgency IN ('low', 'normal', 'high')),
  summary_en            TEXT NOT NULL,
  summary_ar            TEXT NOT NULL,
  patient_name          TEXT,
  phone                 TEXT,
  appointment_reference TEXT,
  -- Flags for staff that the AI did not write, e.g. "this phone number belongs to a different name".
  notes                 TEXT,
  language              TEXT NOT NULL CHECK (language IN ('ar', 'en', 'mixed')),
  status                TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
  created_at            TEXT NOT NULL,   -- UTC, ISO 8601
  resolved_at           TEXT
);

CREATE INDEX tickets_by_status ON tickets (status, created_at);

-- Chat log, so staff can read the conversation behind a ticket. Wiped by the nightly reset.
CREATE TABLE conversations (
  id         INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL,
  role       TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content    TEXT NOT NULL,
  language   TEXT CHECK (language IN ('ar', 'en', 'mixed')),
  created_at TEXT NOT NULL
);

CREATE INDEX conversations_by_session ON conversations (session_id, id);

-- Daily message counters that keep the public demo inside the Gemini free-tier quota.
-- One row per day and counter. Old days are wiped by the nightly reset.
CREATE TABLE usage_counters (
  day   TEXT NOT NULL,      -- Riyadh date, 'YYYY-MM-DD'
  key   TEXT NOT NULL,      -- 'visitor:<ip>' or 'global'
  count INTEGER NOT NULL,
  PRIMARY KEY (day, key)
);
