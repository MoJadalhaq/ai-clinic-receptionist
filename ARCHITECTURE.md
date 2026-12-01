# Architecture

How the AI clinic receptionist works, and why it is built this way.
The clinic is fictional; see the [README](README.md) for what the demo does and how to run it.
The full decision log is in [docs/PLAN.md](docs/PLAN.md), and [INTEGRATION.md](INTEGRATION.md) covers
connecting it to a real hospital.

## The big picture

```mermaid
flowchart LR
  patient["Patient chat<br/>React"] -->|"POST /api/chat"| limits
  staff["Staff dashboard<br/>React"] -->|"/api/staff"| staffApi

  subgraph rw["Receptionist Worker (Hono)"]
    limits["Burst limit, validation,<br/>daily message cap"] --> net["Emergency check"] --> agent["Tool loop<br/>(max 5 model calls)"]
    agent --> tools["8 tools"]
    tools --> sched["SchedulingSystem"]
    staffApi["Staff API<br/>(masked)"] --> sched
    cron["Nightly reset<br/>03:00 Riyadh"]
  end

  agent <-->|"function calling"| gemini["Google Gemini"]
  tools --> rdb[("D1: tickets, chat log,<br/>counters, integration log")]
  staffApi --> rdb
  sched -->|"FHIR R4 over the<br/>service binding"| his
  sched -.->|"FHIR R4 over HTTP<br/>(local and CI)"| hapi["HAPI FHIR<br/>in Docker"]
  cron --> his

  subgraph hw["Demo HIS Worker (no public URL)"]
    his["FHIR R4 subset"] --> hdb[("D1: resources,<br/>slots, history")]
  end
```

Two Workers. The **receptionist** serves the React app, the chat and staff APIs, and the nightly
reset. The **Demo HIS** plays the hospital system: a separate Worker with its own database that
speaks a small, honest subset of FHIR R4. The receptionist reaches it only through a service
binding; it has no URL on the internet.

**The hospital system is the source of truth.** The receptionist stores no patients, slots or
appointments. Its own database holds only what a receptionist would keep: handoff tickets, the chat
log, usage counters and the log of FHIR calls.

## FHIR in two paragraphs

FHIR (Fast Healthcare Interoperability Resources) is the HL7 standard for health data over plain
HTTP and JSON. Data comes as typed **resources**: `Practitioner` (a doctor), `PractitionerRole` (a
doctor working in a department), `Schedule` (a doctor's diary), `Slot` (one bookable time, `free` or
`busy`), `Patient` and `Appointment`. You read one with `GET [base]/Slot/{id}`, search with
`GET [base]/Slot?schedule=…&status=free&start=ge…`, and the server describes what it supports at
`GET [base]/metadata` (its CapabilityStatement).

Every resource has a **version**, returned as an ETag. A write can say "only if it is still version
3" (`If-Match: W/"3"`), and a **transaction Bundle** applies several writes all-or-nothing. Those
two features are what stop double bookings here. [docs/FHIR-TOUR.md](docs/FHIR-TOUR.md) walks
through each resource in the demo clinic with requests you can run.

## One interface, three hospital systems

```
SchedulingSystem (worker/scheduling/scheduling-system.ts)
├── FhirSchedulingSystem    any FHIR R4 server: { baseUrl, fetch, auth }
│     ├── HAPI FHIR         local development and CI (fetch = global fetch)
│     └── Demo HIS          the live site (fetch = the service binding's fetch)
└── MemorySchedulingSystem  unit tests, evals, terminal chat
```

The tools never see FHIR. They call a small interface: find doctors, find free slots, get a slot,
find patients by phone, book, cancel, reschedule, and two reads for the dashboard. Versions and
If-Match never appear in it; they are how the FHIR implementation keeps the interface's promise.

**One contract suite** (`worker/scheduling/scheduling.contract.ts`, 35 tests) runs against all
three: memory, the Demo HIS (inside the Workers runtime), and HAPI FHIR (in Docker, and in CI as a
service container). Pointing the receptionist at another FHIR server is configuration:
`FHIR_BASE_URL` and, if needed, `FHIR_AUTH_TOKEN`. An empty `FHIR_BASE_URL` means the Demo HIS.

`FhirSchedulingSystem` is configured, not hard-coded: `fetch` is injected, so the same code talks to
HAPI over the network and to the Demo HIS through the binding, and the integration log wraps it.
`auth` supports none or a static bearer token; SMART Backend Services is the production option
([INTEGRATION.md](INTEGRATION.md)).

It also assumes as little as possible about a server's data. It loads the clinic's directory once
per chat turn with two searches (`PractitionerRole?active=true&_include=PractitionerRole:practitioner`
and `Schedule?active=true`) and reads each doctor's department from the role's specialty code in a
local code system (`https://clinic.jadalhaq.com/fhir/CodeSystem/departments`). It doesn't depend on
how a server named its departments; mapping a hospital's own codes is one table.

