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

## Accounts and test user
Proxa has no server, so accounts are local to the browser: each account gets its own IndexedDB (proxa-<id>) and the password is hashed with PBKDF2. It only gates access on a shared computer.

- Test user: demo@proxa.app / demo1234 (or click 'Try the demo account'). It comes with sample jobs and resumes; 'Reset demo' restores them.
- Test hook: any app URL with ?demo=1 (e.g. /app/#/jobs?demo=1) signs in as the demo user.

