# Sources

Drafted by Claude (Opus 5.5) on 2026-12-20; Vrajesh checks it against what they did.

## Who wrote what

| Part | Written by |
|---|---|
| Product decisions: Proxa as the project, Google sign-in, master resume, criteria, tailoring per job, removing the browser agent, using the user's own Claude plan, public repo, the extension filling application forms including the resume file | Vrajesh (recorded in the conversation of 2026-12-20) |
| Baseline (`badf31a`): proxa-web, proxa-extension, proxa-connector as they were in Vrajesh's earlier JobHunt project | As in that project; not re-attributed here |
| Everything after `badf31a`: contract, tests, core modules, app flow, security fixes, extension and connector changes, eval runner and cases, controlled-failure trigger, scripts | Claude (Opus 5.5) in Claude Code, from Vrajesh's decisions and instructions. Each commit is listed in `git log` |
| Independent review 1 (`audit/review-1-core-2026-12-20.md`) | A separate Claude subagent given the code, not the builder's conclusions |
| Automated security findings S1 to S11 | The Claude Code security-guidance plugin, reviewing commits |
| Autofill (contract C6, `core/pdf.js`, `core/handoff.js`, `proxa-extension/fill.js`, side panel, `tests/autofill.test.js`, `tests/forms/application-form.html`) | Claude (Opus 5.5), 2026-12-20, from Vrajesh's decision. Helvetica glyph widths in `pdf.js` are Adobe's published standard font metrics |
| Packet documents 01 to 08, README, this file, `eval/README.md`, `controlled-failure/PREDICTION.md` (draft) | Drafted by Claude, each marked as such; Vrajesh reviews and edits |
| FRICTIONAL.md, SIGNOFF.md, the audit judgments and predictions, STRANGER-RUN.md, the transfer decision, the gate decisions, the human labels, the demo narration | Vrajesh, in their own words |
| E2E screenshots (`evidence/e2e/`) and the autofill extension check (`evidence/11-autofill-e2e.txt`) | Taken by Claude driving Playwright, 2026-12-20 |

## Third-party code and assets

| What | Where | License or terms |
|---|---|---|
| pdf.js 4.10.38 (Mozilla), vendored unmodified | `proxa-web/vendor/pdfjs-4.10.38/` (with `LICENSE` and `SHA256SUMS`) | Apache-2.0 |
| Google Identity Services (Sign in with Google), loaded at runtime | `https://accounts.google.com/gsi/client` | Google APIs Terms of Service |
| Instrument Sans font, loaded at runtime from Google Fonts | `proxa-web/css/style.css` | SIL Open Font License 1.1 |
| Icons: inline SVG in a Lucide-like stroke style, carried over from the baseline | `proxa-web/js/icons.js` | Origin not recorded in this repo; Lucide itself is ISC-licensed |
| Claude (Anthropic), used at runtime through the user's own Claude Code | `proxa-connector/host.js` | Anthropic's terms for the user's plan |

## Data

| What | Source | Terms |
|---|---|---|
| Job postings in the app | Public Greenhouse, Lever and Ashby job-board APIs, read live | Public postings, read only |
| Eval snapshot, 40 postings | Same APIs, saved 2026-12-20 by `scripts/snapshot.js` | Public postings |
| Alex Rivera, Northwind Labs, Contoso Data, Example University | Invented for this project | Synthetic; any resemblance is accidental |

## Course material

The project follows a final project assignment (Fall 2026). The October pitch (Early Bird) lives outside this repo.
