# Eval results

- **Model:** `gemini-3.5-flash-lite` (thinking: model default)
- **Hospital system:** `MemorySchedulingSystem` (the in-memory demo clinic)
- **Run:** 2026-12-01 01:05 UTC, 2.2 min, 30 model calls (0 retried after a 429 or 503)
- **Clock frozen at:** Tuesday 2026-12-08, 10:00 in Riyadh
- **Result: 5/5 runs passed (each case 5 times)**

Every check is deterministic: expected tool calls and arguments, tools that must refuse or must not
succeed, bookings only after the final "yes", reply language, key facts, text that must not leak, and
(for every case) no invented appointment reference. Cases are in [cases.json](cases.json); run them
with `npm run eval`.

| Category | Passed |
|---|---|
| existing | 5/5 |

| Language | Passed |
|---|---|
| english | 5/5 |

| # | Case | Language | Result | Failed checks |
|---|---|---|---|---|
| 1 | `reschedule-en` | english | PASS |  |
| 2 | `reschedule-en` | english | PASS |  |
| 3 | `reschedule-en` | english | PASS |  |
| 4 | `reschedule-en` | english | PASS |  |
| 5 | `reschedule-en` | english | PASS |  |

## Failed conversations

None.
