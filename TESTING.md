# Testing and debugging

## Commands

- `npm test`: deterministic profile, safe-link, prompt and report-validation tests.
- `npm run test:e2e`: builds and loads the real MV3 extension in Playwright Chromium. Covers profile persistence, TXT approval, duplicate detection, invalid report rejection, deletion, generated PDF/DOCX imports, DOCX hyperlinks, sparse PDF warnings and corrupt PDF errors.
- `npm run mock`: local application fixture with aliases, ambiguous labels, selects, checkbox/radio groups, file upload, custom component, dynamic fields, multi-step navigation and an existing value. Submission is intercepted. Phase 1 does not fill fields.

## Debugging

Open onboarding from the toolbar action, then right-click → Inspect for UI and extraction errors. Inspect the side panel separately. In chrome://extensions select ApplyPilot's service-worker Inspect link for background errors. Inspect `chrome.storage.local.get(null)` from an extension context to view storage; do not paste personal data into public issue reports. No content scripts or backend exist yet; website compatibility and AI request debugging begin in later phases. Reload the extension after manifest/background edits; refresh pages after watch rebuilds.

## Limits of current coverage

Generated fixtures are smoke tests, not representative resume accuracy benchmarks. Multi-column ordering, real image-scanned PDFs, PDF annotation hyperlinks, complex DOCX tables, encrypted PDFs, corrupt DOCX archives, decompression bombs and near-quota datasets need a larger corpus. Missing/conflicting email suggestions are unit-tested. Full extraction precision/recall, latency distributions and memory ceilings have not been measured. AI and form-recognition metrics do not apply in Phase 1. No AI-related feature is claimed tested.

OCR is unavailable. Sparse-page warnings ask users to provide readable text. The PDF parser preserves content order, not guaranteed multi-column reading order. DOCX visual layout is lost. No claim verification against live repositories is performed. Imported reports must be reviewed manually. Concurrent editors can overwrite whole-state changes; use one onboarding tab. Imported documents are limited to 10 MB / 100 PDF pages / 500,000 extracted characters, but these are not complete protection from hostile document resource consumption.

## Execution results

See the final execution record below; do not infer success from test presence.

### 2026-12-21 execution record

- `npm run build`: PASS, TypeScript and Vite production build. Nonfatal upstream Zod annotation warnings and large-bundle warning remain (~855 kB application JS and ~1.27 MB PDF worker, uncompressed).
- `npm test`: PASS, 1 file / 6 tests, 124 ms final run.
- `npx playwright test`: PASS, 2 Chromium integration tests, 2.2 s. Initial sandbox launch failed (SIGABRT/EPERM); rerunning with approved process permissions passed both tests.
- Dependency installation after upgrading PDF.js to 6.5.438 and Vitest to 5.1.2: npm audited 138 packages and reported 0 known vulnerabilities.
- PDF fixture contains text and a printed URL; DOCX fixture contains an embedded hyperlink. Sparse PDF fixture is an empty page, not a real scanned resume. No broader precision/recall claim follows from these smoke tests.

## Structured onboarding validation — 2026-12-21

The updated production build passed. Unit tests: **14 passed across 2 files** (130 ms verbose run). The synthetic multi-entry fixture had **12/12 expected checks correct, 0 failed expected checks**, with recognition latency **3.53 ms** in that run. This denominator covers selected facts and entry counts only; it is not whole-document precision/recall and does not count all possible false positives. It must not be represented as real-world extraction accuracy.

Additional unit coverage includes spaced headings, preservation of genuine words, alternate section names, exact ISO employment dates, wrapped descriptions, two-column fragment ordering, ambiguous email, source approval, conflict preservation, skill aliases and duplicate handling. Browser tests retain PDF, DOCX, TXT, malformed report, corruption, sparse-page, duplicate and deletion checks; add local geography, custom chips, preferences, editor reopening, legacy migration and full browser restart persistence.

No personal resume was used. The user clarified that varied-layout robustness is the goal. Current fixtures are synthetic and do not demonstrate support for the “worst” possible resume. Real OCR, arbitrary/asymmetric columns, icon-only contact details, arbitrary broken-word reconstruction, nuanced date parsing, and semantic near-duplicate resolution remain limitations. Original and normalized text are separately retained for review. Safe normalization deliberately does not guess whether arbitrary word fragments should be joined.

Final Chromium execution: **4 tests passed in 3.7 seconds**, including closing and relaunching Chromium with the same temporary browser profile. The full-restart test also verifies legacy name/email and preserved free-text education migration. No real application was visited or submitted. Geographic index: 177,929 rows, approximately 12 MB JSON; autocomplete fetches only an extension-local resource.

## Resume-first onboarding — final validation, 2026-12-21

