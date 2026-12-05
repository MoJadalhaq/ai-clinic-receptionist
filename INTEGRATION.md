# Integrating with a real hospital

How this receptionist would connect to a real hospital's scheduling system, for a technical reader.
The demo books into HAPI FHIR or a small FHIR server of its own; this page is about everything
else. Every external claim links to its source; the links were checked on 1 December 2026.

## What the receptionist needs from a hospital

All of it goes through one interface, `SchedulingSystem`
([worker/scheduling/scheduling-system.ts](worker/scheduling/scheduling-system.ts)):

| Operation | Used for |
|---|---|
| `findDoctors` | Doctors with department, gender and languages |
| `findFreeSlots`, `getSlot` | Free times, and the details of one time |
| `findPatientsByPhone`, `countUpcomingAppointments` | Reusing a patient record; the demo's 2-appointment limit |
| `findAppointmentByReference` | Looking up an appointment (always together with the phone number) |
| `bookAppointment`, `cancelAppointment`, `rescheduleAppointment` | The three writes, each all-or-nothing |
| `listSlots`, `listAppointments` | The staff dashboard's week view |

The tools, the prompt, the confirmation rules and the UI never see how this is implemented. So
there are four ways to connect, depending on what the hospital offers. In each one, **the contract
suite** ([worker/scheduling/scheduling.contract.ts](worker/scheduling/scheduling.contract.ts), 35
tests) is the definition of done: it already passes on three implementations (in memory, HAPI FHIR,
the Demo HIS). It loads its own demo clinic, so it runs against a test environment that may be
wiped, never against production.

## 1. The hospital exposes a FHIR R4 API

This is the case the demo is built for. `FhirSchedulingSystem` takes `{ baseUrl, fetch, auth }`,
so pointing it at another server is configuration (`FHIR_BASE_URL`, `FHIR_AUTH_TOKEN`).

**Check what the server supports.** `GET [base]/metadata` returns its CapabilityStatement. The
adapter needs:

- read and search on `PractitionerRole` (with `_include=PractitionerRole:practitioner`), `Schedule`,
  `Slot` (`schedule`, `status`, `start` with `ge` and `lt`, `_sort=start`), `Patient` (`phone`) and
  `Appointment` (`identifier`, `patient`, `status`, `date`, `_summary=count`);