## A booking, call by call

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Receptionist
  participant G as Gemini
  participant H as Hospital system (FHIR)
  B->>W: "أيوه صح، أكّد الحجز" + recent turns
  W->>G: system prompt + history + 8 tool declarations
  G-->>W: book_appointment(slot_id, name, phone, reason, guest_confirmed)
  W->>W: confirmation rules (phone not in this message, read-back of this one appointment)
  W->>H: GET Slot/{id}  (free? not started?)
  W->>H: GET Patient?phone=…  (a record to reuse?), Appointment?patient=…&status=booked&date=ge…&_summary=count  (2-appointment limit)
  W->>H: GET Appointment?identifier=…  (is the new reference unused?)
  W->>H: GET Slot/{id}  (its current version)
  W->>H: POST [base] transaction: Patient + Appointment + PUT Slot busy, If-Match on that version
  H-->>W: 200, or 409/412 if the slot changed: nothing written
  W->>G: functionResponse (appointment, or slot_taken + alternatives)
  G-->>W: reply with the reference
  W-->>B: reply + appointment card + the FHIR calls
```

On the live site, the first booking's turn made 7 FHIR calls in 329 ms: the two directory searches,
then the calls above (a new patient skips the count). The booking transaction itself took 78, 82 and
87 ms in the first three bookings (median 82 ms).

The booking is **one transaction Bundle**: create the Patient (if new), create the Appointment, and
`PUT` the Slot as `busy` with `If-Match` on the version that was just read. If anyone changed the
slot in between, the version check fails and the server writes **nothing**: no Appointment, no
stray Patient. The adapter reads the slot again and retries once; if it's gone, the tool returns
`slot_taken` with the 3 nearest alternatives, same doctor first.

Cancelling is one transaction (Appointment `cancelled`, Slot `free`), and so is rescheduling
(Appointment moved, new Slot `busy`, old Slot `free`), each write with its own `If-Match`.

**Proven, not assumed:** a test fires 10 bookings of one slot at the same moment. On HAPI FHIR and on
the Demo HIS, exactly 1 succeeds and 9 get `slot_taken`. A harsher probe sends 10 raw transactions
with the same `If-Match`: HAPI answers one 200 and nine 409s, the Demo HIS one 200 and nine 412s
(412 Precondition Failed is what the FHIR spec says; the adapter accepts both).

## The Demo HIS

HAPI is Java and can't run on Cloudflare Workers, so the live site needs its own FHIR server. The
Demo HIS (`his/`) implements **only what the adapter uses**, and says so:

- **Interactions:** read, vread, search, and transaction Bundles with `POST` (server-assigned ids,
  `urn:uuid` references resolved) and `PUT` with `If-Match`. Other writes get 405.
- **Search is strict.** Each type lists its parameters (`Slot`: `schedule`, `status`, `start` with
  `ge`/`lt`, `_sort=start`; `Appointment`: `identifier`, `patient`, `date`, `_include`; …). An
  unsupported parameter is a **400**, never silently ignored: a server that ignored `status=free`
  would offer busy slots. `/fhir/metadata` lists exactly this subset.
- **Storage:** three D1 tables. `resources` keeps each resource's JSON plus the columns its searches
  need; `slots` keeps Slots as plain columns (3 in 4 resources are Slots, and their shape is fixed);
  `history` keeps earlier versions.
- **Atomic If-Match.** A transaction checks versions, then writes in **one D1 batch** (D1 runs a
  batch as one SQL transaction). Triggers refuse any update that doesn't raise `version_id` by
  exactly 1, so a write that raced past the check aborts the whole batch. A probe test proved the
  trigger and the rollback before anything was built on them; the 10-booking test then found a real
  bug (losers got a 500 instead of a 412), fixed by writing the new version before the history row.
- **No public route.** `workers_dev` and `preview_urls` are off and it has no routes; only the
  receptionist's `HIS` binding reaches it, `/admin/reset` included.

## What is decided in code, not by the model

The model is good at language and unreliable at calendars, arithmetic and rules. Wherever a fact can
be computed it is computed, and wherever a rule matters the tool enforces it.

| Concern | How it's handled |
|---|---|
| "بكرة", "بعد بكرة", "next Sunday", "الأسبوع الجاي" | The prompt contains a 15-day Riyadh calendar with weekdays in both languages and these phrases already resolved to dates. |
| "الصبح", "العصر", "after work" | The model passes a part of the day; code owns the time ranges (inside clinic hours). |
| Fridays, past times, beyond 14 days | `find_free_slots` refuses them and returns the next open options. |
| Reply language | Detected from the patient's message in code and stated in the prompt. |
| Arabic digits (١٣ ديسمبر) | Normalized before the model and the tools see them. |
| Booking before the patient said yes | `guest_confirmed` is required, and the tool refuses if the phone number is in the message being answered, or if the assistant's previous message didn't read back **that one appointment** (its time, and no other option's time). The last rule came from the evals. |
| Another patient takes the slot | One transaction with `If-Match`; `slot_taken` plus alternatives; the model is told never to claim success. |
| Patient matching | By phone, and a record is reused only if the normalized name matches too. A phone with a different name gets a new Patient and a low-urgency ticket for staff. Records are never merged or overwritten. No national ID or Iqama number is ever asked for. |
| Looking up an appointment | Needs the reference **and** the phone; a mismatch reveals nothing. |
| Abuse | At most 2 upcoming appointments per phone number. |
| Emergencies | A keyword check (Arabic and English) runs **before** the model. On a match: a fixed bilingual message to call 911 or 997, a high-urgency ticket, no model call, no booking. The numbers' source is in `worker/domain/emergency.ts`. |
| Medical advice | Prompt rules (no diagnosis, no medicines, which department usually sees a problem), checked by evals. |
| Tool errors | Returned to the model as results with a `message` saying what to do next, never thrown. |

### The server keeps no chat state

The browser sends the recent conversation with every message, including each assistant turn's tool
calls. The Worker replays them as Gemini `functionCall` / `functionResponse` parts, not as text: in
the hotel demo this was built from, text tool results made the model imitate them and report a
booking it never made, with an invented reference.

## The integration log

Every FHIR call a chat turn makes goes through a recording `fetch` (`worker/scheduling/fhir/logging-fetch.ts`):
method, path, status, duration and the request and response bodies, **masked as they are recorded**.
Patient names become initials, phone numbers keep their first and last digits, visit reasons are
hidden, and only free-text fields are searched for phone numbers (so ids with digits stay intact).
Long Bundles keep their first 3 entries. A test books for a new patient through the recorder and
finds none of the name, phone or reason anywhere in the log.

- The calls go back to the browser with the reply, for the chat's **Behind the scenes** drawer.
- They are saved to D1 after the reply is sent (`waitUntil`), for the staff dashboard.
- A turn may make at most 25 FHIR calls, well under the Workers limits on subrequests and on calls
  through a service binding.

## Staff dashboard and privacy

The dashboard is public in demo mode, so it is made safe on the server:

- Phone numbers are masked, including numbers the AI copied into its summaries, and patient names
  in the schedule are initials.
- Chat session ids are never sent: tickets and FHIR calls show a 4-character chat tag instead.
- Resolve and Reset are rate-limited per visitor, and Reset is capped at 5 a day for the whole demo.
- The week's schedule is read **live from the hospital system** over FHIR, every 60 seconds; tickets
  and the log come from the receptionist's D1 every 5 seconds. Polling stops in background tabs and
  after 10 minutes without a click, key or scroll.

## Fitting the Cloudflare Free plan

The demo runs on free tiers only, so its limits were measured, not guessed (details in
[docs/PLAN.md](docs/PLAN.md)):

| Limit | Measured | What it shaped |
|---|---|---|
| 10 ms CPU per request | The first production reset, in 3 parts, took 20, 8 and 19 ms of CPU. The dashboard's week view asked the Demo HIS for 200 appointments per page: 11 to 18 ms. | The reset now runs in 8 requests: part 0 wipes and generates the seed, the other 7 write shares of equal weight, reusing the seed on a warm isolate; seed generation is faster and builds only each share. Measured after: 4 to 10 ms for the 7 writing parts, but 36 ms for part 0 on a cold isolate (one sample). The week view reads 100 appointments or 500 slots per page: 1 to 4 ms each. Cloudflare allows an isolate to run over infrequently, which covers the nightly part 0; the requests that repeat every minute are now well inside. |
| 100,000 D1 rows written a day | 8,124 rows per reset | At most 5 button resets a day; a test fails if 6 resets would pass half the budget. |
| 5 million D1 rows read a day | ~480 rows per dashboard poll on a busy day | Polling pauses when nobody is looking. |
| Gemini free tier | ~2 to 3 model calls per patient message | 30 messages per visitor and 150 in total per day; at most 5 model calls per message. |

## Front end

React, Zustand and Tailwind, adapted from the hotel demo: no router (two pages, picked by path),
Arabic and English as a typed strings object, `dir` on `<html>` for right-to-left, `dir="auto"` on
every message, references and times in `<bdi>`, light and dark themes. New here: the appointment
card in both languages, the Behind-the-scenes drawer (a side panel on desktop, a sheet on phones),
and the staff dashboard's free/busy grid read from FHIR.

## Testing

| Layer | How |
|---|---|
| Domain logic (dates, parts of day, names, phones, emergency check, references) | Plain unit tests. |
| FHIR | Bundle parsing and mapping tests; the contract suite on memory, the Demo HIS and HAPI; probes that pin down HAPI's behaviour (client ids, the translation extension, `+03:00` dates, stale `If-Match`, its search cache). |
| Demo HIS | FHIR behaviour tests, D1 probes, the 10-parallel test, all in the Workers runtime. |
| Tools and the tool loop | Each tool against the in-memory clinic; a scripted fake model drives `runAgent`. |
| API routes | Requests against the Hono app with migrated D1 databases and the Demo HIS in-process. |
| Model behaviour | `npm run eval`: 33 conversations against the real Gemini API, graded in code. See the README. |

CI (GitHub Actions) builds everything and runs all of it, with HAPI FHIR as a service container.
It needs no secrets: only the evals call Gemini, and they are run by hand.
