# 03 Action-surface map

Drafted by Claude (Opus 5.5) on 2026-12-20 from the code; Vrajesh reviews it. The autofill rows were added later the
same day, after Vrajesh decided the extension should fill application forms (contract C6).

Everything the system can do, sorted by what it touches, with the code that enforces each limit. "Enforced" means a
line of code refuses it, not a prompt asking the model to behave.

## The loop's tools

The loop (`proxa-web/js/core/agent.js`) holds no references to fetch, storage or the extension. It reaches the world
only through `invoke`, which `guard()` (`proxa-web/js/core/policy.js`) builds from an allow list
(`proxa-web/js/app.js` line 211: `search_jobs, read_job, ask_claude, save_local`). Every call, allowed or denied, is
logged and shown in the run's policy log.

| Tool | Kind | What it touches | Limits and where they are enforced |
|---|---|---|---|
| `search_jobs` | Read | Public Greenhouse, Lever and Ashby job-board JSON | Only these hosts can be fetched: page CSP `connect-src` (`app/index.html`) |
| `read_job` | Read | One Greenhouse posting's JSON, when the list had no description | Same CSP; counted against `maxReads` (`agent.js`) |
| `ask_claude` | Send | The user's Claude, via the extension and connector | Counted against `maxCalls`; the page can call only `ping`, `claude`, `handoff` and `unstage` (`proxa-extension/bridge.js` OPS, `background.js` `PAGE_OPS` and sender check `fromApp`); the request is rebuilt from known fields and capped (S7); Claude Code runs with `--tools ''` (no tools) in a private temp folder (`proxa-connector/host.js`) |
| `save_local` | Write | This user's IndexedDB only | `db.js` opens `proxa-<user id>` only |

## Never

| Action | Enforced by |
|---|---|
| Apply, submit, send, email, mail, message, post, reply, publish, upload, log in, delete (as a tool) | `policy.js` never-list: refused even if put on the allow list (failure case F26) |
| Submit any web form from the app | Page CSP `form-action 'none'` |
| Submit, or click anything on, an employer's application form | `proxa-extension/fill.js` sets values and dispatches only `input` and `change` events. It has no click, submit, `requestSubmit` or key event, and a test scans its source for them (`tests/autofill.test.js`, C6c). Submitting is the user's own click |
| Autofill from the loop | Not a tool: the loop's allow list has no fill or handoff tool, and `apply`, `submit` and `upload` are on the never-list. Autofill starts only from two user clicks: Autofill in the app, then Fill in the side panel |
| Read or script a page without the user's click | No standing host access except `api.anthropic.com`. The Greenhouse, Lever and Ashby hosts are `optional_host_permissions` that Chrome's own prompt asks the user to grant (`manifest.json`). The script runs only on the Fill click, only in the current tab, and only when that tab is the approved job's own form (`sidepanel.js`, `fill.js` `sameForm`) |
| Fill another company's form with this job's resume | `sameForm(tabUrl, formUrl)` must match the board, company and job id (C6c test) |
| Overwrite what the user typed, or answer questions for them | `plan` fills only empty contact fields and one empty resume input. `classify` never fills referral, reference, manager, preferred-name, company, school, cover-letter or free-text fields, checkboxes, radios or selects (C6c tests) |
| Run shell commands, read or write files through Claude | Connector passes `--tools ''`, `--safe-mode`, `--strict-mcp-config`, `--disable-slash-commands` (`host.js`) |
| Use a resume without the user's approval | Download and Autofill re-check the approval at click time (`app.js` job page, `core/gate.js` `check`, `core/handoff.js` `handoff`). The extension drops a handoff when the approval expires, when the user decides again on that job, or when a new master is confirmed |
| Keep going because the model said so | Stops come only from budget and state (`agent.js` `end(...)`); model text is parsed as JSON data only |

## Outside the loop (user actions in the UI)

| Action | Kind | Notes |
|---|---|---|
| Sign in with Google | Identity | Google Identity Services script, allowed by CSP `script-src` and `frame-src` |
| Upload a resume | Read (local file) | Read in the page; the file is not kept |
| Build the master | Send | One `ask` call with the resume text; the result is checked against the upload (`checkMasterSource`) before the user confirms |
| Approve, refuse, defer | Write (local) | Bound to the shown HTML, master and job by SHA-256 |
| Download PDF | Local file | Saves the approved resume as a PDF (`core/pdf.js`, the same words as the approved HTML, C6a); refuses if the approval no longer holds. If a character cannot be shown in the PDF font, it falls back to printing the HTML |
| Autofill | Send (to the extension) | Hands the extension the contact fields from the master, the approved PDF and the approval's expiry (`core/handoff.js`), then opens the employer's hosted form. Refuses if the approval no longer holds |
| Fill (side panel) | Write, into a third-party form | On the user's click: fills empty contact fields and attaches the PDF on the job's own Greenhouse, Lever or Ashby form. Some sites read the attached file at once, so the resume can reach the employer's site before Submit; the side panel says so before the click. The user checks the form and submits it |
| Delete all data, sign out | Delete (local) | Only the user's own database and session |
