# Proxa

A resume for every job, built only from your own. By Vrajesh Nasit, 2026.

You sign in with Google and upload your resume once. Proxa turns it into a **master resume** that you check and
confirm. You set the jobs you want. Proxa reads public job boards (Greenhouse, Lever, Ashby), keeps the jobs that pass
your criteria and share enough skills with your master, and asks Claude to write a resume for each one from master
facts only. Code, not the model, checks every line against the master. Every resume then waits for you to approve,
refuse or defer it. Proxa never applies, sends or posts anything.

There is no Proxa server. The web app is static files; your data stays in your browser; Claude runs under your own
Claude Code sign-in through a small local connector.

## Requirements

- Node.js 22 or newer, Git, Chrome 116 or newer.
- For the real model: Claude Code installed and signed in (`claude auth login`). Not needed for the demo.

## Run it (5 minutes, no Claude needed)

```
git clone https://github.com/Vrajesh-works/proxa.git
cd proxa
npm test            # 73 tests, no network
npm run eval        # 26 deliberate failure cases, no network
npm run serve       # http://localhost:8080
```

Open http://localhost:8080/ and click **Try the demo**. The demo account is a fictional person (Alex Rivera) and uses
the **Replay model**: a seeded stand-in for Claude, labeled on every screen, that copies master lines without rewording.
The jobs are real public postings read live. In the demo you can:

1. Open **Find and tailor**, press Run, and watch the step log and the stop reason.
2. Open **Jobs**, then a job: the resume, where each line came from, and the job text. Approve it; Download PDF
   turns on.
3. Edit the master (Master resume, Edit) and go back: the approval no longer counts and Download is off.
4. In Settings, tick "Replay adds one invented tool to its first answer" and run again: each first draft adds a tool
   the master lacks, the check catches it, and one repair fixes it.

## Use your own resume with Claude

1. `chrome://extensions`, turn on Developer mode, **Load unpacked**, choose the `proxa-extension` folder.
2. Install the connector, then restart Chrome:
   - Windows: `powershell -ExecutionPolicy Bypass -File proxa-connector\install.ps1`
   - macOS or Linux: `sh proxa-connector/install.sh`
3. Click the Proxa toolbar icon. The side panel should say it is connected with your Claude plan; if it says
   "Not signed in", use its **Sign in to Claude** button (Anthropic's own sign-in).
4. In the app, Settings, choose **Claude**. Upload your resume on the Master resume page, check it, Confirm.

Google sign-in needs a Google OAuth client ID in `proxa-web/js/config.js` (Google Cloud Console, Credentials, OAuth
client ID, Web application, authorized JavaScript origins `http://localhost:8080` and the Pages origin). Without one,
the sign-in screen says so and the demo still works.

## Evaluation and evidence

| Command | What it does |
|---|---|
| `npm test` | Contract, security and web tests (`tests/`) |
| `npm run eval` | 26 deliberate failure cases (`eval/failures/cases.json`), each against the real code |
| `npm run eval:live` | The frozen prompt on the 11 held-out postings through your Claude Code; raw outputs to `evidence/raw/` |
| `node controlled-failure/trigger.js --mode seeded` (or `--mode live`) | The controlled failure, see `controlled-failure/PREDICTION.md` |

## What is where

| Path | What |
|---|---|
| `proxa-web/` | The product: landing page, app (`app/index.html`, `js/app.js`), core logic (`js/core/`) |
| `proxa-web/js/core/` | Pure modules shared with the tests: check (`trace.js`), gate (`gate.js`), policy (`policy.js`), loop (`agent.js`), matching (`criteria.js`), master (`master.js`), renderer (`render.js`) |
| `proxa-extension/` | Chrome extension: passes Claude requests from the app to the connector. Opens no tabs, reads no pages |
| `proxa-connector/` | Native messaging host: runs your own `claude -p` with tools off |
| `docs/CONTRACT.md` | The contract, written before the core code |
| `tests/`, `evidence/` | Tests and saved red/green runs, E2E screenshots |
| `eval/`, `controlled-failure/` | Evaluation and the controlled failure |
| `audit/` | Independent review findings |
| `packet/` | The ten course documents |

## Status, 2026-12-20

What ran: the tests (73 of 73), the fixture eval (26 cases: 21 caught, 5 known gaps missed), a Playwright E2E run of
the demo path (`evidence/e2e/`), and one dev-split live call through the connector. The held-out live eval, the
controlled failure, the stranger run and Google sign-in with a real client ID are recorded in their own files once run.

## Changed since the October pitch

The pitch described Early Bird. The final project is Proxa instead: Vrajesh's decision on 2026-12-20, building on an
app they had started before the course project. The baseline import is commit `badf31a`; everything after it was built
for this project.

## Credits

See `SOURCES.md`. Proxa is not affiliated with Anthropic or Google.
