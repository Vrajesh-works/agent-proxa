# 05 Gates

Drafted by Claude (Opus 5.5) on 2026-12-20 from the code; Vrajesh reviews it. Four human gates, then the engineering
gate the course asks for (contract and tests before code).

## G1 Sign in (identity)

Google Identity Services gives an ID token; `auth.js` checks audience, issuer, expiry, account id and verified email,
then keeps `g-<sub>` as the user id, which selects that user's own database. The demo account is a separate,
labeled, fictional user. **Limit:** no signature verification without a backend; this decides whose data to open in
this browser, it does not protect it from someone using the same browser profile.

## G2 Confirm master (the source of truth)

The master is what every later check trusts, so the user must see and confirm it before any tailoring:
- Claude turns the upload text into structured JSON; `normalizeMaster` validates it and assigns bullet ids.
- `checkMasterSource` flags every number and technical term in the master that is not in the uploaded text, shown as
  "Role 1, bullet 2: ..." before Confirm. (E2E: a typed "Led 12 engineers building Kubernetes services" was flagged as
  new number 12 and new term Kubernetes, `evidence/e2e/e2e-08-master-warn.png`.)
- Confirm stores the master and its SHA-256. A run is refused until a master is confirmed (`app.js` `startRun`).

## G3 Approve, refuse or defer (bound to what the approver saw)

On a job page the user sees the rendered resume (sandboxed frame, no scripts), the job text, and where each line came
from. When they decide:
- `makeProposal` hashes **the exact HTML on screen**, the master and the job (id, company, title, URL, description);
  `app.js` first re-renders and refuses if the fresh render differs from what is shown.
- `decide` records approve, refuse or defer with the time.
- **Download PDF** calls `check()` again at click time. It saves the approved resume as a PDF whose words are the
  approved HTML's words in the same order (`core/pdf.js`, test C6a reads it back with pdf.js). It refuses with a
  reason if the resume, master or job changed, or 24 hours passed (cases F23 to F25; E2E `e2e-09-voided.png`).
- Refuse and defer never become valid.

## G4 Autofill, then Fill (two clicks, bound to the approval)

Added on 2026-12-20, after Vrajesh decided the extension should fill application forms (contract C6).
- **Autofill** (app job page) runs `handoff()`, which calls `check()` again and refuses unless the approval holds. It
  hands the extension only the contact fields from the master, the approved PDF and its SHA-256, and the
  approval's own expiry (`core/handoff.js`). The extension recomputes the SHA-256 and refuses a mismatch
  (`background.js` `pdfIntact`).
- **Fill** (side panel) is a second, separate click on the employer's form. Before it, the panel shows the values it
  will enter and opens the exact PDF with View resume. Chrome's own prompt grants the job-site permission the first
  time. Fill runs only when the tab is that job's own form (`sameForm`), fills only empty contact fields, and never
  clicks or submits.
- **Submit** stays the user's own click on the employer's site. Proxa has no code that does it.
- A new decision on the job, a newly confirmed master, Delete all data, or the 24-hour expiry removes the handoff from
  the extension (`app.js` `unstage`, `background.js` `live`). E2E: Refuse removed it (`evidence/11-autofill-e2e.txt`).

## G0 Contract and tests before code (the engineering gate)

| Step | Commit | Evidence |
|---|---|---|
| Contract C1 to C5 and its tests written, no core code yet | `f811c34` | `evidence/01-red-before-code.txt` (red: modules missing), re-run with the fixed script in `01b-red-before-code-corrected.txt` |
| Core modules written until the tests passed | `98b0a2a` | `evidence/02-green.txt` |
| Independent review: 41 findings; 25 regression tests written red first | `6f4c4c5` | `audit/review-1-core-2026-12-20.md`, `evidence/04-red-after-review-1.txt`, `05-green-after-review-1.txt` |
| S9 found, test first | `5fac498` | `evidence/06-red-S9.txt`, `07-green-S9-S10.txt` |
| Eval split committed before any prompt work | `d77da68` | `eval/split.json` |
| Controlled-failure prediction committed before the trigger ran | `4a49fe0` | `controlled-failure/PREDICTION.md` |
| Premortem committed before the held-out live run | `9d32823` | `packet/06-premortem.md` |
| C6 autofill contract and tests written, no autofill code yet | `45457b9` | `evidence/09-red-before-c6.txt` (red: 3 failing, modules missing) |
| Autofill code written until the tests passed; `sameForm` rule added with its test first | `2ad199a` | `evidence/10-green-c6.txt`, `evidence/11-autofill-e2e.txt` |
| Security review of `2ad199a`: PDF integrity check, test first | `c91caf6` | `tests/extension.test.js` (`pdfIntact`) |

## Sign-off

The decision to ship, narrow, defer or stop, and its reasoning, is Vrajesh's: `SIGNOFF.md` and
`packet/10-transfer-reflection.md`.
