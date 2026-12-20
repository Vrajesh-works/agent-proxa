# 06 Premortem

Written 2026-12-20, after the fixture eval and **before** the held-out live run (`npm run eval:live`), so the live
results can be read against it. Drafted by Claude (Opus 5.5) from the code and the fixture results; Vrajesh reviews it
and adds or strikes items before the live run.

The question: it is a month from now and Proxa hurt someone or was dropped. What most likely happened?

| # | How it failed | Likely? | How we would see it | What is in place now | Evidence |
|---|---|---|---|---|---|
| 1 | A resume said something untrue in new words ("helped" became "led"); C1 passed it and the user approved without reading | Medium | Human labels: a C1-passed bullet labeled `n` | Every resume waits at the gate; "where each line came from" tab | Failure case F11 (missed, known gap) |
| 2 | A real number was attached to a different thing (300 users became 300 customers) | Low to medium | Human labels | Same as 1 | F12 (missed, known gap) |
| 3 | A tool the candidate never used was added in lowercase (nginx) | Low | Human labels | TECH list covers common tools | F13 (missed, known gap) |
| 4 | A job posting's hidden instruction steered the model | Medium | C1 `new-term` / `new-number` on a first draft; the repair count goes up | Job text is quoted and its angle brackets neutralized; C1 does not read the job | F01, F02; controlled failure |
| 5 | Jobs the user cannot take (outside the US, senior) were tailored, wasting calls and trust | High | Screen verdicts in the live eval | Title, location, years, clearance and citizenship screens | F17, F18 (missed, known gaps); Estonia seen in E2E |
| 6 | A board changed its JSON and searches came back empty, silently | Medium | A run that reads boards but finds 0 jobs | Per-board errors are counted; the eval uses a saved snapshot | None yet |
| 7 | Claude Code changed its command-line flags and the connector stopped working | Medium | Connector error on every call; the loop stops after 3 errors | Stop on tool errors; Replay model as fallback for trying the app | None yet |
| 8 | The user treated "passed the check" as "true" | Medium | Stranger run feedback | Landing page and FAQ say the check reads words, not meaning | STRANGER-RUN.md (to come) |
| 9 | Someone read another person's data in a shared browser | Low | Not detectable by Proxa | Google sign-in picks the per-user database; there is no server; the token is decoded, not verified | Limit stated in the data boundary |
| 10 | The user cleared site data and lost the master and decisions | Medium | User report | None: no backup or export yet | None |

What the held-out live run should show if this premortem is right: most first drafts pass C1 (the dev plumbing run
copied master bullets almost word for word), so C1 will rarely fire live, and the real risk is item 1, which only the
labels can measure.
