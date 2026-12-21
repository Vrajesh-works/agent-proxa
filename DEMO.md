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

Set up before recording: `npm run serve` running; Chrome with the extension loaded unpacked from `proxa-extension/`;
a terminal in the repo; the browser at `http://localhost:8080/app/#/home?e2e=1` (local test mode: synthetic Test User,
seeded Replay model, labeled on every screen). Use the fictional sample resume, never a real one. The in-app
fabrication switch no longer exists (removed in C12), so the failure scenes run in the terminal.

| Time | Show | Where it lives |
|---|---|---|
| 0:00 | What Proxa is; it never submits; the Test mode banner (say it is a seeded stand-in) | `README.md` |
| 0:25 | Profile, Master resume: Paste the sample resume, Read my resume, the review screen, Confirm | G2, `core/master.js` |
| 0:55 | Jobs: Find jobs, the ranked list, a filter acting at once | tool `search_jobs`, `finder.js` |
| 1:25 | Create resume on one job; the Agent session's Log tab: started, overlap, asked the model, answered, check passed, ready; open the exact prompt | the loop, `core/agent.js`; tools through `core/policy.js` |
| 2:10 | Approve on the job page; the approval as a step in the log | G3, `core/gate.js` |
| 2:35 | Terminal: `node controlled-failure/trigger.js --mode seeded`: the injected instruction, C1 catching the invented tool, the one repair, the stop reason and the call budget | controlled failure; C1 `core/trace.js` |
| 3:25 | Terminal: `npm run eval`: 26 deliberate failure cases, 22 caught, 4 known gaps stated | `eval/` |
| 4:05 | Extension side panel on a job form: what Fill will enter, then Fill, the report, and that Submit stays the user's click (skip Fill if not shown live, and say so) | G4, `proxa-extension/fill.js` |
| 4:40 | Tracker; close on one item from Not checked | `SIGNOFF.md` |