- Production build: PASS (existing nonfatal dependency annotation / bundle-size warnings remain).
- Unit tests: **15 passed across 2 files**, 115 ms. Includes explicit C++/C# versus standalone C matching.
- Chromium integration: **5 passed in 5.1 seconds**. Tests cover upload-first and skip-resume routes, a single personal profile, prepopulation, collapsed diagnostics, optional preferences, discovered repository reuse, byte-identical original download, second-resume conflict preservation, saved profile editing, original-file deletion, PDF/DOCX/TXT imports, legacy migration and browser restart persistence.
- Initial revised runs exposed missing embedded-link diagnostic text, label changes affecting autocomplete tests, and a collision between personal-name and project-name field names. Fixed and reran the complete suite successfully.

Original resume binaries are stored locally only after profile approval; a failed extraction does not preserve the file. Legacy sources lack binaries until reimported. Profile JSON export excludes original binaries; use each source's Download original resume button. Browser storage deletion/uninstall removes originals. IndexedDB and chrome.storage writes are not crash-atomic across stores. Unsaved drafts are in memory and do not survive page reload. Arbitrary resume parsing/OCR limitations documented above remain unchanged.

## Two-step onboarding and compact profile management — final validation, 2026-12-21

- `npm run build`: PASS (`locations.json` regenerated with 177,929 rows; `tsc --noEmit` and Vite build succeeded in 882 ms; existing nonfatal Zod annotation and bundle-size warnings remain: `dist/app.js` 888.05 kB, `dist/assets/pdf.worker.min-CIqJB0yW.mjs` 1,271.92 kB).
- `npm test`: PASS, **17 passed across 2 files** (111 ms). Includes `synthetic-multi-entry` (12/12 expected checks, 3.35 ms), C/C++/C# distinction, education field splitting, explicit non-catalog skills, URL exclusion from technologies, achievement bullets, and coordinate-based PDF annotation association.
- `npx playwright test --reporter=list`: PASS, **6 passed in 6.6 seconds**. Includes `generated-pdf-hyperlinks` (11/11 expected checks, 199 ms), confirming repeated hyperlink labels (`GitHub` / `Live demo`) attach to the right projects, explicit technologies preserve non-catalog tools, and extracted claims stay `resume-extracted` while confirmed contact fields become `user-reviewed`.
- Fixed issues found at takeover:
  - Added a `saving` guard in `src/main.ts` so actions and file imports cannot race with an in-flight IndexedDB/`chrome.storage.local` profile save (which previously let a rapid second import clash with `pending` and then get cleared when `persistProfile` finished).
  - Removed the duplicate `"Save job preferences"` button inside the moved `[data-preferences]` `<details>` section in `src/editor.ts` (the Preferences view already renders `"Save preferences"`).
  - Added explicit waits for `saved locally` after clicking `Finish onboarding` in `tests/browser/extension.spec.ts` before starting subsequent imports or reloads.
- Note: The earlier `test-results/` snapshot also recorded a 60 s timeout in `structured onboarding, local geography, chips, preferences and restart persistence`; it did not reproduce across two consecutive full runs (1.0 s each).

## Extraction hardening & UI refresh — final validation, 2026-12-21

- `npm run build`: PASS (`locations.json` 177,929 rows; `tsc --noEmit` and Vite build in 888 ms; `dist/app.js` 898.51 kB, `dist/assets/app-D-yL6x0I.css` 13.50 kB, `dist/assets/pdf.worker.min-CIqJB0yW.mjs` 1,271.92 kB; existing nonfatal Zod annotation and bundle-size warnings remain).
- `npm test`: PASS, **19 passed across 2 files** (127 ms). Added unit regression tests covering compound achievement headings (`PROBLEM SOLVING & ACHIEVEMENTS`), en-dash bullet splitting, `Core CS:` prefix stripping, zero-gap PDF dates next to hyperlink annotations, trailing-slash URL deduplication, and `Live demo` / `Coding profile` / `Certificate` link classification.
- `npx playwright test --reporter=list`: PASS, **7 passed in 7.2 seconds**. Added an end-to-end PDF regression test verifying compound achievement headings stay out of skills and right-aligned dates (`Nov 2025`) never merge into adjacent annotation URLs. `generated-pdf-hyperlinks`: 11/11 expected checks (175 ms).
- Note: Previously saved browser data in `chrome.storage.local` is not rewritten automatically; clear old data via **Data & privacy → Delete all data** and re-import the resume to see the cleaned extraction.

## Conservative association, manual correction & storage hardening — 2026-12-21

- `npm run build`: PASS (`locations.json` 177,929 rows; `tsc --noEmit` + Vite build in 877 ms; `dist/app.js` 904.25 kB, `dist/assets/app-BzZuUC_l.css` 13.74 kB, `dist/assets/pdf.worker.min-CIqJB0yW.mjs` 1,271.92 kB; existing nonfatal Zod annotation and bundle-size warnings remain).
- `npm test`: PASS, **20 passed across 2 files** (124 ms). Added unit coverage verifying competitive programming entries classify as `Competitive Programming` (never `Certification`), mismatched certificate URLs stay unassigned in `Professional profiles` with an ambiguity warning, pure `CERTIFICATIONS` headings still classify as `Certification`, and `recognize()` returns the modular `ExtractorResult` contract (`engine: 'deterministic'`).
- `npx playwright test --reporter=list`: PASS, **7 passed in 7.2 seconds**. Extended the PDF regression test to place a `Certificate` annotation on a `LeetCode Knight` line and verify it remains unassigned (`supportingLink === ''`), surfaces as `1 unassigned link` in **Professional profiles**, allows editing via the achievement `Type` `<select>` and `Move to…` section selector, and reports `Local storage used:` inside **Data & privacy**. `generated-pdf-hyperlinks`: 11/11 expected checks (207 ms).

