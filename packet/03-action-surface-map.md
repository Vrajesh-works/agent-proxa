# 03 Action-surface map

Drafted by Claude (Opus 5.5) on 2026-12-20 from the code; Vrajesh reviews it.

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
| `ask_claude` | Send | The user's Claude, via the extension and connector | Counted against `maxCalls`; the page can call only `ping` and `claude` (`proxa-extension/bridge.js` OPS, `background.js` `PAGE_OPS` and sender check `fromApp`); the request is rebuilt from known fields and capped (S7); Claude Code runs with `--tools ''` (no tools) in a private temp folder (`proxa-connector/host.js`) |
| `save_local` | Write | This user's IndexedDB only | `db.js` opens `proxa-<user id>` only |

## Never

| Action | Enforced by |
|---|---|
| Apply, submit, send, email, mail, message, post, reply, publish, upload, log in, delete (as a tool) | `policy.js` never-list: refused even if put on the allow list (failure case F26) |
| Submit any web form | Page CSP `form-action 'none'` |
| Open tabs, read or script other pages | The extension has no `tabs`, `scripting` or `activeTab` permission and no host access except `api.anthropic.com` (`proxa-extension/manifest.json`) |
| Run shell commands, read or write files through Claude | Connector passes `--tools ''`, `--safe-mode`, `--strict-mcp-config`, `--disable-slash-commands` (`host.js`) |
| Use a resume without the user's approval | Download re-checks the approval at click time (`app.js` job page, `core/gate.js` `check`) |
| Keep going because the model said so | Stops come only from budget and state (`agent.js` `end(...)`); model text is parsed as JSON data only |

## Outside the loop (user actions in the UI)

| Action | Kind | Notes |
|---|---|---|
| Sign in with Google | Identity | Google Identity Services script, allowed by CSP `script-src` and `frame-src` |
| Upload a resume | Read (local file) | Read in the page; the file is not kept |
| Build the master | Send | One `ask` call with the resume text; the result is checked against the upload (`checkMasterSource`) before the user confirms |
| Approve, refuse, defer | Write (local) | Bound to the shown HTML, master and job by SHA-256 |
| Download PDF | Local print | Prints the exact HTML that was approved; refuses if the approval no longer holds |
| Delete all data, sign out | Delete (local) | Only the user's own database and session |
