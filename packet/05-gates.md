# 05 Gates

Drafted by Claude (Opus 5.5) on 2026-12-20 from the code; Vrajesh reviews it. Three human gates, then the engineering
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
- **Download PDF** calls `check()` again at click time and prints only that exact HTML. It refuses with a reason
  if the resume, master or job changed, or 24 hours passed (cases F23 to F25; E2E `e2e-09-voided.png`).
- Refuse and defer never become valid.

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

## Sign-off

The decision to ship, narrow, defer or stop, and its reasoning, is Vrajesh's: `SIGNOFF.md` and
`packet/10-transfer-reflection.md`.