## Phase 2 — application detection & deterministic field understanding, 2026-12-21

- `npm run build`: PASS (`tsc --noEmit`, Vite app build in 905 ms, standalone IIFE `dist/content.js` 12.36 kB in 41 ms; `dist/app.js` 910.11 kB, `dist/assets/app-CyuFyiFq.css` 16.03 kB, `dist/assets/pdf.worker.min-CIqJB0yW.mjs` 1,271.92 kB; existing nonfatal Zod annotation and bundle-size warnings remain).
- `npm test`: PASS, **26 passed across 3 files** (129 ms). Added `tests/fields.test.ts` (6 tests covering `autocomplete`, label aliases, file uploads, ambiguous labels, custom ARIA widgets, password/OTP/CAPTCHA/hidden exclusions, summary counts, and accuracy evaluation).
- `npx playwright test --reporter=list` (sandboxed): **7/8 passed** (8.0 s). Test 8 (`Phase 2: detects mock application fields...`) was blocked by sandbox network isolation (`net::ERR_ACCESS_DENIED` connecting to `http://127.0.0.1:50974/`).
- `npx playwright test --grep "Phase 2" --reporter=list` (unsandboxed localhost only): **1 passed in 1.9 s**. `mock-application-phase2`: **12/12 expected checks correct, 0 incorrect, 1 ms scan latency**. Confirmed `Account password` is ignored (`never-read-this` absent from output), `Phone number` existing value is flagged and untouched, `Custom unsupported selector` is `unsupported`, `Ambiguous: code` is `ambiguous`, `Portfolio` appears after clicking **Next step**, `Dynamic question` appears after clicking **Add dynamic field**, and the **This page** UI tab renders cleanly.
- Limits: Tested against `mock/index.html` only; cross-origin iframes, shadow DOM portals, and real ATS websites (Workday, Greenhouse, Lever, etc.) remain untested. Phase 3 (autofill/copy assistance) and Phase 5 (AI) have not been started.
- Follow-up fix (`manifest.json`, `background.ts`, `content.ts`, `fields.ts`, `scanner-ui.ts`): enabled `all_frames: true` for embedded ATS iframes (Greenhouse/Lever/Ashby), attached the debounced `MutationObserver` unconditionally so late-hydrating SPA forms trigger the badge & popup, scoped login-form exclusion to password-bearing forms, aggregated per-frame badge state in `background.ts`, checked `chrome.permissions.contains` with an **`Enable job-site access`** button, and stopped swallowing real Chrome scan errors (now reports sanitized scheme/origin + exact Chrome error). Verified: `npm run build` PASS (`dist/content.js` 15.55 kB, `dist/background.js` 1.55 kB), `npm test` **28/28 PASS** (including login-modal coexistence), unsandboxed Phase 2 Playwright **2/2 PASS** (`mock-application-phase2` 12/12 in 1 ms + late-rendering SPA form auto-popup and badge `3`). Note: the 7 Phase 1 sandboxed Playwright tests were unchanged and not re-run after this tweak.

## Phase 3 — consent-gated autofill & clean UI, 2026-12-21

- `npm run build`: PASS (`tsc --noEmit`, Vite app build in 898 ms, standalone `dist/content.js` 18.82 kB in 50 ms; `dist/app.js` 920.80 kB, `dist/background.js` 1.75 kB, `dist/assets/app-BabGpeVw.css` 16.16 kB; existing nonfatal Zod annotation and bundle-size warnings remain).
- `npm test`: PASS, **31 passed across 4 files** (139 ms). Added `tests/match.test.ts` (3 tests covering profile-to-field matching, select/radio/checkbox/file matching, first/last name splitting, existing-value skipping, ignored-field hiding, and refusing to map certificate URLs to Portfolio).
- `npx playwright test --grep-invert "Phase 2" --reporter=list` (sandboxed): **7/7 passed** (7.5 s).
- `npx playwright test --grep "Phase 2" --reporter=list` (unsandboxed localhost): **2/2 passed** (3.1 s). `mock-application-phase2`: **12/12 checks, 1.1 ms**; verified direct jump to the clean Autofill panel (no `confidence`, `autocomplete=`, or `Account password` jargon), one-click **Autofill** populating `Full name`, `E-mail`, `Location` (`Remote`), `Willing to relocate` (checked), `Portfolio`, and `Resume` (`files.length === 1`), while preserving `Phone number` (`Existing user value`) and leaving `Account password` untouched. Late-rendering SPA form test passed with automatic popup and badge `3`.
- Limits: Tested on `mock/index.html` and a synthetic SPA fixture only. Real ATS portals with custom React/Shadow-DOM widgets, cross-origin file-upload restrictions, and live AI answer generation (Phase 5) remain untested / unstarted.

