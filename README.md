# Proxa

A resume for every job, built only from your own. By Vrajesh Nasit, 2026.

You sign in with Google and upload your resume once. Proxa turns it into a **master resume** that you check and
confirm. You set the jobs you want. Proxa reads public job boards (Greenhouse, Lever, Ashby), keeps the jobs that pass
your criteria and share enough skills with your master, and asks Claude to write a resume for each one from master
facts only. Code, not the model, checks every line against the master. Every resume then waits for you to approve,
refuse or defer it. For an approved resume, the Proxa extension can fill the employer's application form (your contact
details and the resume file) when you click Fill. Proxa never submits, applies, sends or posts anything: you check the
form and submit it yourself.

There is no Proxa server. The web app is static files; your data stays in your browser; Claude runs under your own
Claude Code sign-in through a small local connector.

## Requirements

- Node.js 22 or newer, Git, Chrome 116 or newer.
- For the real model: Claude Code installed and signed in (`claude auth login`). Not needed for the demo.

## Run it (5 minutes, no Claude needed)

```
git clone https://github.com/Vrajesh-works/agent-proxa.git
cd agent-proxa
npm test            # 86 tests, no network
npm run eval        # 26 deliberate failure cases, no network
npm run serve       # http://localhost:8080
```

Open http://localhost:8080/ and click **Try the demo**. The demo account is a fictional person (Alex Rivera) and uses
the **Replay model**: a seeded stand-in for Claude, labeled on every screen, that copies master lines without rewording.
The jobs are real public postings read live. In the demo you can:

1. Open **Find and tailor**, press Run, and watch the step log and the stop reason.
2. Open **Jobs**, then a job: the resume, where each line came from, and the job text. Approve it; Download PDF
   turns on and saves the resume as a PDF file. Autofill turns on too when the extension is installed.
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

## Autofill an application form

Works on any https application form, with the extension loaded (step 1 above). Draft answers also needs Claude
(the connector, or an API key in the side panel).

1. Once, on the app's **Profile** page, answer what a resume cannot: work authorization, sponsorship, relocation, start
   date, salary, and the voluntary self-identification questions (each stays "Decline to answer" until you change it).
2. On an approved job, click **Autofill**. Proxa hands the extension the approved PDF, your contact details, history and
   Profile answers, and opens the form when it knows the address (Greenhouse, Lever, Ashby). Otherwise open the job's
   application form yourself.
3. Open the Proxa side panel on that tab. It shows what it will fill; **View resume** opens the exact PDF. The first
   click asks Chrome to allow Proxa on https sites; Proxa reads a page only when you click.
4. Optional: click **Draft answers**. Claude drafts the open questions on the page from your master resume only, and
   each draft goes through the truthfulness check. A flagged draft cannot be kept until you rewrite it. Keep the ones
   you want.
5. Click **Fill this tab**. Proxa checks the page is the job's form (or names the job's company), fills only empty
   fields (contact, each experience and education section the form shows, your Profile answers and kept answers),
   picks an option only when exactly one matches, never ticks a checkbox, attaches the resume, outlines what it filled,
   and lists what it left for you.
6. Answer the rest yourself, check every field, and submit the form yourself. Proxa never submits.

Google sign-in needs a Google OAuth client ID in `proxa-web/js/config.js` (Google Cloud Console, Credentials, OAuth
client ID, Web application, authorized JavaScript origins `http://localhost:8080` and `https://proxafor.me`). Without one,
the sign-in screen says so and the demo still works.

The hosted copy is https://proxafor.me/ (GitHub Pages). It runs the demo with no install; with the extension it
also connects to Claude and autofills, like the local copy. The extension never trusts the shared github.io origin (S12).

## Score a job and tailor it in one click

Works with the extension loaded and your master resume confirmed in the app. The app gives the extension a copy of your
master and criteria, kept on this device only and dropped when you sign out or delete your data.

