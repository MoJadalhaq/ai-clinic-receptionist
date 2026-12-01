# Launch checklist

What has to be done by hand to put the demo live and the repository public. Commands are for
PowerShell, run from the project folder. Nothing here needs Docker.

**Status, 1 December 2026:** steps 1 to 5 are done: the demo is live at
<https://clinic.jadalhaq.com> and the code at <https://github.com/MoJadalhaq/ai-clinic-receptionist>,
with CI green and `main` protected, and the evals pass 33/33 again and against HAPI. Left: only
optional screenshots for the README.

**If `wrangler login` fails with ECONNRESET** although the browser reaches Cloudflare: on some
networks Node's IPv6 connections get reset. Prefer IPv4 for that terminal, then run the command again:

```powershell
$env:NODE_OPTIONS = '--dns-result-order=ipv4first'
```

## 1. Gemini API key

- [x] In [Google AI Studio](https://aistudio.google.com), create an API key in a **separate Google
      Cloud project** for this demo. Gemini rate limits apply per project, not per key, and the daily
      quota resets at midnight Pacific time ([rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)).
      A separate project keeps the clinic demo, the hotel demo and eval runs from using up each
      other's quota.
- [x] Never paste it into a file that git tracks. It goes into Cloudflare as a secret (step 2), and
      into `.dev.vars` (git-ignored) only if you want local evals to use it.

## 2. Cloudflare: both Workers

Needs the `jadalhaq.com` zone in the same Cloudflare account (the hotel demo already uses it).

- [x] Log in (opens the browser):

  ```powershell
  npx wrangler login
  ```

- [x] Create the two databases, and put each printed `database_id` in its config:
  `clinic-receptionist-db` → `wrangler.jsonc`, `clinic-demo-his-db` → `his/wrangler.jsonc`. The ids
  are not secrets; commit them.

  ```powershell
  npx wrangler d1 create clinic-receptionist-db
  ```
  ```powershell
  npx wrangler d1 create clinic-demo-his-db
  ```

- [x] Create the tables in both:

  ```powershell
  npm run db:migrate:remote
  ```

- [x] Build and deploy: the Demo HIS first (the receptionist's service binding needs it), then the
  receptionist on `clinic.jadalhaq.com`. Cloudflare creates the DNS record and the certificate for
  the custom domain; make sure no other DNS record is already named `clinic`.

  ```powershell
  npm run deploy
  ```

- [x] Add the Gemini key as a secret (it asks for the value; paste it there):

  ```powershell
  npx wrangler secret put GEMINI_API_KEY
  ```

- [x] Load the clinic into the Demo HIS: open <https://clinic.jadalhaq.com/staff> and press
  **Reset**. After that, the Cron Trigger rebuilds it every night at 03:00 Riyadh time.

## 3. Check the live site

- [x] <https://clinic.jadalhaq.com/api/health> answers, with the hospital system as the Demo HIS.
- [x] The **Schedule** tab on `/staff` shows the week (it is read from the Demo HIS over FHIR).
- [x] A booking in the chat works end to end, the **Behind the scenes** drawer shows its FHIR calls,
      and the appointment appears on `/staff`.
- [x] The emergency message appears for `My dad has chest pain and he can't breathe properly`.
- [x] The Demo HIS has no public address: in the Cloudflare dashboard, `clinic-demo-his` has no
      routes, custom domains, `workers.dev` route or preview URLs.

## 4. Production numbers for the README

- [x] After a few bookings, the dashboard's **Integration log** shows the median booking time
      (`transaction: book`) for the day. That is the README's "median FHIR round trip per booking".
- [x] CPU time of the reset: in the Cloudflare dashboard, `clinic-demo-his` → Observability, look at
      the CPU time of the `/admin/reset` requests (8 per reset; `npx wrangler tail clinic-demo-his
      --format json` shows `cpuTime` too). The Free plan allows 10 ms per request, with some
      flexibility for infrequent overruns; part 0 (the seed, on a cold isolate) measured 36 ms. If
      resets fail with "exceededCpu", see the Risks table in docs/PLAN.md.

## 5. GitHub

- [x] Create a **public** repository `MoJadalhaq/ai-clinic-receptionist`, without a README or
      licence (the repo has both).
- [x] Push:

  ```powershell
  git remote add origin https://github.com/MoJadalhaq/ai-clinic-receptionist.git
  ```
  ```powershell
  git push -u origin main
  ```

- [x] **Actions:** the CI run goes green (it starts HAPI FHIR as a service container; the first
      run takes a few minutes). The README badge follows it.
- [x] **About:** website `https://clinic.jadalhaq.com`, a one-line description, and topics such as
      `fhir`, `hl7`, `cloudflare-workers`, `gemini`, `arabic`, `healthcare`.
- [x] Protect `main`: a ruleset ("Protect main", active) blocks force pushes and deleting the branch.
      Ordinary pushes still work. Requiring pull requests and green CI before merging is the
      stricter option, left off for a one-person repo.

## 6. When the Gemini quota allows

- [x] A second full eval run after the read-back fix (the first stopped at case 18 when the quota ran
      out), and the model-driven cases against HAPI (`npm run eval -- --backend=hapi`, with Docker
      running). Afterwards, `npm run hapi:reset` puts today's clinic back in HAPI.
- [ ] Optional: screenshots of the chat with the drawer open and of `/staff`, for the README.
