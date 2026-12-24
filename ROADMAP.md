# Roadmap

## Workflow stabilization

- [x] Consolidated verification, grouped choices, session restoration, trusted session credentials and explicit AI sharing consent.
- [x] Selected AI review, upload fallback, responsive navigation and native and ARIA internship fixtures.
- [ ] Authorized live model and real employer form qualification. See STABILIZATION.md for current checks.


## Phase 5 — user-selected BYOK provider migration, authorized 2026-12-23

- [x] Gemini, OpenAI and OpenRouter adapters behind one background-worker provider interface; explicit user selection, one active model and no automatic failover.
- [x] Local encrypted credential vault with user unlock secret; key use restricted to the background worker; connection/model validation, replacement, removal, and AI-off setting.
- [x] The earlier localhost backend remains as a legacy development prototype and is no longer used by the extension.
- [x] Deterministic and saved-answer gate before a user-requested AI suggestion; bounded approved-evidence retrieval, structured response validation, reviewed fill action, batch endpoint, bounded cache and usage metrics.
- [x] Generic profile save no longer promotes all resume-extracted facts to reviewed.
- [x] Optional AI-assisted resume interpretation preserves excerpts and unreviewed provenance; deterministic skill/project ranking and structured question interpretation are implemented.
- [ ] Evaluate claim support, project/skill selection quality and question interpretation on independent labelled fixtures and a bounded live-model sample. Current citation, text, number, option and authorship checks are conservative safeguards, not semantic proof.
- [ ] Bounded live-model evaluation with explicitly configured user credentials, and coverage/accuracy/latency/token comparison to the deterministic baseline. Mocked adapter and browser tests do not establish live provider compatibility.

Historical notes below describe prior milestones and are superseded where they say Phase 5 is paused.

## Public release work in progress — 2026-12-23

- [x] Add transient application-session answer observation, post-confirmation learning review, scoped approval, duplicate/conflict handling, and narrow resume-link reuse.
- [x] Apply one cream-and-black light palette throughout the extension; hide the earlier theme selector and ignore saved theme preferences.
- [ ] Qualify learning through representative multi-step, cross-document and real ATS browser fixtures. Current observation is limited to accessible scanned documents; a cross-document website submission outside ApplyPilot cannot always be confirmed.
- [ ] Finish independently executable 500-case corpus. Current curated runner implements 73 question setups and enumerates 427 other scenarios without an oracle. See CURATED_TESTING.md.
- [ ] Complete a whole-extension contrast and keyboard audit of the light interface.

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

## Phase 4 — functional local milestone completed, 2026-12-22

- [x] Persistent scoped approved-answer metadata without deleting legacy answers.
- [x] Cross-application technical/factual reuse and explicit company/role/project restrictions.
- [x] Expiry and candidate/source change review gates; stale answers excluded from autofill.
- [x] Existing panel integration, copy fallback and manual question retrieval.
- [x] Observable same-URL identity changes revoke continuous consent; execution-time identity check.
- [x] Labelled local retrieval baseline and Chromium cross-application/race regression.
- [x] Evidence-bearing Phase 5 handoff contract, without external calls or generated answers.

Phase 5 is ready to begin as a separate authorized implementation. It is not implemented here.
Real ATS qualification and larger independently labelled retrieval corpora remain ongoing quality
work; invisible job changes without observable identity signals cannot be inferred safely.

## Universal User-Initiated Form Extraction Engine (v0.2.0) — 2026-12-22