1. Open any job posting, open the Proxa side panel and click **Read this job**. Proxa reads the posting's structured
   job data, or the page text when a site has none (and says so). Nothing is stored yet.
2. The panel shows the skill overlap with your master, the skills you have, the ones the posting names that your
   master does not show, and the screen notes: years asked, no sponsorship, or why your criteria would skip it. No
   model call. The gaps are for you to judge; Proxa never adds them to a resume.
3. Click **Tailor in Proxa**. The app opens, writes a resume for that job with the same prompt, truthfulness check and
   single repair as Find and tailor, and opens it for your approval. A job your criteria would skip is saved as skipped;
   click **Tailor this job** on its page if you want it anyway.

## Find matches in the feed

The **Feed** page reads the public company boards on your criteria and ranks the jobs that pass your screens by how
many of the skills each posting names are in your master resume. Finding them makes no Claude call. Each row shows the
overlap, the skills you have and, dashed, the ones the posting names that your master does not show: gaps for you to
judge, never added to a resume. **Tailor** writes a resume for one job and opens it for your decision; a job you
already have shows **Open**. The last search is kept until you run another.

## Track your applications

The **Tracker** page shows every job whose resume you approved, in columns: Approved, Applied, Interviewing, Offer and
Closed. Proxa never applies, so a job moves only when you move it: with the menu on its card, on its job page (which
also keeps notes and the history of moves), or with **I submitted it: mark as applied** in the side panel after Fill.
An applied job with no news for 14 days is marked Follow up; that is a note for you, and Proxa sends nothing.
**Download CSV** exports the list for a spreadsheet.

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
| `proxa-web/js/core/` | Pure modules shared with the tests: check (`trace.js`), gate (`gate.js`), policy (`policy.js`), loop (`agent.js`), matching (`criteria.js`), skill overlap (`match.js`, `skills.js`), tracker (`tracker.js`), feed ranking (`feed.js`), master (`master.js`), renderer (`render.js`), resume PDF (`pdf.js`), autofill handoff (`handoff.js`) |
| `proxa-extension/` | Chrome extension: passes Claude requests from the app to the connector, reads a job posting (`job.js`) and fills application forms (`fill.js`) on your click, in the side panel. Keeps byte-for-byte copies of the app's matching modules (`finder.js`, `core/`). No standing access to any site but the Claude API |
| `proxa-connector/` | Native messaging host: runs your own `claude -p` with tools off |
| `docs/CONTRACT.md` | The contract, written before the core code |
| `tests/`, `evidence/` | Tests and saved red/green runs, E2E screenshots |
| `eval/`, `controlled-failure/` | Evaluation and the controlled failure |
| `audit/` | Independent review findings |
| `packet/` | The ten course documents |

## Status, 2026-12-20

What ran:
- the tests, 130 of 130;
- the fixture eval: 26 cases, 21 caught, 5 known gaps missed;
- a Playwright E2E run of the demo path (`evidence/e2e/`);
- autofill on a fixture form, and the real extension's handoff in Chromium (`evidence/11-autofill-e2e.txt`);
- autofill everywhere with the real extension on an invented form (`evidence/15-e2e-c7.txt`);
- the job page panel with the real extension on an invented posting, through to a resume for approval (`evidence/18-e2e-c8.txt`);
- the tracker, including a mark from the side panel after Fill (`evidence/21-e2e-c9.txt`);
- one dev-split live call through the connector.

Not run yet, each recorded in its own file once it runs:
- the held-out live eval;
- the controlled failure;
- the stranger run;
- Google sign-in with a real client ID;
- autofill and Read this job on a live job site, through Chrome's permission prompt.

## Changed since the October pitch

The pitch described Early Bird. The final project is Proxa instead: Vrajesh's decision on 2026-12-20, building on an
app they had started before the course project. The baseline import is commit `badf31a`; everything after it was built
for this project.

## Credits

See `SOURCES.md`. Proxa is not affiliated with Anthropic or Google.
