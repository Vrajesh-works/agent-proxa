# Proxa core contract

Written before the core modules (`proxa-web/js/core/`) existed. The tests in `tests/` encode it and were committed with this file, before any implementation. If code and this file disagree, the code is wrong.

## Words

- **Master resume**: the structured resume built from the user's upload. The only source of facts.
- **Tailored resume**: what Claude returns for one job. It may select, reorder and reword master bullets. It never writes company names, titles, dates, education or contact details; the renderer copies those from the master.
- **Proposal**: a tailored resume waiting for the user, with the hashes of what the user will see.

## C1. Truthfulness check (`trace.js`, `checkTailored`)

A tailored resume fails, with one problem per breach, when:

1. a bullet's `src` is not the id of a bullet in the same master entry (`unknown-source`);
2. a bullet or the summary contains a number that is not in its source text (the master bullet; for the summary, the whole master) (`new-number`);
3. a bullet or the summary contains a technical term (a token with a capital letter after the first character, a digit, or one of `+ # .` inside it, such as `GraphQL`, `C++`, `K8s`, `Node.js`) that does not appear anywhere in the master (`new-term`);
4. any text contains an em or en dash (`dash`);
5. any text contains a banned word (`banned-word`);
6. a skill is listed that is not in the master's skills (`new-skill`);
7. an experience or project id is not in the master (`unknown-entry`).

It passes only when no problem is found. It is code, not a model call.

## C2. Human gate (`gate.js`)

- A proposal holds `jobId`, `resumeHash` (SHA-256 of the exact rendered HTML the user saw), `masterHash`, `jdHash` and `createdAt`.
- A decision is one of `approve`, `refuse`, `defer`. Anything else throws.
- `check(decision, current, now)` is valid only when the decision is `approve`, it is under 24 hours old, and all three hashes match the current HTML, master and job description. Each failure names its reason: `not-approved`, `expired`, `resume-changed`, `master-changed`, `jd-changed`.
- Refuse and defer are never valid. Defer leaves the job waiting; refuse closes it.

## C3. Permission policy (`policy.js`)

- Tools run only through `guard(impls, allow)`. A name not in `allow` throws `PolicyError`.
- A name that matches the never-list (`apply`, `submit`, `send`, `email`, `message`, `post`, `login`, `delete`) throws even if it is in `allow`.
- Every call, allowed or denied, is written to the call log.

## C4. The loop (`agent.js`, `runLoop`)

- Observe: `search_jobs`. Decide: `matchJob` (criteria plus skill overlap with the master, no model). Act: `ask_claude` to tailor, then C1. Record: `save_local`, one record per job with its status and reasons.
- A tailored resume that fails C1 gets one repair call with the problems listed. If it still fails, it is recorded as `check-failed` and never shown as ready.
- Jobs already in `seen` are skipped and never cost a model call.
- It stops at the first of: `max-jobs` (tailored count), `max-calls` (model calls), `deadline` (wall clock), `no-candidates`, `tool-errors` (3 errors in a row). The stop reason is returned. The model's text can never end or extend the loop.
- The loop never approves. Every ready resume waits for C2.

## Changes after review 1 (2026-12-20, `audit/review-1-core-2026-12-20.md`)

The sections above are the contract as first written. These changes came from the independent review. Each has a regression test named after its finding (`R1`, `R2`...) in `tests/core.test.js`, red in `evidence/04-red-after-review-1.txt` and green in `evidence/05-green-after-review-1.txt`.

- **C1:**
  - Text is NFKC-normalized and stripped of zero-width characters first.
  - A capitalized word that does not start a sentence, and a known tool name in any case, count as technical terms.
  - Number words (`three`, `thousand`, `twice`...) and inflation qualifiers (`over 300`, `300+`) count as `new-number` unless the source has them.
  - Numbers compare as numbers (`1,000` = `1000`).
  - Banned words match whole words and simple inflections.
  - More dash characters count (U+2010 to U+2015, U+2212, `--`).
  - New rule `missing-entry`: every master experience entry must be kept.
  - Generic acronyms (API, REST, CI, CD, SQL, UI...) are allowed.
- **C1b (new):** `checkMasterSource(master, uploadText)` flags any number or technical term in the master that is not in the uploaded text.
- **C2:**
  - The job hash covers id, company, title, URL and description.
  - A proposal needs a non-empty resume and description.
  - Both the approval and its proposal must be 0 to 24 hours old.
  - A malformed decision returns `malformed`.
- **C3:** never-verbs are matched on the words of a name in any case style. Added `mail`, `reply`, `publish`, `upload`, `logon`, `signin`. Failed calls are logged with their error.
- **C4:**
  - Budget fields that are not positive numbers fall back to the defaults.
  - New budget `maxReads` and stop reason `max-reads`.
  - Every tool call races the remaining time (`deadline`).
  - Search is retried up to 3 times.
  - A job is remembered (`seen`) only after its record is saved.
  - A failed repair keeps the first result.
  - Title, company and location screens run before `read_job`.
  - Skipped jobs are recorded but not remembered.
  - Job text cannot close the `<job>` block.
- **C5:** skills of 3 characters or fewer match exact case. `minSkills` that is not a positive number means 2.
- **Not fixed** (left to the human gate, stated in the audit note): a number is not bound to what it counts (R3); a term may move between employers (R4); the meaning of the summary (R5); a forged decision object in the user's own browser (R14).

## C5. Matching (`criteria.js`, `matchJob`)

- Uses the finder's existing title, company, location and description screens.
- Then counts master skills found in the job text (whole word, case insensitive). Below `minSkills` (default 2) the job is skipped with reason `low-overlap`.
- Deterministic: same inputs, same answer.