- [x] Minimal MV3 permissions (`activeTab`, `scripting`, `storage`, `sidePanel`, `optional_host_permissions`); removed declarative `content_scripts`, mandatory `host_permissions`, automatic job-portal detection, and auto-injected floating popups.
- [x] Dormant-by-default `src/content.ts` with explicit `Start Scan`, `Rescan`, `Stop Scan`, dynamic `MutationObserver` cleanup, SPA navigation revocation, and fresh activation after cross-document navigation.
- [x] Standardized serializable `UniversalQuestion` schema (`src/universal-schema.ts`) decoupled from DOM locators, widget adapters, and autofill compatibility.
- [x] Multi-strategy extraction (`src/universal-extract.ts`, Strategies A–F): explicit, structural, spatial, grouped (radio/rating/checkbox/matrix/composite-date/toggle-button/repeated blocks), separate text-first fallback, consolidation, open Shadow DOM traversal, and post-label sensitive-field exclusion.
- [x] Side Panel integration (`src/scanner-ui.ts`) with single-origin permission prompt, ordered questions, options, limits, `Copy`/`Download`, collapsed editors on filled/existing fields, and Developer Diagnostics panel (`#diagnostics-panel`).
- [x] Automated Playwright E2E suite passing `20/20` (19 Chromium + 1 Brave smoke check) plus `53/53` unit tests.
- [x] Initial real-world read-only benchmark across **13 live public forms** in both **Brave** (primary) and **Chromium** (secondary) documented in `BENCHMARK.md` (`184/184` rendered controls discovered, `184/185` control precision, `172/185 = 93.0%` clean label precision, `0` unresolved, `46` sensitive excluded, `4.6–14.7 ms` Brave).
- [x] v0.3.0 HARMAN fixes & consumer Side Panel redesign: PDF drop-cap name joining, explicit `firstName`/`lastName` override, `phoneCountryCode`/`phoneExtension`/`consent` canonicals, calling-code vs national phone splitting, Select2 consolidation & reusable adapter, multi-select skills preservation, generated-ID filtering, container-safe required detection, placeholder stripping, automatic safe autofill after **Start Scan**, collapsed 1-line **Completed fields**, zero per-card scope/debug clutter, and **Profile → Settings & advanced** toggles for auto-fill, Developer mode, and saved answer memory. Verified with `npm test` (`10/10` files, `59/59` tests in `266 ms`), Playwright E2E (`21/21` passed in `28.1 s`, including `harman-select2-e2e` and Brave), and the 13-form live Brave regression benchmark (`185` extracted).
- [x] v0.4.0 universal one-click activation, compact 3-icon header (`UserRound`, `Maximize2`/`Minimize2`, `PanelRightClose`), removed large `This application`/`Profile` tabs, `← Back to application` preserving state, `?view=full&tabId=` expanded workspace, native side-panel collapse (`window.close()` + suspension), active region/modal scoping (`src/app-actions.ts`), generic `generic-combobox` & `contenteditable` adapters, multilingual semantic action discovery, dynamic sticky action footer, user-initiated multi-step navigation with auto-rescan, validation error mapping, confirmation-gated final submission with conservative verification, and local `applypilotHistory`. Verified with `npm run build`, `npm test` (`11/11` files, `63/63` tests), and Playwright E2E (`25/25` passing incl. held-out French unseen form in Brave).
- [ ] Live unblocked HARMAN verification (site timed out in headless Brave; covered by `tests/browser/harman.spec.ts` Select2 fixture).
- [ ] Expand real-world benchmark from 13 verified forms toward 50–100 (including live public Google Forms, Microsoft Forms, Typeform, Jotform, and user-driven login-gated checks on Workday/LinkedIn/Wellfound/Internshala/Naukri).
- [ ] Reduce remaining imperfect label cases (`Attach` vs `Resume/CV` on Greenhouse, top autofill dropzone sidebar bleed on Ashby, split `Custom` pronoun checkbox on Lever, humanized ID fallback on DemoQA, composite `Date` label on RoboForm).
- [ ] Phase 5 (external AI intelligence layer) remains paused until explicitly authorized.

## Pre-Phase-5 deterministic benchmark (partial)

- [x] Seeded planner baseline with independent expected classifications, ten synthetic profiles and failure JSON.
- [x] Regression guards for third-party contacts, distinct compensation facts and conditional relocation.
- [ ] Comprehensive corpus, generated browser scenarios, answer oracles and resource metrics (see TESTING.md).
- [ ] Determine genuine AI requirements from a representative baseline. Phase 5 remains paused.

- [x] Independent planned-value oracle and 20,000-pair development catalogue evaluation.
- [x] 100-case native DOM matrix, actual-extension value assertions and observer lifecycle regression.
- [x] Fix delayed Shadow DOM updates discovered by generated tests.
- [ ] Independently authored question diversity, richer answer fixtures, framework scenarios,
      clean final holdout and full performance/accuracy reporting remain incomplete.

## Universal extraction follow-up — 2026-12-23

- [x] Fix matrix row ownership, caption priority, row-level values, and all-row completion; fix composite-date all-component completion.
- [x] Add Chromium regressions for a one-row fallback, partial and completed groups, and four seeded unseen table layouts.
- [ ] Qualify hidden rows, irregular column/control alignment, nested grids, and more independently authored forms.
# Application workflow rearchitecture — 2026-12-23

- [x] Deterministic planning and fill precede optional page AI.
- [x] One batched generation attempt per logical page key, with explicit retry, session storage ledger, and validated result reuse.
- [x] Consolidated editable AI review with individual approval, rejection and approve all.
- [x] Same-URL step, backward navigation and different-URL browser regressions; stable scan ID across user initiated cross-document steps.
- [x] Dedicated Assistant, Candidate Profile, Resumes, AI Settings and Application History navigation.
- [x] Local page-level application history with questions, answer sources, edits, fills, validation failures and submission state.
- [ ] Large randomized multi-page corpus, website reload qualification and real ATS qualification.