- transaction Bundles with `POST` and `PUT`;
- **`If-Match` on the `PUT`s inside a transaction.** This is what stops double bookings: the slot
  is updated only if its version hasn't changed since it was read, or nothing in the Bundle is
  written. In a CapabilityStatement, `versioning: versioned-update` means the server supports
  ["using e-tags for version integrity in the API"](https://hl7.org/fhir/R4/capabilitystatement-definitions.html#CapabilityStatement.rest.resource.versioning).
  Treat the declaration as a hint and test the behaviour: this repo's probes do exactly that for
  HAPI ([test/hapi/hapi-probes.test.ts](test/hapi/hapi-probes.test.ts)), and the contract suite fires
  10 parallel bookings at one slot. (The Demo HIS declares only `versioned`, because it doesn't
  implement history searches, yet it honours `If-Match`. The declaration and the behaviour can differ
  in either direction.)

The [Demo HIS's CapabilityStatement](his/capability-statement.ts) is a compact list of exactly
these needs.

**Authenticate with SMART Backend Services.** A receptionist is a backend service: no clinician
signs in. [SMART Backend Services](https://hl7.org/fhir/smart-app-launch/backend-services.html)
(SMART App Launch 2.2.0) is the HL7 profile for that case: the client requests a token with
`grant_type=client_credentials`, authenticates with a JWT signed by its own private key
(`client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer`), and gets the
scopes the server pre-authorized for it. The demo supports only `none` or a static bearer token
([worker/scheduling/fhir/client.ts](worker/scheduling/fhir/client.ts)); the production step is a
token provider that signs the assertion, caches the access token until it expires, and keeps the
private key as a Worker secret.

**Map local codes.** The adapter reads each doctor's department from `PractitionerRole.specialty`
in its own code system, `https://clinic.jadalhaq.com/fhir/CodeSystem/departments`. A hospital will
use its own local codes, or a standard terminology. That becomes one mapping table in the adapter
(and the knowledge base's description of what each department sees). The appointment reference
(`DFC-7K2Q`) is stored as an `Appointment.identifier` with the demo's own system URI; a hospital may
prefer its own identifier, which the patient then quotes instead.

**Expect differences in data, not just in API.** Servers can differ in how they model schedules:
whether they publish `Slot` resources at all, how far ahead, what a Schedule's actor is, and which
appointment statuses they use. Read a week of real data before writing code. The adapter loads the
doctor directory once per chat turn, so a large hospital may need the directory cached between
requests and searches narrowed by department.

## 2. HL7 v2 scheduling messages through the interface engine

If the hospital's systems exchange scheduling events as HL7 v2 messages through an interface
engine, chapter 10 of v2.5 defines the ones needed. Requests go as `SRM` and are answered with `SRR`:
[`S01` "Request new appointment booking"](https://www.hl7.eu/HL7v2x/v25/hl7v25eventS01.htm),
[`S02` "Request appointment rescheduling"](https://www.hl7.eu/HL7v2x/v25/hl7v25eventS02.htm),
[`S04` "Request appointment cancellation"](https://www.hl7.eu/HL7v2x/v25/hl7v25eventS04.htm).
Notifications go out as `SIU`, for example
[`S12` "Notification of new appointment booking"](https://www.hl7.eu/HL7v2x/v25/hl7v25eventS12.htm).

This would be a new adapter implementing `SchedulingSystem`, with the same contract suite:

- **Writes** become requests: booking sends `SRM^S01` and maps the answer to `booked` or
  `slot_taken`; rescheduling and cancelling send `S02` and `S04`. The hospital system, not the
  adapter, decides whether the slot is still free.
- **Reads** depend on what the hospital's integration team offers. One design keeps a local copy of
  each doctor's schedule, updated from the `SIU` notifications the hospital system sends out, and
  searches that copy. Agree which events will be sent, and how a missed message is detected and
  replayed.
- **Transport:** HL7 v2 traditionally travels over MLLP, a framing on TCP (the HL7-over-HTTP draft
  [describes itself as an alternative to it](https://pages.nist.gov/v2plusDemo/hl7-over-http.html)),
  inside the hospital network. In practice a small connector runs inside the network, speaks v2 to
  the interface engine, and exposes HTTPS to the receptionist.

A real v2 adapter is out of scope for this demo; the interface was kept small so that it fits one.

## 3. A vendor-specific REST API

If the system offers its own REST API instead of FHIR, that is a third implementation of
`SchedulingSystem`, mapping each operation to the vendor's calls, and the contract suite says when
it is done. Two things to establish early, because the interface promises them: how the API
prevents two bookings of one slot (a version, a lock, or a booking call that fails if the slot is
taken), and whether booking with a new patient can fail without leaving a stray patient record.

## 4. No API at all: handoff mode

If there is no API, the receptionist still helps. It collects the department, preferred days and
times, name, mobile number and reason, and hands off a ticket instead of booking; staff book in the
hospital system and confirm with the patient. Everything this needs already exists here: the
`handoff_to_staff` tool, bilingual summaries, and the staff dashboard. The change is a small one: a
`request_appointment` tool in place of `book_appointment`, and a prompt that says the clinic team
will confirm the time.

## Production concerns

### Identity verification

The demo looks up an appointment with its reference **and** the phone number it was booked with,
so typing a phone number alone reveals nothing. That is not identity verification. In production,
send a one-time code to the phone number on the hospital's record before showing or changing an
appointment. Hospitals match patients on their medical record number or a national identifier,
with verification; this demo deliberately never asks for a national ID or Iqama number, and its
patient matching (phone plus normalized name, never merging records) is a demo-level stand-in.

### Saudi PDPL and health data

The [Personal Data Protection Law](https://dgp.sdaia.gov.sa/wps/portal/pdp/knowledgecenter/details/PDPL/!ut/p/z1/jZDJDoJADIafxQNHaWUCLrdxSUTFYNxwLgYMDCTIkHGU6NM70ZO7vbX5vvRvgUEArAhPGQ9VJoow1_2GOVuXDpxhY45WY9W10SHe1LbHxMJFE9ZPwHLV1sDM8kbUJegTYP_4-KEo_vJHvwB9gSW9nseBlaFK61mRCAj8vj_Ru9lXu0VegNfzbsCX_Dogz0V0_yUtItLSSWScxDKW5lHqcapUeegYaGBVVSYXguexuRN7A98pqTgoCB5JKPfL4DJJ5m6dReeK1q7E6sva/dz/d5/L0lDUmlTUSEhL3dHa0FKRnNBLzROV3FpQSEhL2Vu)
(official English text, published by SDAIA) applies to a chat like this one:

- **Article 1** lists Health Data among Sensitive Data, and defines Health Data to include data
  "related to Health Services received by that individual". An appointment request is health data.
- **Article 4** gives patients rights over their data, starting with being informed of the legal
  basis and purpose of collecting it, and access to it.
- **Article 20** requires the controller to notify the competent authority of a breach, and the
  patient when it could harm them.
- **Article 29** permits transferring personal data outside the Kingdom only for listed purposes and
  under conditions.

Health-sector regulators can add requirements of their own; the hospital's compliance team owns that
list. Nothing here is legal advice.

### Data residency

This demo runs on Cloudflare's global network and sends the chat text to Google's Gemini API.
Neither choice was made for data residency. A production deployment has to decide, with Article 29
in mind, where the chat text, the model, the logs and any backups may be processed and stored, and
pick the hosting and the model accordingly.

**Where the demo's data is.** Both of its databases are Cloudflare D1 databases in Cloudflare's
Western Europe region (`WEUR`, as `wrangler d1 info` reports): the receptionist's own (handoff
tickets, the chat log, usage counters and the integration log) and the Demo HIS (the fictional
clinic's FHIR resources). D1 was given no location, so it picked a region near where the databases
were created. It has no region in the Middle East: Cloudflare's
[data location page](https://developers.cloudflare.com/d1/configuration/data-location/) lists six
(two in North America, two in Europe, Asia-Pacific and Oceania) and says D1 does not run in the
Middle East. D1 cannot keep data in the Kingdom.

**If the data has to stay in the Kingdom:**

- **Less has to move than it seems.** Patients, slots and appointments are not in the receptionist's
  database: they stay in the hospital's own system, which the receptionist reaches over FHIR. What
  it stores itself is the list above, and it can stay small: the demo's nightly reset deletes the
  tickets, the chat log and the integration log, and the integration log masks names, phone numbers
  and visit reasons.
- **The Workers can stay on Cloudflare, with the database in a Saudi region.** Google Cloud's
  Dammam region (`me-central2`) is listed for
  [Cloud SQL for PostgreSQL](https://docs.cloud.google.com/sql/docs/postgres/locations) and for
  [Cloud Firestore](https://firebase.google.com/docs/firestore/locations). A Worker reaches Postgres
  through [Hyperdrive](https://developers.cloudflare.com/hyperdrive/) (Cloudflare has a
  [Cloud SQL guide](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/google-cloud-sql/)),
  and Firestore through its [REST API](https://docs.cloud.google.com/firestore/docs/use-rest-api).
  Cloud SQL fits this code better: its data is SQL tables, and Firestore stores documents.
- **Access to Dammam is restricted.** Google's
  [Dammam region access](https://docs.cloud.google.com/docs/dammam-region-access) page says
  customers based in Saudi Arabia buy it through Google's exclusive reseller in the Kingdom, and
  other customers need invoiced billing rather than a card.
- **Firebase has no single location.** Each product is placed on its own; Realtime Database, for
  one, runs only in Iowa, Belgium and Singapore
  ([its locations](https://firebase.google.com/docs/database/locations)).
- **Storing the data in the Kingdom is not the whole answer.** Requests still pass through
  Cloudflare's network, and the chat text still goes to the model's provider. Both belong to the
  decision above.

### Audit logs

The integration log is a start: every FHIR call, with method, path, status, timing and masked
bodies, tied to a conversation. Production needs more: an append-only, access-controlled record of
who did what, when, on whose behalf. FHIR has resources for this, such as
[`AuditEvent`](https://hl7.org/fhir/R4/auditevent.html) ("a record of an event made for purposes of
maintaining a security log"), which a hospital's FHIR server may already write for each call.

### Staff confirmation workflows

The demo books directly as `booked`. A hospital may prefer that AI-made bookings wait for a person.
FHIR's Appointment statuses already allow that:
[`proposed` and `pending`](https://hl7.org/fhir/R4/valueset-appointmentstatus.html) come before
`booked`. The receptionist would create the appointment as `pending`, tell the patient the clinic
will confirm, and staff would confirm in their own system, or in the dashboard.

### Monitoring

- Error rate and latency per operation from the integration log, with alerts on 5xx answers and
  timeouts (the dashboard already shows calls, errors and median times for the day).
- A daily check that the server's CapabilityStatement still lists what the adapter uses.
- The contract suite against the hospital's test environment, in CI, before every release.
- The evals before every prompt or model change, run several times per case, since the model is
  not deterministic.

## Saudi context

Saudi Arabia's national eClaims system is built on FHIR R4, according to the
[State of FHIR Survey 2026 country summary](https://packages.fhir.org/jurisdictions/SA) by Firely
and HL7 International. The same summary reports that FHIR is mandated. The summary does not name the
platform; Saudi Arabia's national platform for these transactions (eligibility checks, prior
authorizations and claims between providers and insurers) is [NPHIES](https://nphies.sa/about), run
under the leadership of the Council of Health Insurance.