## Autofill reliability audit — 2026-12-22 (current results)

- `npm run build`: PASS, TypeScript, extension app and standalone content bundle. Existing annotation and bundle-size warnings remain.
- `npm test`: **35 passed / 4 files**, 146 ms final run.
- `npx playwright test --reporter=list --timeout=20000`: **11 passed**, 12.0 s final run, outside sandbox for localhost access.
- New regressions: exact city/state option matching; saved-but-unmatched copy fallback; ambiguous fields; unreviewed/multiple records; custom-control semantic fallback; camelCase mobileNumber; stable targets after insertion; delayed value rejection; preservation of index-zero meaningful select value and checked checkbox; live saved-profile updates while panel remains open; explicit iframe targeting without filling parent email.
- Retained tests: onboarding, PDF/DOCX/TXT extraction, duplicate handling, file retention/download/deletion, legacy migration and browser restart, dynamic/multi-step forms, password exclusion, native resume attachment and scalar autofill.
- Initial run: two unit expectations reflected old behavior (custom-widget reason text and ambiguous fields reported missing). Updated for intended semantics. First new browser test attempted to access navigation before onboarding state was loaded; corrected its setup by reloading after seeding the saved profile. Final full suite passed.

Verified only on local mock applications, a synthetic SPA, an iframe fixture and a delayed-reset fixture. The delayed-reset fixture is NOT React. No real ATS, actual React-controlled input, Shadow DOM control, cross-origin iframe, or custom-dropdown adapter is claimed verified. File attachment verifies the browser FileList, not server-side upload completion. The 150 ms acceptance window cannot guarantee later validation will not reject a value. Unit counts and selected extraction checks are not product-wide autofill success percentages.

To reproduce: `npm run build`, `npm test`, `npx playwright test --reporter=list`. Reload extension then job page. Confirm saved values and review provenance; open This page → inspect proposals → Autofill → review locally. Do not submit during testing.

## Two-way synchronization — 2026-12-22

Production build passed. Final unit run: **37 passed / 5 files**, 130 ms. Full Chromium suite: **12 passed in 12.1 s**. After tightening approved-answer scope to include query parameters, rebuilt and reran the affected two-way browser journey successfully.

The added journey verifies manual website location appears without rescan, remains unsaved until approval, saves after consent, panel relocation saves and fills, custom question answers save/fill and reappear after reload, and password contents are absent. Prior tests cover saved-phone filling, existing values, dynamic/multi-step forms, delayed rejection, iframe routing, documents and persistence. An initial new-test failure exposed empty page values masking saved suggestions; fixed and rerun.

Verified on local Chromium application fixtures, not live ATS or actual React components. Ambiguous controls are editable but their website values are not captured; custom ARIA widgets stay manual. Existing website values cannot be overwritten from the panel. Snapshot scans are debounced by 180 ms. Custom answer reuse requires matching question and origin/path/query; no broad cross-company reuse or AI is implemented. Completion labels reflect observed DOM state, not proof of who originally authored a preexisting value.

## Mock application redesign — 2026-12-22

Replaced the unstyled single-line fixture with a responsive fictional careers page, grouped application sections, resume upload area, dynamically revealed additional details, local-only completion feedback, and a separate compatibility lab. Added UTF-8 metadata to fix garbled punctuation. Password/privacy testing sits outside the application form so legitimate application synchronization is not excluded by the password-form guard.

Existing mock autofill regression: **1 passed in 1.9 s**, 12/12 classification checks. Inspected desktop/mobile screenshots; measured no horizontal overflow at 390 px. No real applications or network submissions are involved.

## Multi-step repair & final handoff validation — 2026-12-22

- Codex stopped at `00:41 IST` (`usage_limit_exceeded`) right after the Northstar continuous-consent regression passed (`1 passed, 3.4 s`), before updating `TESTING.md` or delivering its final report.
- Follow-up defects identified and fixed after reading Codex's rollout log and pasted handover attachment:
  - `src/style.css`: added `.af-continuous-toggle` (fixing the continuous-consent checkbox previously inheriting `width: 100%; display: block;`), `.af-editor` spacing, `.pill-danger`, `.af-state-label`, and `.af-error-text`.
  - `src/scanner-ui.ts`: restored original `baseLabel` (`Completed on website` / `Verified on website` / `Saved answer` / `Enter an answer`) when reverting a draft edit instead of resetting to `Ready`; added per-field `Invalid` pill + inline validation message; converted checkbox `displayValue` to `Yes`/`No` after single-field fill; tracked per-field `activeFills` so `Save & Autofill` on another field isn't dropped during a 150 ms verification window while `storage.onChanged` and continuous scans still wait until `isBusy()` clears; cleared `validationErrors` on session reset and edits.
