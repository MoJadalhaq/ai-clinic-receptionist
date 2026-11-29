# AI Receptionist: a clinic front desk that books appointments in a hospital system over FHIR

> **Demo, fictional clinic.** "Seaside Demo Clinic, Jeddah" does not exist. Every name, phone number, insurer, price and appointment in this repository is made up.

An AI receptionist for a clinic in Jeddah that chats with patients in Saudi dialect (Hijazi, Najdi), formal Arabic, English, or a mix of them, and books, cancels and reschedules appointments **inside a separate hospital system through the standard FHIR R4 API**. It runs against HAPI FHIR (the open-source reference server) locally and a small FHIR server of its own on the live site.

**Status: Phase 2 of 6.** The receptionist can find doctors and free slots and book, cancel and reschedule appointments in a FHIR server, behind one `SchedulingSystem` interface. The agent, the chat and the live demo come in later phases. The plan and the decision log are in [docs/PLAN.md](docs/PLAN.md).

Measured so far:
- **One contract suite, 33 tests, passing on 2 backends:** the in-memory system and HAPI FHIR. The third, a small FHIR server for the live site, comes in Phase 4.
- **10 parallel bookings of one slot: exactly 1 succeeded, 9 got `slot_taken`**, on HAPI FHIR, with no stray patient records from the losers. Each booking is one FHIR transaction whose slot update only applies if the slot's version hasn't changed.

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

[docs/FHIR-TOUR.md](docs/FHIR-TOUR.md) walks through every FHIR resource in the demo clinic, with PowerShell requests to browse each one.

## Project layout

```
seed/        The fictional clinic (departments, doctors, hours), its 14-day calendar, and its FHIR form
fhir/        The FHIR R4 types and code systems the project uses
worker/      The receptionist Worker (Cloudflare Workers, Hono)
  scheduling/  The SchedulingSystem interface, its FHIR and in-memory implementations, the contract suite
scripts/     Wait for HAPI, load the clinic into it
test/hapi/   The contract suite and probe tests against HAPI FHIR in Docker
migrations/  The receptionist's own D1 tables (tickets, chat log, usage counters)
docs/        Brief, plan and decision log, FHIR tour
```

## License

MIT, see [LICENSE](LICENSE). The clinic, its doctors, its patients and all the data are fictional.

## Author

Built by Mohammed Jadalhaq: [jadalhaq.com](https://jadalhaq.com) · [GitHub](https://github.com/MoJadalhaq) · [LinkedIn](https://www.linkedin.com/in/mohammedjadalhaq/)
