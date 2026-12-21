# Demo

The recording is Vrajesh's: narrated by him, five minutes or less. The video file is not in git.

| | |
|---|---|
| Link | _(to add)_ |
| File name | _(to add)_ |
| SHA-256 | _(to add: PowerShell `Get-FileHash <file> -Algorithm SHA256`)_ |
| Recorded | _(date)_ |
| Model in the recording | _(the real model through the connector, or local test mode with the seeded Replay model; say which on screen)_ |

## A plan that shows the loop, the tools and the gate (drafted by Claude, Vrajesh adapts it)

| Time | Show | Where it lives |
|---|---|---|
| 0:00 | What Proxa is, and that it never submits | `README.md` |
| 0:30 | Profile, master resume confirmed; a typed claim not in the upload is flagged | G2, `core/master.js` `checkMasterSource` |
| 1:00 | Jobs: one search, filters act at once | `finder.js`, tool `search_jobs` |
| 1:40 | Agent session: observe, decide, act, record, stop; the budget and the stop reason; the policy log of allowed and denied tool calls | `core/agent.js`, `core/policy.js` |
| 2:30 | A draft that fails C1 (seeded fabrication in test mode) and the one repair | `core/trace.js`, failure case F22 |
| 3:10 | The job page: approve, then change the master and show the approval voided | G3, `core/gate.js` |
| 3:50 | Apply with autofill on a form: Fill, the report of what it filled and left, and the user's own Submit | G4, `proxa-extension/fill.js` |
| 4:30 | Tracker; close on what was not checked | `SIGNOFF.md` |