- `npm run build`: **PASS** (`tsc --noEmit`, Vite app build in 889 ms, standalone `dist/content.js` 21.76 kB in 49 ms; `dist/app.js` 833.27 kB, `dist/assets/app-BQMw5toI.css` 17.11 kB, `dist/assets/answers-BZQHvIIz.js` 98.44 kB, `dist/background.js` 1.75 kB; existing nonfatal Zod annotation and bundle-size warnings remain).
- `npm test`: **PASS** — **38 passed across 5 files** (137 ms).
- `npx playwright test --reporter=list`: **PASS** — **13 passed in 15.2 s** (unsandboxed for local `127.0.0.1` mock servers), including `generated-pdf-hyperlinks` (11/11 in 174 ms), `mock-application-phase2` (12/12 in 1.5 ms), delayed rejection, iframe targeting, two-way sync, and `Northstar continuous consent fills newly revealed approved fields and stops when disabled` (3.0 s).
- Limits unchanged: verified on local synthetic/mock fixtures only; live ATS sites (Greenhouse, Lever, Ashby, Workday) and real React-controlled inputs remain unverified. No AI/RAG or auto-submission added.

## Side Panel UX cleanup & Portfolio approval — 2026-12-22

- Fixed all 6 user-reported Side Panel UX issues:
  1. Page floating popup (`[data-applypilot-indicator]`) automatically dismisses when **Open ApplyPilot** succeeds or when the Side Panel scans with `panelOpen: true`.
  2. Removed redundant inline `<input>` and `Save for future applications` controls from **`Filled`** and scalar **`Ready to fill`** rows (like Full name and Email).
  3. **`Filled`** items now move into a compact collapsed **`Completed (N)`** disclosure without editors; **`Fill now`** (fill once, no save) and **`Save & Autofill`** (save & fill) both remove the editor once filled.
  4. Omitted confusing `Ambiguous` / `Unsupported` compatibility-lab controls from the primary **Needs your input** list in `scanner-ui.ts` while keeping internal detection intact.
  5. Quick onboarding (`editor.ts`, `main.ts`) now surfaces detected primary profile links (`LinkedIn`, `GitHub`, `Portfolio`, `Coding profile`) with an approval toggle so finishing onboarding confirms them (`user-reviewed`) for automatic Step 2 filling; unreviewed links still prefill their extracted URL cleanly in `match.ts` instead of showing a blank box, and `answers.ts` `remember()` promotes confirmed links inside `knowledge.links`.
  6. Fixed sticky `.tabs` in `style.css` (`top: 0`, `flex-wrap: wrap`, compact padding) so all 5 tabs fit cleanly in the Side Panel without horizontal clipping.
- Verification: `npm run build` **PASS** (`dist/app.js` 836.33 kB, `dist/content.js` 21.91 kB, `dist/assets/app-DPjM7KOS.css` 17.30 kB); `npm test` **39/39 PASS** across 5 files (142 ms); `npx playwright test --reporter=list` **13/13 PASS** in 15.7 s (including popup auto-dismissal, `Fill now` without saving, collapsed `Completed` rows without editors, and hidden `Ambiguous`/`Unsupported` noise).

## Streamlined `This application` / `Profile` navigation & manual submit review — 2026-12-22

- Replaced the 5-tab top bar with a segmented 2-tab bar (**`This application`** | **`Profile`**); nested **`Details`**, **`Preferences`**, **`Resumes`**, **`Knowledge`**, and **Data & privacy** inside the `Profile` workspace so they stay hidden while filling an application.
- Redesigned the `This application` Side Panel UI with a summary hero card, live completion progress bar, custom pill switch for continuous autofill, `Required` badges on remaining fields, and a green **`Review & locate Submit ↗`** card (`focusSubmitButton` in `src/detect.ts` / `src/content.ts`) that scrolls/highlights the page's Submit button for final manual review without ever clicking submit.
- Verification: `npm run build` **PASS** (`dist/app.js` 839.15 kB, `dist/content.js` 22.83 kB, `dist/assets/app-CglKs4Qb.css` 19.76 kB); `npm test` **39/39 PASS** across 5 files (136 ms); `npx playwright test --reporter=list` **13/13 PASS** in 16.1 s (including native quick-onboarding link confirmation without worker overrides, hidden Profile sub-tabs during `This application`, and safe manual Submit highlighting without submission).

## Phase 4 validation — 2026-12-22

Production build passed (existing large-bundle and dependency annotation warnings remain).
All 49 unit tests passed across eight test files. Chromium integration: 14/14 passed with
browser/localhost execution outside the sandbox. Existing extraction, migration, restart,
original-file persistence, iframe and multi-step tests remain in the suite.

New unit coverage exercises persistent answer metadata, preservation of legacy answers and
candidate data, cross-application reuse, company/role/application restriction, project context,
factual paraphrases versus narrative meaning, changed/deleted/unreviewed sources, expiry and
Phase 5 context filtering. The new Chromium fixture saves and reuses an answer across URLs,
changes an application's heading at the same URL, rejects an old fill request, verifies consent
revocation and prevents reuse of a previous application's answer, then edits candidate knowledge
and checks stale review behavior. A real race in fill-response scan adoption was reproduced and fixed.

