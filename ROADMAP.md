# Roadmap

## Phase 1 — implemented foundation; automated smoke tests passed

- [x] MV3 extension build, onboarding and side-panel entry.
- [x] Local structured profile and reviewed source references.
- [x] PDF, DOCX and TXT extraction with embedded links and quality warnings.
- [x] Explicit review/correction, duplicate detection and preservation of existing values.
- [x] Manual project JSON entry, external analysis prompt, validated report import.
- [x] Editing, local export and deletion.
- [x] Unit test and Chromium extension test harnesses; mock application forms.
- [x] Production build, 6 unit tests and 2 Chromium integration tests passed on 2026-12-21.
- [ ] Complete representative extraction accuracy corpus and precision/recall measurement.
- [ ] Automatic extension reload (watch rebuild is available).
- [ ] Confirm production readiness after compatibility and robustness validation.

## Phase 2 — implemented (read-only detection; approved 2026-12-21)

- [x] Application form detection and visible/accessible field scanning (`src/detect.ts`, `src/content.ts`).
- [x] Deterministic field classification with `autocomplete`, aliases, confidence, reasons, options, and existing-value flags (`src/fields.ts`).
- [x] Password, OTP, hidden, submit, and CAPTCHA/anti-bot field exclusions (never reads password values).
- [x] Dynamic field (`MutationObserver`, debounced 250 ms) and multi-step visibility detection.
- [x] Side-panel **This page** read-only inspection UI (`src/scanner-ui.ts`) with status filter chips.
- [x] Standalone IIFE content-script build (`vite.content.config.ts`) with upfront `http://*/*` & `https://*/*` host access (user-approved) and dismissible form-detected popup card + toolbar badge.
- [x] Validation: production build, 27 unit tests, 7/7 sandboxed Chromium tests + Phase 2 live `127.0.0.1` mock-application test (12/12 expected checks, 0.7 ms scan latency).
- [ ] Broad real-world job-board compatibility benchmark (Greenhouse, Lever, Workday, Ashby, etc.).

## Phase 3 — implemented (consent-gated autofill & clean UI; approved 2026-12-21)

- [x] Deterministic knowledge-to-field matching (`src/match.ts`) with option/checkbox/radio/file support and zero password/ignored exposure.
- [x] Consent-gated one-click **Autofill X fields** button with per-field checkboxes and post-fill verification (`src/detect.ts` `applyFill` using native setters + React-safe events).
- [x] Existing user values are never overwritten by default; resume attachment falls back to manual Download when blocked or missing.
- [x] Clean consumer Autofill UI (`src/scanner-ui.ts`) — removed raw `confidence`, `alias`, `autocomplete`, and `ignored` debug jargon; added one-click `Copy` buttons.
- [x] Direct open to **This page** when opened from a detected form's popup or toolbar icon.
- [x] Validation: production build, 31 unit tests, 7/7 sandboxed Chromium tests + 2/2 unsandboxed Phase 2/3 localhost Chromium tests (end-to-end fill + resume upload + existing-value preservation verified).
- [ ] Cross-ATS real-world autofill compatibility testing (Greenhouse, Lever, Workday, Ashby, custom React selects).

## Later phases — not started; approval required

4. Retrieval and approved answer reuse.
5. Fixed AI provider backend, RAG, evidence verification and usage metrics.
6. Resume selection, approved tailoring and document uploads.
7. Final review, user-confirmed tracking and knowledge updates.
8. Security hardening, performance measurement, compatibility, beta and launch.

## Phase 1 structured onboarding improvements

- [x] Conservative normalization with separate original text; geometric PDF layout ordering and link association.
- [x] Deterministic structured recognition beyond email, with one draft-review approval step.
- [x] Repeatable education, experience, projects and achievements; professional links.
- [x] Categorized skill autocomplete, aliases, custom values and removable chips.
- [x] Local country/state/city suggestions, custom locations and optional address fields.
- [x] Progressive optional job preferences, dates, multi-selects and custom values.
- [x] Non-destructive legacy migration, conflict preservation and source distinctions.
- [ ] Broad representative/adversarial resume corpus and calibrated extraction benchmarks; no claim of universal parsing accuracy.

The user clarified that robustness must target varied resumes rather than one personal regression file. Only synthetic fixtures were used; no personal resume was requested again or committed. Phase 2 remains unstarted.
- [x] Final validation: production build, 14 unit tests, 4 Chromium integration tests (including full browser restart and legacy migration) passed.

## Resume-first onboarding revision

- [x] Resume upload first, skip option, processing progress and one editable profile.
- [x] Optional preferences and additional knowledge steps; extracted repository suggestions.
- [x] Collapsed extraction diagnostics; extracted/missing field hints.
- [x] Original resume retention and download via local IndexedDB; deletion covers both stores.
- [x] Regression assertions for C / C++ / C# distinction.
- [x] Browser coverage for repeated imports, conflicts, single form, byte-identical download and subsequent editing.
- [x] Final resume-first validation: production build, 15 unit tests and 5 Chromium integration tests passed. Phase 2 remains untouched.

## Two-step onboarding and compact profile management

- [x] Upload/skip → contact review → Finish. No detailed review or preference requirement.
- [x] Dashboard sections with counts and unreviewed extraction status; independent editing controls.
- [x] Remove repetitive field annotations and collapse diagnostics/data tools.
- [x] Explicit skill lists, education-field splitting, achievement bullets, URL exclusion and coordinate-aware PDF link association.
- [x] Preserve unreviewed detailed claims after quick onboarding.
- [x] Final two-step onboarding validation: production build, 17 unit tests and 6 Chromium integration tests passed (with save-race guard and duplicate preference button removed). Phase 2 remains untouched.
- [ ] Consented real-world extraction benchmark; no personal resume supplied in this session.
- [ ] Optional one-request AI extraction evaluation only if representative evidence warrants it and a fixed-provider backend is configured.

Progressive application-time questions are documented as a later-phase contract; no Phase 2 functionality was introduced.

## 2026-12-22 autofill reliability repair (explicitly authorized)

- [x] Audit field matching, persisted knowledge, frame routing and insertion/verification.
- [x] Generic exact dropdown matching, new field aliases, review gating and accurate fallback reasons.
- [x] Live persisted-profile refresh; frame-addressed scan/fill and stable element identities.
- [x] Preserve checked boxes/first meaningful select options and reject stale/read-only targets.
- [x] Delayed native-value validation and regression coverage.
- [ ] Real ATS and React controlled-component compatibility qualification.
- [ ] Tested site-specific custom-dropdown adapters and structured custom-answer reuse.

No AI/RAG or automatic submission added. Earlier Phase-1-only notes are historical, not the current approved scope.

## Two-way form synchronization

- [x] Debounced native application input observation with transient page values.
- [x] Editable panel answers, explicit remember/save-and-fill actions and conflict confirmation.
- [x] Exact-question/application-scoped approved answer store and export/deletion integration.
- [x] Preserve panel drafts and provide saved-answer/manual fallback after failed fills.
- [ ] Broad real-site, React-specific and custom-widget qualification remains outstanding.

## Critical multi-step repair

- [x] Reproduce absent continuous mode in Northstar before changes.
- [x] Separate transient drafts from verified results; refresh profile before bulk fill.
- [x] Opt-in continuous empty-field filling with attempt limits and navigation revocation.
- [x] Scope portfolio review to the matched link; Yes/No presentation and field-specific validation.
- [x] Northstar next-step and disabled-mode regressions.
- [ ] Cross-document application identity and real ATS compatibility remain unverified.
