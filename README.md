# AI Receptionist: a clinic front desk that books appointments in a hospital system over FHIR

> **Demo, fictional clinic.** "Seaside Demo Clinic, Jeddah" does not exist. Every name, phone number, insurer, price and appointment in this repository is made up.

An AI receptionist for a clinic in Jeddah that chats with patients in Saudi dialect (Hijazi, Najdi), formal Arabic, English, or a mix of them, and books, cancels and reschedules appointments **inside a separate hospital system through the standard FHIR R4 API**. It runs against HAPI FHIR (the open-source reference server) locally and a small FHIR server of its own on the live site.

**Status: Phase 4 of 6.** The receptionist works end to end: a patient chats in Arabic or English, and the AI finds the right department and doctor, then books, cancels or moves appointments in the hospital system, with every rule that matters enforced in code. Emergencies get a fixed message (call 911 or 997) before the AI is even called. A **Behind the scenes** drawer shows every FHIR call a chat made, and a **staff dashboard** shows handoff tickets with their conversations, the week's schedule read live from the hospital system, and the integration log. The hospital system is HAPI FHIR locally, or the **Demo HIS**: a second Worker that implements a small, honest subset of FHIR R4 on D1 and has no public URL. Evals and the live deployment come next. The plan and the decision log are in [docs/PLAN.md](docs/PLAN.md).

Measured so far (in tests):
- **One contract suite, 35 tests, passing on all 3 backends:** the in-memory system, the Demo HIS and HAPI FHIR.
- **10 parallel bookings of one slot: exactly 1 succeeded, 9 got `slot_taken`**, on HAPI FHIR and on the Demo HIS, with no stray patient records from the losers. Each booking is one FHIR transaction whose slot update only applies if the slot's version hasn't changed.
- **The integration log carries no patient details:** a test books for a new patient and finds none of the name, phone or visit reason in any recorded FHIR call.

## Run it locally

Needs Node.js 24 or newer and Docker Desktop.

```powershell
npm install
npm test                 # unit tests, in the Workers runtime (no Docker needed)
```

With Docker Desktop running:

```powershell
npm run hapi:up          # start HAPI FHIR, wait for it, load the demo clinic
npm run test:hapi        # the contract suite and probe tests against HAPI (resets HAPI to a fresh clinic)
npm run hapi:down        # stop it (the data lives in memory and is gone)
```

To chat with it, copy `.dev.vars.example` to `.dev.vars` and add a free Gemini API key from [Google AI Studio](https://aistudio.google.com), then:

```powershell
npm run db:migrate       # create the tables in both local D1 databases (receptionist and Demo HIS)
npm run dev              # the patient chat at http://localhost:5173, the staff dashboard at /staff
npm run chat             # or chat in the terminal (add --backend=memory to skip Docker)
npm run tool -- find_free_slots department=dermatology from_date=+1 part_of_day=afternoon   # one tool by hand
```

`npm run dev` also runs the Demo HIS Worker. To book in it instead of HAPI, as the live site does, empty `FHIR_BASE_URL` in `.dev.vars`, restart `npm run dev`, then open `/staff` and press **Reset** to fill it with today's clinic.

[docs/FHIR-TOUR.md](docs/FHIR-TOUR.md) walks through every FHIR resource in the demo clinic, with PowerShell requests to browse each one.

## Project layout

```
seed/        The fictional clinic (departments, doctors, hours), its 14-day calendar, and its FHIR form
fhir/        The FHIR R4 types and code systems the project uses
src/         The patient chat and the staff dashboard (React, Tailwind): Arabic and English, right to left, light and dark
worker/      The receptionist Worker (Cloudflare Workers, Hono)
  ai/          System prompt, Gemini adapter, tool loop
  tools/       The eight tools the AI can call
  scheduling/  The SchedulingSystem interface, its FHIR and in-memory implementations, the contract suite,
               the FHIR call recorder and its masking
  domain/      Dates, clinic hours, parts of day, names, phones, the emergency check
  data/        Clinic knowledge base, handoff tickets, chat log, integration log, the demo reset
  routes/      /api/chat and /api/staff
his/         The Demo HIS Worker: a FHIR R4 subset on D1 (read, search, transactions with If-Match)
scripts/     Wait for HAPI, load the clinic into it, terminal chat, run one tool
test/hapi/   The contract suite and probe tests against HAPI FHIR in Docker
migrations/  The receptionist's own D1 tables (tickets, chat log, usage counters, integration log)
docs/        Brief, plan and decision log, FHIR tour
```

## License

MIT, see [LICENSE](LICENSE). The clinic, its doctors, its patients and all the data are fictional.

## Author

Built by Mohammed Jadalhaq: [jadalhaq.com](https://jadalhaq.com) · [GitHub](https://github.com/MoJadalhaq) · [LinkedIn](https://www.linkedin.com/in/mohammedjadalhaq/)
