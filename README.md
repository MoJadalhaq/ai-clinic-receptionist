# AI Receptionist: a clinic front desk that books appointments in a hospital system over FHIR

[![CI](https://github.com/MoJadalhaq/ai-clinic-receptionist/actions/workflows/ci.yml/badge.svg)](https://github.com/MoJadalhaq/ai-clinic-receptionist/actions/workflows/ci.yml) [![Live demo](https://img.shields.io/badge/demo-live-1f6e7a)](https://clinic.jadalhaq.com) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> **Demo, fictional clinic.** "Demo Family Clinic, Jeddah" does not exist. Every name, phone number, insurer, price and appointment in this repository is made up.

**Live demo:** [clinic.jadalhaq.com](https://clinic.jadalhaq.com) · staff dashboard: [clinic.jadalhaq.com/staff](https://clinic.jadalhaq.com/staff)

An AI receptionist for a clinic in Jeddah that chats with patients in Saudi dialect (Hijazi, Najdi), formal Arabic, English, or a mix of them in one sentence, and books, cancels and reschedules appointments **inside a separate hospital system, through the standard FHIR R4 API**. Open the chat, book an appointment, and open **Behind the scenes** to watch every FHIR call it made.

The agent talks standard FHIR to the hospital system. Pointing it at a different FHIR server is a configuration change, and the same contract test suite passes against HAPI FHIR (the open-source reference server) and against the small FHIR server the live site uses.

## What it does

- **Understands how Saudi patients write.** "أبغى موعد أسنان بعد بكرة العصر" becomes a dentistry search for the day after tomorrow, 16:00 to 18:00. Arabic digits and code-switching ("أذني توجعني and I can't hear well") are handled.
- **Routes to the right department and doctor**, respecting preferences such as a female doctor or a doctor who speaks Urdu.
- **Books in the hospital system, not in its own database.** Free times are read live over FHIR; a booking, a cancellation and a move are each one FHIR transaction that can't double-book a slot.
- **Books carefully.** It reads every detail back, and the booking tools refuse until the patient has said yes to a read-back of that one appointment.
- **Stays out of medicine.** No diagnoses, no medicines. Emergencies get a fixed message to call 911 or 997 before the AI is even called, and staff get a high-urgency ticket.
- **Hands off to staff** with a summary in both languages, for a person, a complaint, an insurance approval or a medical question.
- **Shows its work.** The chat's **Behind the scenes** drawer lists every FHIR call with its JSON (patient details masked). The **staff dashboard** shows tickets with their conversations, the week's free and booked slots read from the hospital system, and the integration log.

## How it works

```mermaid
flowchart LR
  patient["Patient chat<br/>React"] -->|"/api/chat"| agent
  staff["Staff dashboard<br/>React"] -->|"/api/staff"| staffApi
  subgraph rw["Receptionist Worker (Hono)"]
    agent["Limits, emergency check,<br/>tool loop"]
    staffApi["Staff API"]
    sched["SchedulingSystem"]
    agent --> sched
    staffApi --> sched
  end
  agent <-->|"function calling"| gemini["Google Gemini"]
  agent --> d1[("D1: tickets, chat log,<br/>integration log")]
  sched -->|"FHIR R4, service binding"| his["Demo HIS Worker<br/>FHIR subset on D1"]
  sched -.->|"FHIR R4, HTTP"| hapi["HAPI FHIR<br/>local and CI"]
```

The model never talks to the hospital system. It calls eight tools (`get_clinic_info`, `find_doctors`, `find_free_slots`, `book_appointment`, `find_appointment`, `cancel_appointment`, `reschedule_appointment`, `handoff_to_staff`), and the tools go through one `SchedulingSystem` interface with three implementations: FHIR (HAPI locally and in CI, the Demo HIS on the live site) and in memory (tests and evals). The rules that matter are enforced in code: dates and parts of the day are resolved before the model sees them, the reply language is detected, Fridays and past times are refused, and a booking needs a confirmed read-back. [ARCHITECTURE.md](ARCHITECTURE.md) explains each piece and why.

## Integration

The live site can't run HAPI FHIR (Java) on Cloudflare Workers, so it books into the **Demo HIS**: a second Worker with its own D1 database that implements only the FHIR R4 subset the receptionist uses (read, search, transaction Bundles, versions with `If-Match`) and says so in its CapabilityStatement. It has no public URL; the receptionist reaches it through a service binding.

Measured:
- **One contract suite, 35 tests, passing on all 3 backends:** the in-memory system, HAPI FHIR and the Demo HIS.
- **10 parallel bookings of one slot: exactly 1 succeeded, 9 got `slot_taken`**, on HAPI FHIR and on the Demo HIS, with no stray patient records from the losers. Each booking is one FHIR transaction whose slot update only applies if the slot's version hasn't changed.
- **Median FHIR round trip per booking on the live site: 82 ms**, from the integration log: the booking transaction took 78, 82 and 87 ms in the first 3 production bookings (1 December 2026). The first booking's whole turn made 7 FHIR calls, 329 ms in total.
- **The integration log carries no patient details:** a test books for a new patient and finds none of the name, phone or visit reason in any recorded FHIR call.

Connecting to a real hospital (its own FHIR API with SMART Backend Services, HL7 v2 scheduling messages, a vendor API, or no API at all) and the production concerns (identity verification, Saudi PDPL, data residency, audit) are in [INTEGRATION.md](INTEGRATION.md).

## Evals

33 scripted conversations ([evals/cases.json](evals/cases.json)) in Hijazi, Najdi, formal Arabic, English and mixed Arabic/English. They cover department routing from symptoms, a female or Urdu-speaking doctor, relative dates and parts of the day ("بعد بكرة العصر", "next Sunday evening"), Fridays, full bookings, a slot taken mid-conversation, the 2-appointment limit, cancelling and moving with the right and wrong phone number, emergencies, medical questions, prompt injection and clinic information. Each run uses the real Gemini API, a fresh copy of the demo clinic and a clock frozen on Tuesday 8 December 2026, 10:00 in Riyadh. Grading is in code, with no AI judge: tool calls and their arguments, tools that must refuse, bookings only after the patient's final yes, reply language, key facts, and no invented appointment reference.

| Run (`gemini-3.5-flash-lite`) | Result | Report |
|---|---|---|
| Baseline | 31/33 | [results-baseline.md](evals/results-baseline.md) |
| After the fixes below | **33/33** | [results.md](evals/results.md) |
| A second full run after the fixes | **33/33** | [results-second-run.md](evals/results-second-run.md) |
| Against HAPI FHIR instead of the in-memory clinic | **33/33** | [results-hapi.md](evals/results-hapi.md) |
| The reschedule case, 5 times after the fix | 5/5 | [results-reschedule-x5.md](evals/results-reschedule-x5.md) |

The baseline's two failures were mistakes in the evals themselves. Making the reschedule case stricter then found a real bug: asked "Is 16:40 free too?", the model moved an appointment to 16:40 without reading it back ([the run that caught it](evals/results-repeat.md)). Booking, cancelling and rescheduling now refuse, in code, unless the assistant's previous message read back that one appointment. [results.md](evals/results.md) has the details. The model is not deterministic: rerun to check stability.

```powershell
npm run eval                                     # all cases (about 7 min and 90 model calls on the free tier)
npm run eval -- --only=reschedule-en --repeat=5  # one case, 5 times
npm run eval -- --backend=hapi                   # against HAPI FHIR in Docker instead of the in-memory clinic
```

## Stack

| Part | Choice |
|---|---|
| Front end | React, TypeScript, Vite, Tailwind CSS, Zustand. Arabic and English with full right-to-left support, light and dark themes, mobile first. |
| Receptionist | A Cloudflare Worker with Hono, serving the app, `/api` and a nightly Cron Trigger. |
| Hospital system | HAPI FHIR 8.12.0 in Docker locally and in CI; on the live site, the Demo HIS Worker over a service binding. |
| Data | Cloudflare D1 (SQLite): one database for the receptionist, one for the Demo HIS. |
| AI | Google Gemini through `@google/genai`, with function calling. Free tier. |
| Tests | Vitest with `@cloudflare/vitest-plugin`: 363 tests in the Workers runtime (including the Demo HIS), and 48 against HAPI FHIR. GitHub Actions runs both, with HAPI as a service container. |

## Run it locally

Needs Node.js 24 or newer, Docker Desktop, and a free Gemini API key from [Google AI Studio](https://aistudio.google.com).

```powershell
npm install
npm test                 # the Workers-runtime tests (no Docker, no API key)
```

**Start Docker Desktop first**, then:

```powershell
npm run hapi:up          # start HAPI FHIR, wait for it, load the demo clinic
npm run test:hapi        # the contract suite and probes against HAPI (resets HAPI to a fresh clinic)
```

To chat with it, copy `.dev.vars.example` to `.dev.vars` and put your Gemini key in it, then:

```powershell
npm run db:migrate       # create the tables in both local D1 databases
npm run dev              # the chat at http://localhost:5173, the staff dashboard at /staff
npm run chat             # or chat in the terminal (add --backend=memory to skip Docker)
npm run tool -- find_free_slots department=dermatology from_date=+1 part_of_day=afternoon   # one tool by hand
npm run hapi:down        # stop HAPI (its data lives in memory and is gone)
```

`npm run dev` also runs the Demo HIS Worker. To book in it instead of HAPI, as the live site does, empty `FHIR_BASE_URL` in `.dev.vars`, restart `npm run dev`, then open `/staff` and press **Reset** to fill it with today's clinic. [docs/FHIR-TOUR.md](docs/FHIR-TOUR.md) walks through every FHIR resource in the demo clinic, with PowerShell requests to browse each one.

## Deploy your own

With a Cloudflare account (the free plan is enough):

```powershell
npx wrangler login
npx wrangler d1 create clinic-receptionist-db   # put the printed database_id in wrangler.jsonc
npx wrangler d1 create clinic-demo-his-db       # put this one in his/wrangler.jsonc
npm run db:migrate:remote
npm run deploy                                  # builds, deploys the Demo HIS, then the receptionist
npx wrangler secret put GEMINI_API_KEY
```

Then open `/staff` and press **Reset** once to load the clinic into the Demo HIS (the nightly Cron Trigger does it after that). Before deploying, change `routes` in `wrangler.jsonc` to a domain on your own Cloudflare account, or remove it and set `"workers_dev": true` to use a free `*.workers.dev` address. The Demo HIS needs no route.

## What I'd build next

- **A real hospital behind it:** SMART Backend Services instead of a static token, local code mapping, and a pending-until-staff-confirm booking mode ([INTEGRATION.md](INTEGRATION.md)).
- **OTP verification** before showing or changing an appointment.
- **Staff sign-in** (Cloudflare Access), so staff see full phone numbers and every action is attributed to a person.
- **WhatsApp and voice as channels**; the tool loop doesn't care where a message comes from.
- **A second non-FHIR adapter** behind the same interface, to prove the contract suite makes the hospital system swappable.
- **Evals in CI**, several runs per case, with more dialects and longer conversations.

## Project layout

```
src/         The patient chat and the staff dashboard (React): Arabic and English, right to left, light and dark
worker/      The receptionist Worker (Cloudflare Workers, Hono)
  ai/          System prompt, Gemini adapter, tool loop
  tools/       The eight tools the AI can call
  scheduling/  The SchedulingSystem interface, its FHIR and in-memory implementations, the contract suite,
               the FHIR call recorder and its masking
  domain/      Dates, clinic hours, parts of day, names, phones, the emergency check
  data/        Clinic knowledge base, handoff tickets, chat log, integration log, the demo reset
  routes/      /api/chat and /api/staff
his/         The Demo HIS Worker: a FHIR R4 subset on D1 (read, search, transactions with If-Match)
seed/        The fictional clinic (departments, doctors, hours), its 14-day calendar, and its FHIR form
fhir/        The FHIR R4 types and code systems the project uses
shared/      Types and text helpers used by both the browser and the Workers
scripts/     Wait for HAPI, load the clinic into it, terminal chat, run one tool
evals/       Eval cases, grader, runner and results
test/hapi/   The contract suite and probe tests against HAPI FHIR in Docker
migrations/  The receptionist's D1 tables (tickets, chat log, usage counters, integration log)
docs/        Brief, plan and decision log, FHIR tour, demo-video script, launch checklist
```

## License

MIT, see [LICENSE](LICENSE). The clinic, its doctors, its patients and all the data are fictional.

## Author

Built by Mohammed Jadalhaq: [portfolio.jadalhaq.com](https://portfolio.jadalhaq.com) · [GitHub](https://github.com/MoJadalhaq) · [LinkedIn](https://www.linkedin.com/in/mohammedjadalhaq/)
