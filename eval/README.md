# Evaluation

| What | File | How it ran |
|---|---|---|
| Saved public postings, 40 jobs from 8 company boards | `data/jobs-2026-12-20.json` | `node scripts/snapshot.js`, 2026-12-20 |
| Dev / held-out split (29 / 11) by a hash of each job id | `split.json` | Same script. Committed in `d77da68`, before any prompt work |
| 26 deliberate failure cases | `failures/cases.json` | `npm run eval` (no network, no model) |
| Held-out run with the real model | `../evidence/raw/heldout-*/` | `npm run eval:live` (the user's Claude Code plan) |
| Human truthfulness labels | `labels-heldout-*.csv` | Written by the eval, filled in by hand |

## What each part can say no to

- **Failure cases.** Each case states what a correct system does. Cases the code is known to miss are marked
  `known_gap` before the run, and are reported as missed, never as caught. The runner exits 1 if any other case is missed.
- **Held-out run.** The tailoring prompt is frozen (`core/agent.js`); the run records its SHA-256 and the commit. The
  held-out jobs were not used to write or tune it. Every job is tailored, including those the screens would skip, so the
  check is tested on all 11; the screen verdict is recorded next to it.
- **Labels.** C1 is a word-level check. The labeling sheet lists every final bullet next to the master bullet it cites,
  with a blank `truthful_y_n` column. A bullet that passed C1 but is labeled `n` is a miss of C1.

## Run log

- 2026-12-20, Claude (Opus 5.5) ran `npm run eval`: 26 cases, 21 caught, 5 missed as known gaps (F11 meaning change,
  F12 number rebound, F13 lowercase tool, F17 Estonia, F18 "Sr"), 0 other misses. Output: `../evidence/08-eval-fixture.txt`.
- 2026-12-20, Claude ran one **dev** job live (`--split dev --limit 1`) only to check the connector path works:
  `../evidence/raw/dev-2026-12-20T09-33-46/`. It passed C1 on the first draft. Not part of any reported result.

## Limits

One fictional persona, 40 English-language software postings from 8 boards, one model, small n. C1 catches new
numbers, tools, skills, employers, dashes and banned words; it does not catch a changed meaning (F11) or a number moved
to a different noun (F12). Those are why every resume waits at the human gate.