Retrieval benchmark: ten labelled questions across eight synthetic schema-shaped project reports;
top-1 project accuracy 10/10 (100%), hit/recall at 3 10/10 (100%), with an unrelated-query negative
case. Questions cover distributed systems, accessibility, performance, deployment, testing,
authentication, databases, leadership, scalability and reliability. These are curated local
examples, not a statistical estimate of public-site or arbitrary-language performance.

Commands: npm run build; npm test; npx playwright test.

## P0 Compatibility & Zoho / Google Forms / Webflow validation — 2026-12-22

- `npm run build`: PASS (`tsc --noEmit`, Vite app build + standalone `dist/content.js`).
- `npm test`: **53 passed across 9 files**, including `tests/compatibility.test.ts` (portal detection, read-only job context extraction, CAPTCHA/Turnstile exclusions, photo/position safety, and multi-signal `summarizeScan` preserving login/contact-us negatives).
- `npx playwright test --reporter=list`: **17 passed** (outside sandbox for localhost fixtures), adding `zoho-recruit-e2e`, `google-forms-e2e`, and `webflow-cognivance-e2e` in `tests/browser/compatibility.spec.ts` alongside all 14 existing Phase 1–4 tests.
- Earlier live public read-only scan check (`sparkplusacademia.zohorecruit.in` + `www.cognivance.com/application-form`): Zoho listing extracted full metadata + `applyCtaText: "I'm interested"`; Zoho opened form detected `18` fields (`17` active, `15` recognized, `CAPTCHA` ignored) and `34` fields after expanding Educational & Experience rows; Cognivance Slide 1 detected `6/6` active recognized fields and Slide 2 detected `Resume` + `Cover Letter` with Turnstile ignored. (Note: the Zoho posting subsequently closed as of the v0.2.0 benchmark run.)

## v0.2.0 Universal User-Initiated Extraction & Real-World Benchmark — 2026-12-22

- **Manifest & privacy boundary (`tests/browser/universal.spec.ts`)**: verified unmodified `dist/manifest.json` omits `content_scripts` and `host_permissions`, keeps `activeTab` + `scripting` + `optional_host_permissions`, injects zero popup/badge/content-script during normal browsing, and shows an honest permission banner when `Start Scan` runs without an `activeTab` grant.
- **Test harness isolation (`tests/browser/ext-helper.ts`)**: `grantLocalhost: true` copies `dist/` to `os.tmpdir()` and adds localhost `host_permissions` only in that temporary copy to simulate post-toolbar-click `activeTab` for deterministic E2E tests.
- **Live real-world read-only benchmark (`BENCHMARK.md`)**: 13 live public forms tested in **Brave Browser** (primary) and **Chromium** (secondary) via `scratch/benchmark_real_forms.mjs` (temporary copy of `dist/`):
  - **184** GT accessible non-sensitive logical questions, **185** extracted (`184/184` control recall, `184/185 = 99.5%` control precision, `172/185 = 93.0%` clean label precision, `0` unresolved, `46` sensitive excluded including all 12 payment/SSN/ID fields on RoboForm).
  - Duration: **4.6–14.7 ms** (Brave) and **3.7–13.7 ms** (Chromium).
- **Bugs caught and fixed during E2E + live benchmarking**:
  - `src/scanner-ui.ts`: default-selected autofill checkboxes only for the primary frame when multiple frames are scanned; unified `adoptFrameResult()` so same-URL application identity changes revoke `continuous` consent and clear context/drafts/outcomes; collapsed inline editors on `filled`/`existing` items; fixed `resolveTargetTab()` when `tab.url` is redacted under `activeTab`.
  - `src/universal-extract.ts`: prevented spatial label stealing across `contenteditable`/claimed labels; checked repeated-block headings before outer `<section>`; read Zoho skill chips in `answerStateForControl()`; skipped React-Select `aria-hidden="true"` `tabindex="-1"` validation dummy inputs while propagating `required`; extracted `[role="group"]` `<button aria-pressed>` toggle groups even with hidden form-library inputs; stripped hidden/status nodes in wrapping `<label>` and recognized `✱` (U+2731); grouped non-`<fieldset>` checkboxes (`name`/wrapper row) + inline `<td>` text labels; expanded ancestor sibling walk depth to 5; added post-label sensitive-field exclusion; grouped Month/Day/Year composite date `<select>`s.
- **Limits & blocked checks**: Google Forms live URL, Microsoft Forms, Typeform, Jotform (missing form ID), closed Zoho posting, and login-gated portals (Workday, LinkedIn, Wellfound, Internshala, Naukri) remain unverified live. Chrome DevTools MCP (`DevToolsActivePort`) was unavailable because Chrome remote debugging was disabled. See `BENCHMARK.md` for full table and manual testing steps.

## v0.3.0 HARMAN Select2, Mapping, Automatic Autofill & Consumer UI — 2026-12-22

