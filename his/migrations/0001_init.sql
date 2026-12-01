-- The Demo HIS: a small FHIR R4 server for the live demo (Seaside Demo Clinic, fictional).
--
-- Laid out for the Workers Free plan, where D1 allows 100,000 rows written a day and every index
-- entry counts as a write: a nightly reset rewrites the whole clinic, so each row costs as little
-- as possible. Reads are cheap (5 million a day), so small scans are fine.
--   - WITHOUT ROWID: the primary key *is* the table, so a row is one write, not row + key index.
--   - Slots, three quarters of the data, get their own table of plain columns and one index.
--   - Everything else is stored as JSON, with the few fields our searches need copied into columns.
--     There are no secondary indexes: the primary key starts with the type, so a search scans only
--     rows of that type (about 700 appointments at most).

CREATE TABLE resources (
  type          TEXT NOT NULL,
  id            TEXT NOT NULL,
  version_id    INTEGER NOT NULL,
  last_updated  TEXT NOT NULL,     -- UTC, ISO 8601
  body          TEXT NOT NULL,     -- the resource as JSON, without id and meta (those are added on read)
  -- Search columns, copied from the body by his/search-columns.ts. NULL where they don't apply.
  active          INTEGER,         -- PractitionerRole, Schedule: 1 or 0
  status          TEXT,            -- Appointment
  start_utc       TEXT,            -- Appointment.start in UTC: sorts and compares as text
  phone           TEXT,            -- Patient: telecom of system "phone"
  identifier      TEXT,            -- Appointment: "system|value" of its first identifier
  patient_id      TEXT,            -- Appointment: the Patient participant
  practitioner_id TEXT,            -- Appointment: the Practitioner participant; PractitionerRole.practitioner
  PRIMARY KEY (type, id)
) WITHOUT ROWID;

-- A Slot has nothing beyond these fields in this server, so it is stored as columns and its JSON is
-- built on read. (The CapabilityStatement says so.)
CREATE TABLE slots (
  id            TEXT PRIMARY KEY,
  version_id    INTEGER NOT NULL,
  last_updated  TEXT NOT NULL,
  schedule_id   TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('busy', 'free', 'busy-unavailable', 'busy-tentative', 'entered-in-error')),
  start_text    TEXT NOT NULL,     -- as written, e.g. 2026-12-10T16:40:00+03:00
  end_text      TEXT NOT NULL,
  start_utc     TEXT NOT NULL      -- the same moment in UTC, for range searches and sorting
) WITHOUT ROWID;

-- The free-slot search: one doctor's calendar, in a time range.
CREATE INDEX slots_by_schedule ON slots (schedule_id, start_utc);

-- Earlier versions, so an update never loses what was there before (read with GET [type]/[id]/_history/[vid]).
CREATE TABLE history (
  type          TEXT NOT NULL,
  id            TEXT NOT NULL,
  version_id    INTEGER NOT NULL,
  last_updated  TEXT NOT NULL,
  body          TEXT NOT NULL,     -- the full resource as JSON
  PRIMARY KEY (type, id, version_id)
) WITHOUT ROWID;

-- Versions only move forward one step at a time. An update writes the version it expects to
-- replace plus one. If another update got there first, the stored version is already higher, this
-- check fails, and D1 rolls back the whole batch: the whole FHIR transaction is refused.
CREATE TRIGGER resources_version_check BEFORE UPDATE OF version_id ON resources
WHEN NEW.version_id <> OLD.version_id + 1
BEGIN
  SELECT RAISE(ABORT, 'version_conflict');
END;

CREATE TRIGGER slots_version_check BEFORE UPDATE OF version_id ON slots
WHEN NEW.version_id <> OLD.version_id + 1
BEGIN
  SELECT RAISE(ABORT, 'version_conflict');
END;
