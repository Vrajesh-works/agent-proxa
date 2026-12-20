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

## C6. Resume file and autofill (added 2026-12-20, before the code)

Vrajesh decided on 2026-12-20 that the extension fills application forms, including attaching the resume file. This section and `tests/autofill.test.js` were written before `core/pdf.js`, `core/handoff.js` and `proxa-extension/fill.js` existed.

- **C6a. Resume file (`core/pdf.js`, `resumePdf(master, tailored)`):**
  - Returns the bytes of a PDF built from the same master and tailored resume as `renderResume`.
  - Its text, read back by pdf.js, has the same words in the same order as the text of the HTML the user approved. Section headings may differ in case.
  - A character the standard PDF fonts cannot show throws an error. It is never dropped or replaced.
- **C6b. Handoff (`core/handoff.js`):**
  - `fillFields(master)` takes contact details only from the master: first, last and full name, email, phone, location, and LinkedIn, GitHub and website links from `links`. Nothing comes from the tailored resume or the job.
  - `handoff({job, master, html, decision, pdf})` builds the record for the extension only when C2 `check()` is valid for that job, master and HTML. Otherwise it throws, naming the reason.
  - The record holds the job id, company, title, form URL, fields, the PDF (base64, file name, SHA-256), the approved `resumeHash`, and `validUntil`, which is the approval's own 24-hour expiry.
  - `formUrl(job)` is the employer's hosted application form for Greenhouse, Lever and Ashby jobs, and `''` for anything else.
- **C6c. The extension (`proxa-extension/`):**
  - It accepts a handoff only from the Proxa app (the S1 rule), and only when it holds a PDF of 2 MB or less and `validUntil` is in the future and no more than 24 hours away. An expired handoff is dropped and never filled.
  - It fills only when the user clicks Fill in the side panel. It fills only the current tab, and only on Greenhouse, Lever and Ashby hosts, which are optional host permissions that Chrome asks the user to grant. It has no standing access to any job site.
  - `sameForm(tabUrl, formUrl)`: it fills a tab only when the tab shows the form of the job the resume was approved for, so one company's resume is never attached to another company's form. This rule was added while building the side panel, with its test before its code.
  - `classify(field)` names a field from its label, name, id, autocomplete and placeholder. The result is a contact key, `resume`, or nothing. It never fills a referral, reference, emergency-contact, manager, "how did you hear", preferred-name, company, school or cover-letter field, any free-text question, or any checkbox, radio or select.
  - It fills only empty fields and never changes what the user typed. It attaches the resume to the first empty resume file input only.
  - It never submits. The fill script contains no click, submit, requestSubmit or key event. Submitting stays a human action, and `submit` and `apply` stay on the C3 never-list.
  - It reports which fields it filled and how many required fields it left empty, and it marks the filled fields on the page.
  - When the app records a new decision on a job, it removes that job's handoff from the extension. When a new master is confirmed, it removes them all.