- **Live HARMAN check**: `https://jobsearch.harman.com/` timed out after 25 s in headless Brave (`TimeoutError` on `domcontentloaded`), so live DOM inspection was blocked honestly without bypassing protections. A faithful offline Avature/Select2 fixture (`tests/browser/harman.spec.ts`) exercises every reported defect.
- **Unit tests (`tests/harman.test.ts`)**: drop-cap PDF name joining (`J` + `AYENDRA` → `JAYENDRA`, `J. Patel` preserved), refusing broken 1-letter initial splits + explicit `firstName`/`lastName` override, `splitInternationalPhone('+91 9876543210')` calling code vs national phone mapping, `Preferred Name` exclusion, `consent` auto-fill prohibition, single-vs-multi `skills` guard, and `inferDefaultScope()`.
- **Regression benchmark (`benchmark_real_forms.mjs --browser=brave`)**: re-run across all 13 live public forms with identical question counts (`6, 19, 7, 36, 15, 10, 13, 26, 1, 7, 7, 27, 11 = 185`). Controls whose only labels were generated IDs (`question_38784354002`/`Select...` on Twitch, `hobbiesWrapper` on DemoQA) are now honestly flagged `unresolved` instead of inventing fake questions from IDs.
- **Build / Unit / E2E**:
  - `npm run build`: **PASS** (`tsc --noEmit`, Vite app build + `dist/background.js` + `dist/content.js`; nonfatal Zod annotation & bundle-size warnings remain).
  - `npm test`: **PASS — 10/10 files, 59/59 tests** (`266 ms`; `synthetic-multi-entry` 12/12 in `5.56 ms`, `retrieval-labelled-projects` 10 questions `top1: 1`, `recallAt3: 1`, `harman.test.ts` 6/6).
  - `npx playwright test --reporter=list`: sandboxed run passed 7/7 non-network tests and hit `net::ERR_ACCESS_DENIED` on the 14 `127.0.0.1` tests; unsandboxed run **PASS — 21/21 tests in 28.1 s** (`zoho-recruit-e2e`, `google-forms-e2e`, `webflow-cognivance-e2e`, `generated-pdf-hyperlinks` 11/11 in `182 ms`, `mock-application-phase2` 12/12 in `6.8 ms`, `Northstar` `3.1 s`, `harman-select2-e2e` `1.6 s`, `phase4` `986 ms`, `universal.spec.ts` 3/3 incl. Brave `706 ms`).

## v0.4.0 Universal One-Click Activation, Compact Header & Multi-Step Workflow — 2026-12-22

- **Build**: `npm run build` **PASS** (`tsc --noEmit`, `dist/app.js` `866.58 kB`, `dist/content.js` `111.28 kB`, `dist/background.js` `2.52 kB`, `dist/assets/app-CFJ6wXeS.css` `28.22 kB`; existing nonfatal Zod annotation & bundle-size warnings remain).
- **Unit tests** (`npm test`): **PASS — 11/11 files, 63/63 tests** (`268 ms`), adding `tests/app-actions.test.ts` (4 tests for `pickPrimaryAndBackActions`).
- **Playwright E2E** (`npx playwright test --reporter=list`, unsandboxed): **23/25 passed** on the initial run; after fixing the two test expectations (fresh-onboarding return clicking `#start-scan-btn` in `extension.spec.ts`, and expanding `Optional questions` + matching native validation text in `workflow.spec.ts`), both remaining tests **PASSED** (`2.3 s` and `1.5 s`), giving **25/25 passing** including:
  - `one-click activation, compact 3-icon header, profile round-trip, expand & collapse lifecycle` (`669 ms`)
  - `multi-step modal workflow: validation error, Continue auto-rescan, confirmation & verified submission` (`2.3 s`, verifying generic ARIA combobox, `contenteditable`, active `<dialog>` scoping excluding background search/newsletter, validation errors, auto-rescan on `Continue`, explicit confirmation before `Submit`, reference number `APP-2026-9841`, and local `applypilotHistory` persistence)
  - `unconfirmed submission never claims success when confirmation text is absent` (`3.1 s`)
  - `held-out multilingual unseen form (French buttons & confirmation) in Brave` (`1.8 s`, `Suivant` / `Précédent` / `Soumettre la candidature` / `Votre candidature a été envoyée`)

## Deterministic baseline harness (2026-12-22, partial)

Commands: `npm run test:quick`, `npm run test:browser`, `npm run benchmark`,
`npm run test:stress`. Set `BENCHMARK_SEED` to reproduce a run and
`BENCHMARK_CASES` to change its combination count. JSON results, including every
classification mismatch and replay index, go to ignored
`benchmark-results/deterministic.json`. Each run replaces that file.

The corpus currently has **38 independent intents**, not 2,000 independent
questions. Ten synthetic profiles and case/punctuation variations produce
10,000 seeded combinations by default. The held-out wording families are
reported as evaluation cases and are not production tuning inputs. The safety
assertion fails on unsafe fill proposals; classification mismatches remain
visible in the report rather than being asserted as passing classifications.
The stress command repeats this corpus one million times; it is a planner CPU
stress test, not an overnight browser or memory-leak qualification.

