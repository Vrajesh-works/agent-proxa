# Proxa web + extension + connector

- `proxa-web/` static site (no build step): landing page `index.html`, app `app/index.html`. Host on any static host (Cloudflare Pages, GitHub Pages, Netlify).
- `proxa-extension/` Chrome MV3 extension (fixed ID hnlbigccpgofefkmdloohacoeoadjnck): talks to Claude, reads job pages in background tabs, routine alarms.
- `proxa-connector/` small local program (Chrome native messaging host) that runs the user's own, unmodified Claude Code. This is how "Sign in with your Claude plan" works without an API key.

## How Claude sign-in works (and why)
Anthropic does not allow third-party apps to offer Claude.ai login or reuse subscription tokens. It does allow a user to sign in to the unmodified Claude Code with their own plan. So:
1. The user installs Claude Code and signs in through Anthropic's own flow (the side panel's "Sign in to Claude" button opens `claude auth login`).
2. The connector runs `claude -p` locally with tools disabled (`--tools ""`, `--safe-mode`, no MCP, no settings), so job page text can't make it run commands.
3. Proxa never reads, stores or sends Claude credentials. An API key remains an optional fallback.

## Run locally
1. `cd proxa-web; python -m http.server 8080`, open http://localhost:8080/
2. chrome://extensions > Developer mode > Load unpacked > choose `proxa-extension`.
3. Windows: `powershell -ExecutionPolicy Bypass -File proxa-connector\install.ps1`. Mac/Linux: `sh proxa-connector/install.sh`. Restart Chrome.
4. Open the extension side panel: it should say Connected with your Claude plan.
5. In the app: Profile (fill in), Tracker (add a job), Create resume.

## Deploy
Upload `proxa-web/` as-is. Then set `APP_URL` in `proxa-extension/background.js`, the side panel link, and the `matches` in `manifest.json` to your domain.

Data lives in the browser (IndexedDB). No backend.

## Browser agent (Find jobs)

`agentRun` starts your own Claude Code with Proxa's browser tools (`mcp.js`, an MCP server) and a `job_searcher` subagent definition:

```
claude -p --output-format stream-json --tools Task --mcp-config <run>/mcp.json --strict-mcp-config --agents <run>/agents.json ...
```

- The coordinator starts one `job_searcher` per site in a single message, so they run in parallel, each in its own Chrome tab.
- Subagents only get the browser tools (tab_open, navigate, snapshot, click, type, scroll, read_jobs, read_job, read_text, save_jobs, ask_user, wait, tab_close). No files, shell or web fetch.
- `mcp.js` relays each tool call over a local socket (127.0.0.1, random port, per-run token) to `host.js`, which sends it to the extension over the open native port. The extension runs it in a tab the run opened, and only those tabs.
- Progress (subagent started, each tool step, text, result) streams back to the extension and the Find jobs page live.
