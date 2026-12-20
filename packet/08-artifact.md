# 08 Artifact

Drafted by Claude (Opus 5.5) on 2026-12-20; Vrajesh reviews it.

**The artifact is Proxa:** the web app (`proxa-web/`), the Chrome extension (`proxa-extension/`) and the local
connector (`proxa-connector/`), in this repository.

- How to run it from a fresh clone, with and without Claude: [README](../README.md#run-it-5-minutes-no-claude-needed)
- Hosted copy (static, GitHub Pages): https://vrajesh-works.github.io/agent-proxa/ (the domain proxafor.me is set up but not live yet; repository: https://github.com/Vrajesh-works/agent-proxa). The extension does not work with this copy (S12 in the audit note): there it runs the demo with the Replay model. Claude and autofill need the local copy (`npm run serve`) or proxafor.me
- The demo video: `DEMO.md` (link, file name and SHA-256; the video file is not in git)

## Fresh-clone check

The commands a stranger runs, exactly as in the README:

```
git clone https://github.com/Vrajesh-works/agent-proxa.git
cd agent-proxa
npm test
npm run eval
npm run serve
```

Then http://localhost:8080/, **Try the demo**. The record of a clean-clone run is in `STRANGER-RUN.md`.

## What a user gets

| Page | What it does |
|---|---|
| Home | Progress through the four steps; counts of jobs by status |
| Master resume | Upload (PDF, Word, text) or paste; review every field; warnings for anything not in the upload; Confirm |
| Find and tailor | Criteria (titles, words to rule out, location, how recent, years, boards, minimum shared skills) and run limits; Run with a live step log and the stop reason; past runs with their policy log |
| Jobs | Filter by To review, Approved, Check failed, Refused, Deferred, Skipped |
| Job page | The resume, where each line came from, the job text, the raw model output; Approve, Refuse, Defer; Download PDF and Autofill only while the approval holds |
| Extension side panel | Autofill: each approved resume handed off, with what Fill will enter, View resume, Open form, and Fill this tab (Greenhouse, Lever and Ashby forms; never submits). Below that, how Proxa reaches Claude |
| Settings | Claude or the Replay model; seeded fabrication switch; banned words; forget seen jobs; theme; sign out; delete all data |
