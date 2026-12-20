# E2E screenshots, 2026-12-20

Taken by Claude (Opus 5.5) driving the real app with Playwright against `npm run serve` (http://localhost:8080/app/),
Chromium 1360x860 and 390x844. The demo account was used, with the **Replay model** (a seeded stand-in, not Claude).
The jobs are real public postings read live from the Greenhouse and Ashby boards at the time of the run.

| File | What it shows |
|---|---|
| e2e-01-signin.png | Sign-in screen. GOOGLE_CLIENT_ID was still empty, so the Google button is replaced by a notice |
| e2e-02-home.png | Demo home after sign-in: master confirmed, Replay on, nothing run yet |
| e2e-03-run.png | Find and tailor: criteria and run limits |
| e2e-04-run-done.png | First run: 61 boards read, 3 jobs passed the screens, 2 skipped for low skill overlap, 1 tailored, stop: no more matching jobs |
| e2e-05-job.png | The job page before a decision: Download PDF disabled, C1 passed |
| e2e-06-approved.png | After Approve: Download enabled, the three hashes shown |
| e2e-08-master-warn.png | Editing the master: a number and a tool typed in that are not in the uploaded text are flagged |
| e2e-09-voided.png | After the master changed: "Approval no longer valid: your master resume changed", Download disabled again |
| e2e-10-settings.png | Settings: model choice and the seeded-fabrication switch |
| e2e-11-run-fabricate.png | Run with seeded fabrication on: C1 found a new-term on each of 4 drafts, one repair each, 8 calls |
| e2e-13-sources.png | Where each line came from: every bullet shown next to its master line |
| e2e-14-job-dark.png | Job page, dark theme, showing what the first draft got wrong |
| e2e-21-upload-check.png | The sample PDF (proxa-web/sample) uploaded: pdf.js read it in the page, the Replay model returned the master, and the source check found nothing missing |
| e2e-16-home-mobile.png, e2e-18-run-mobile.png, e2e-19-jobs-mobile.png | Mobile layout |
| e2e-22-landing.png, e2e-23-landing-mobile-dark.png | The landing page (light, full page; mobile, dark). Its board mock-up is labeled as sample data |

Defects found while taking these, and fixed before the commit that added them:
- The resume preview was laid out 1.25x wider than its frame (clipped on the right). An opaque-origin sandboxed iframe was
  laid out at a different scale; the preview now uses `sandbox="allow-same-origin"` (still no scripts).
- Editing a master field then clicking Confirm redrew the whole editor on blur, replacing the button mid-click
  (console: NotFoundError). Only the warning banner is redrawn now.
- Pages waited up to 1 s for the extension check before drawing; they now draw first (about 85 ms).
- On phones, long job titles widened the page (grid `1fr` minimum); fixed with `minmax(0,1fr)`. The demo banner and the
  Jobs filter bar now wrap or scroll.
- Light theme secondary text measured 3.4:1 against the page, below WCAG AA (4.5:1); `--text-3` and `--accent-ink`
  were darkened, now 4.8:1 or more. The landing install cards overflowed on phones (an inline 3-column grid).
- The sample PDF first lost the end of its long skills line: text past the page edge is not extracted by pdf.js. The generator now wraps lines.

Seen and not fixed (recorded for the evaluation): "Remote - Estonia" passed the US-only screen, the same gap as "Belgrade, Serbia" in the eval snapshot.