Initial 10,000-case measurement: 9,034 correct classifications (90.34%), zero
unsafe fill proposals, 4,667 correct abstentions. These counts do not establish
answer correctness. Genuine AI requirement rate is unknown, explicitly null.
Unsupported language, missing facts and missing deterministic implementations
are not evidence that AI is necessary.

Remaining work: representative candidate histories and conflicts, 2,000+
independently labelled questions, independent answer-value oracles, 100+ generated
DOM scenarios, actual React/Angular/Vue fixtures, expanded adversarial browser
coverage, per-split precision/recall and retrieval metrics, resource/observer
instrumentation and overnight browser stress. Existing browser fixtures remain
the browser regression suite; this addition does not expand their coverage.
Phase 5 remains paused.

Validation for this increment: production build passed; 12 unit files / 65 tests
passed (298 ms); million-combination planner stress passed (1.76 s total Vitest
run); existing Playwright suite passed 25/25 (36.3 s), including Brave fixtures.
The first sandboxed browser attempt failed all 25 tests due to browser/localhost
restrictions; the approved unsandboxed rerun passed. Build emitted existing
bundle-size and dependency annotation warnings.

## Expanded development infrastructure — 2026-12-22 (still incomplete)

- Independent answer oracle: 150 candidate/question expectations across ten profiles;
  verifies actual planned values, preserves abstention for unapproved email, and records
  classification separately in `benchmark-results/answers.json`.
- Development catalogue: 200 distinct semantic requests and 2,000 phrasings using ten
  shared request frames. This is **not 2,000 independently authored realistic variations**.
  `catalogue-evaluation.test.ts` enumerates all 20,000 candidate/question pairs and writes
  `benchmark-results/catalogue.json`. Passing enumeration is not passing answer accuracy.
  Initial results: 18,590 correct, 1,410 incorrectly populated, zero omitted expected
  answers. Missing information dominates this sparse-profile corpus; do not interpret
  its aggregate correct rate as a representative product success rate. Incorrect answers
  require root-cause review, including inferred name components and overly broad aliases.
- Form generator: ten structures crossed with ten behavior settings, 100 matrix cases.
  Uses actual extension UI activation and website value assertions. Native text/email only;
  conditional and multistep currently share a reveal transition. This is not yet 100
  independently designed scenarios or React/Angular/Vue qualification.
- `npm run test:generated`: build and run generated browser cases. Run all browser cases
  with `GENERATED_FORMS=1 npx playwright test`. Normal browser runs skip generated cases.
- CDP attachments measure activation-to-fill elapsed time, page heap and page task time
  before/after each generated workflow. These are page metrics, not extension-wide memory,
  CPU attribution, scan-only latency or leak bounds.
- Lifecycle test instruments MutationObserver in the extension isolated world, checks
  twenty start/stop cycles, verifies zero active observations after Stop Scan and confirms
  no scanner injection in an unrelated tab. It does not prove zero total browser overhead.

Regression found: delayed visibility inside open Shadow DOM did not trigger extraction.
The observer now watches accessible shadow roots and newly inserted hosts. Its single
`disconnect()` releases all observed roots and the root registry is cleared on Stop Scan.
Attaching a shadow root to an existing host without any observable DOM mutation still
requires an explicit rescan; closed roots remain inaccessible.

Validation: production build PASS; 68 unit tests / 15 files PASS (440 ms). Initial
100-case generated run: 99 passed, one shadow-delayed failure. After the fix, full
browser suite: **126/126 PASS in 1.9 minutes**, including the generated matrix,
observer lifecycle and existing Brave fixtures. Generated matrix itself ran Chromium.
No external AI requests or real application submissions were introduced.

Remaining: independently authored paraphrases, richer candidates, calculation/date/value
oracles, new sealed evaluation corpus (earlier held-out wording was exposed during fixes),
framework controls, distinct complex workflows, stage-specific extraction/retrieval metrics,
automated root-cause triage, persisted aggregate resource reports and overnight browser tests.
The comprehensive testing request is not complete and Phase 5 remains paused.

## Cleanup first-batch validation — 2026-12-22

Before and after: build/type checking PASS, 68 unit tests PASS, 126 browser tests
PASS with generated forms enabled. Deterministic catalogue results identical;
planner results identical excluding timing. See CLEANUP_AUDIT.md for rollback,
raw report paths, timing comparison and incomplete audit scope. Assertions and
expected results were not changed.

## Curated dataset first integration — 2026-12-22

See CURATED_TESTING.md for category-level accounting and incomplete scope. Build
and type checking passed; 70 unit tests across 17 files passed (355 ms). The
question evaluation enumerates all 500 but executes only 39 materialized cases:
38 correct, one known incorrect proposal. Nine baseline failures were corrected
with generalized intent guards and aliases, covered by strict regression assertions.
The first Playwright collection attempt failed on a missing JSON import attribute;
corrected the harness import and reran. No external AI calls were added.

Browser validation: 34 passed, 0 unexpected failures, 100 skipped, 40.93 seconds. The 100 opt-in generated matrix cases were skipped; eight curated fixtures and 26 existing/lifecycle tests ran. Raw report: `/tmp/applypilot-curated-browser.json`.
