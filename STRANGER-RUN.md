# Stranger run

## The stranger's run (Vrajesh fills this in)

| | |
|---|---|
| Who (name or role, and that they did not help build it) | _(to add)_ |
| Machine and browser | _(to add)_ |
| Date | _(to add)_ |
| What they did, from the README only | _(to add)_ |
| Where they got stuck | _(to add)_ |
| What was changed because of it (commit) | _(to add)_ |

If no one could be found, say so here.

## Fresh-clone run by Claude (not a stranger)

On 2026-12-21 Claude (Opus 5.5) cloned the public repository into an empty folder on the build machine and ran the
README's commands: Node 22.15.1, npm 11.7.0, Git 2.49.0; commit `3875d5b`; `npm test` 190 of 190; `npm run eval` 22
caught, 4 known gaps, 0 other misses; `npm run serve` (on port 8090, because 8080 was in use) served the landing page,
the app, the privacy page and the scripts. Log: `evidence/66-fresh-clone-claude.txt`.

What this does not show: it ran on the machine that built the project (Node, Git and Chromium already installed), by
the builder's assistant, who knows the README. It did not load the extension, install the connector or sign in.
