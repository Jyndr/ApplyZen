# Architecture

The authoritative complete product architecture is preserved in PRODUCT_SPEC.md. Implementation stops at Phase 1.

## Current responsibilities

- `src/background.ts`: toolbar entry point and trusted-context storage restriction.
- `src/main.ts`: onboarding, explicit import approval, correction, project editing, export and deletion.
- `src/model.ts`: profile types, source provenance, project schema, conservative suggestions and external prompt.
- `src/extract.ts`: local PDF.js/Mammoth/text extraction, links, size/page limits and quality warnings. SHA-256 identifies duplicate bytes; this is deduplication, not protection of stored data.
- `src/storage.ts`: versioned single local-storage snapshot. Writes complete before success is displayed.
- `public/manifest.json`: MV3, storage and sidePanel only; no host permissions or content scripts.
- `mock/`: isolated application fixture for later field-recognition work.

Document bytes → extraction and warnings → user correction → explicit approval → source and candidate profile in chrome.storage.local. Project JSON → schema validation → user approval → reusable report with file citations. Source IDs connect suggested facts to document evidence. Manual edits change provenance to user-reviewed. Data stays local; no external network requests or AI calls are made by the application.

## Subsequent agreed flow

Onboarding sources feed searchable candidate knowledge. Application detection uses deterministic recognition first; approved facts and answers precede optional focused retrieval and fixed-provider AI. Answers require evidence and review. Automatic, assisted and manual copy workflows coexist. Resume recommendation and approved tailoring preserve originals. A final review precedes manual submission; tracking begins only after user confirmation. Changed sources must eventually mark dependent answers stale.

Future AI credentials belong solely on a limited backend with consent, validated structured outputs, request limits and usage metrics. Neither provider routing nor billing is in scope. External content is always data, never agent instructions.

## Current constraints

One onboarding editor at a time: whole-state storage writes do not merge concurrent tabs. Chrome storage quota applies; failed writes display errors. The version-1 envelope now includes an additive structured knowledge object; older profiles migrate non-destructively. Original PDF content-stream order is retained separately; normalized text uses geometric ordering with limited two-column inference. DOCX paragraph structure is approximated; original pagination is unavailable. OCR is explicitly unavailable. Empty/scanned pages require manual text entry. Reports have supporting paths but no automated repository verification or crawling.

## Structured knowledge update

`knowledge.ts` adds typed optional location, repeatable records, profile links, skills, preferences and provenance to the storage envelope. The legacy `profile` remains for backward compatibility; `knowledge` is the authoritative structured editor state. Legacy free-text fields are preserved rather than guessed into records. `recognize.ts` performs deterministic section/field recognition and conservative normalization; `layout.ts` orders PDF fragments geometrically and flags inferred two-column layouts. `catalog.ts` owns skill categories and aliases. `editor.ts` renders progressive forms, chip selectors and local geography. `scripts/locations.mjs` generates an ODbL-licensed local index with upstream notices.

Imported source text is retained separately from normalized/link-enriched text. Review drafts remain in memory until approved. Merge preserves populated scalar fields and reports conflicts; list entries deduplicate exact case-insensitive representations, not semantically different descriptions. Provenance distinguishes user-provided, resume-extracted, user-reviewed, AI-generated, and AI-generated-and-user-approved. The UI does not equate these states with independent verification. Supporting excerpts accompany inferred entries.

Limitations: section boundaries are heuristic; no OCR, general linguistic reconstruction, or universal complex-layout solver exists. Geometric two-column ordering assumes a central gutter and can fail on asymmetric or mixed layouts. The unmodified raw extraction remains available for correction. Unknown skills can be added manually. The 177,929-row geographic index is loaded only on search but currently searched on the UI thread; optimize if measured latency warrants it. Existing one-editor-at-a-time storage limitation still applies.

## Resume-first flow

A single `editor` instance owns the draft. Its preferences controls move into a separate preferences step while retaining the same draft closure; importing never mounts a second profile form. Upload → processing → profile review/save → optional preferences → optional knowledge. Raw and normalized text are collapsed. Step navigation preserves unsaved values in memory; reload discards unsaved drafts. Importing another resume merges into that draft, preserving populated basic values and preferences. A pending import must be saved before another import begins.

`files.ts` stores original File objects in an extension-origin IndexedDB object store keyed by source ID. File persistence precedes the candidate JSON write; a failed JSON write rolls back the new file. These stores are not atomically committed across browser crashes. Original files are downloadable individually; JSON export does not embed binaries. Deleting all data clears both stores. Duplicate imports can restore originals for legacy sources. No host permissions or automatic application uploads were added.

## Compact onboarding revision

Quick mode and dashboard mode share one editor and draft, so there is no parallel personal profile form. Quick mode exposes contacts, optional missing location and a count summary. Finishing confirms contact fields only; other extracted evidence retains `resume-extracted`. Dashboard sections show counts and unreviewed status and can be opened independently. Saving a section marks that section's extracted provenance user-reviewed. Existing state, originals, report imports, geographic suggestions and custom skills remain available.

PDF annotations now enrich copied text fragments by rectangle overlap on a single baseline, not by string replacement. Original fragments remain unchanged. The parser handles explicit skill lists beyond the catalog, education delimiters, achievement bullets and ambiguity-aware project links. See EXTRACTION_EVALUATION.md for limits and future AI evaluation criteria.

## Phase 2 — read-only field detection

- `src/fields.ts`: pure deterministic classifier (zero DOM/Chrome dependencies). Ignores passwords, OTPs, hidden inputs, buttons and CAPTCHA/anti-bot fields; marks custom ARIA widgets `unsupported`; matches standard `autocomplete` tokens first, then label aliases; leaves vague/unlabeled controls `ambiguous` for future AI/manual workflows. Includes `summarizeScan()` and `evaluateFieldAccuracy()`.
- `src/detect.ts`: DOM scanner resolving accessible labels (`aria-labelledby`, `aria-label`, `<label for>`, wrapping `<label>`, `<legend>`, `placeholder`, attributes), grouping radios, capturing `<select>` options, and checking `existingValue` safely (never reading password values).
- `src/content.ts` (built as standalone IIFE `dist/content.js` via `vite.content.config.ts`): handles `applypilot:scan` messages, starts a debounced (250 ms) `MutationObserver` only when an application form is detected, updates the toolbar badge, and displays a dismissible Shadow DOM popup card with an **Open ApplyPilot** button (calling `chrome.sidePanel.open({ tabId })` when Chrome permits the gesture, or guiding the user to the toolbar icon otherwise). Injected on `http://*/*` & `https://*/*` per user approval so real job boards work immediately with upfront install-time permission (still strictly local/read-only, zero network calls).
- `src/scanner-ui.ts`: clean consumer **This page** autofill panel with checkboxes, **Autofill X fields**, one-click `Copy`, manual `Download` fallback for resume uploads, and subtle `Already filled` disclosure (no internal classifier jargon). No AI (Phase 5) or auto-submission exists.

## Phase 3 — consent-gated autofill

- `src/match.ts`: pure deterministic mapper turning scanned fields + saved `Knowledge` + latest stored resume metadata into `FillPlanItem[]` (`ready`, `existing`, `missing`, `manual`, `filled`, `failed`). Skips ignored/password fields and existing values; matches `<select>`/radio options flexibly and refuses to map certificate URLs to Portfolio.
- `src/detect.ts` (`applyFill`): fills only scanned elements in the current DOM registry via native property setters + `input`/`change`/`blur` events, supports checkboxes, radios, selects, text/textarea, and `<input type="file">` via `DataTransfer`, verifies acceptance after filling, and refuses password/hidden inputs or existing values.
- `src/main.ts` + `src/background.ts`: when opened from a detected form's popup (`openToScannerTabId`) or toolbar icon on a tab with a detected form (`applypilot:has-form`), the Side Panel jumps directly to the clean Autofill panel.

## 2026-12-22 reliability corrections

The scanner reads normalized persisted state instead of an editor snapshot and subscribes to candidate changes. Each scan chooses an accessible frame; its frame ID accompanies fills and filters updates. Element identities are stable across DOM insertions and unique per document. Matching differentiates missing values, ambiguity, review-required claims and saved-but-unmatched options. Exact option matching replaces substring guessing. Fill performs live preservation/sensitivity checks, native interactions and a 150 ms acceptance recheck; see AUDIT.md for its limits. The historical immediate-verification and broadcast descriptions above are superseded.

## Two-way workspace — 2026-12-22

Delegated input/change listeners debounce transient application scans by 180 ms. Only nonignored native fields on detected application forms expose current values; password-bearing forms, ambiguous controls and unsupported widgets do not expose values. Captured values stay in message/UI memory, never automatically in storage. Per-element draft maps preserve panel edits across updates. The existing fill endpoint remains consent-gated and preserves website values.

`answers.ts` saves explicitly approved scalar/contact/location/preferences into the existing knowledge object with user-provided provenance. Other answers are stored separately by exact normalized question and origin/path/query, with timestamps. Conflicts require confirmation. Custom answers are not applied to unrelated questions or paths. Export now includes approved answers; Delete all data clears them. Save & Autofill persists before attempting fill, retaining answers if insertion fails. Original documents and existing profiles are preserved.

Limitations: one active frame; custom widgets/manual ambiguity; no React-specific certification; form discovery still uses heuristics. Snapshot rescans are debounced rather than incremental. Existing-value protection does not allow replacement from the panel; edit the website value directly. Custom-answer scope is deliberately narrow but sites that reuse an identical path for different jobs need stronger job identification before cross-session reuse can be considered fully reliable. Multiple extension windows can still race whole-state saves.

## Application-scoped continuous consent

The panel stores transient drafts, verified fill outcomes and attempted field/value pairs separately. Continuous filling is an explicit unchecked-by-default checkbox, bounded to the current tab/frame/document URL. Dynamic DOM steps within that document continue; reloads and URL changes revoke consent conservatively, since application identity cannot reliably be inferred across arbitrary ATS routes. No automatic action submits or overwrites existing values. Removed/recreated DOM fields have new identities; saved approved answers can be reused but unsaved drafts are not semantically guessed onto replacement controls.

## Phase 4 — local retrieval and approved answer memory

The Phase 4 handover is explicitly authorized by the user. The earlier partial milestone is
superseded. src/retrieval.ts builds independent searchable entries from structured knowledge,
project report sections, notes and raw documents. Keyword matches score 3, curated aliases 1;
results preserve source identifiers, report file references and approval state. Raw documents
remain unreviewed. Repository functionality is not converted into personal authorship.

src/answer-memory.ts supplies persistent version-2 metadata through src/answers.ts. The existing
approvedAnswers storage key, exports and deletion behavior remain intact; legacy answers are
preserved but require review before scoped reuse. Approval time, optional expiry, source snapshots
and the candidate snapshot are saved with the answer. Changes to supporting entries block reuse;
any other candidate knowledge/report/notes change conservatively also requests review. This may
flag more answers than necessary. It avoids pretending keyword retrieval identifies every dependency.

Scopes: application (default), global factual, preference, technical, project, role and company.
Company/role contexts are candidate-confirmed in the panel and reset on application changes.
Project scope requires the named project in the question. Preferences and availability answers
require a future review date. Company/role questions cannot be saved under broader scopes.
Question matching is normalized exact text plus a small factual-equivalence allowlist; shared
keywords alone never authorize answer reuse. No embeddings, database service or AI requests.

The existing answer editor adds scope, project context and review date controls. Eligible answers
join the normal fill plan; unsupported controls retain copy assistance. Stale answers are shown
as Needs review and are excluded from autofill until explicitly saved again. Manual question
search also returns eligible approved answers. prepareAssistance packages questions, optional
job requirements/limits, approved evidence and current answers, with stale/unreviewed material
separate and externalRequestsAllowed=false. Phase 5 can consume this local contract only after
implementing its separate consent, backend and verification requirements.

Application identity includes URL, title, h1/job/application identifiers and form action/id.
A document session additionally tracks form node identities. Scan changes, fill responses and
queued scans all revoke continuous consent and context when identity changes. The content script
rechecks session identity before filling. No submit action is invoked. This is observable-DOM
identity, not an ATS-certified job identifier: a site changing jobs without changing any observed
signal cannot be distinguished. Real ATS adapters and broader fixtures remain future qualification.

## v0.2.0 — Universal User-Initiated Form Extraction Engine (2026-12-22)

ApplyPilot now operates **inactive by default** with zero automatic job-portal detection, zero background scanning, and zero auto-injected page popups. The user explicitly activates scanning on any webpage regardless of domain, framework, ATS identity, or autofill compatibility.

### Minimal MV3 Permissions & Session Lifecycle
- `public/manifest.json` (`v0.2.0`): `permissions: ["storage", "sidePanel", "activeTab", "scripting"]` and `optional_host_permissions: ["http://*/*", "https://*/*"]`. Declarative `content_scripts` and mandatory `host_permissions` are removed.
- `src/background.ts`: sets `openPanelOnActionClick: true`, clears badges on load/removal, and updates the toolbar badge only in response to `applypilot:session-badge` from an explicit active scan.
- `src/content.ts`: strictly dormant until `applypilot:start-scan` is received after explicit `chrome.scripting.executeScript({ allFrames: true })`. Handles `applypilot:ping`, `applypilot:start-scan`, `applypilot:rescan`, `applypilot:stop-scan`, `applypilot:fill`, and `applypilot:focus-submit`. Attaches a debounced `MutationObserver` (plus `input`/`change`/`click` and `popstate`/`hashchange` listeners) only during an active session; `Stop Scan` disconnects all observers/listeners and calls `clearUniversalLocators()`. Cross-document navigation requires fresh activation.

### Universal Extraction Pipeline (`src/universal-schema.ts`, `src/universal-extract.ts`)
1. **Standardized Serializable Schema**: `UniversalQuestion` (`id`, `order`, `originalText`, `normalizedText`, `questionType`, `options`, `required`, `instructions`, `sectionContext`, `validation`, `limits`, `hasControl`, `frameId`, `frameUrl`, `documentId`, `strategies`, `evidence`, `certainty: 'clear' | 'uncertain' | 'unresolved'`, `answerState`, `autofillStatus`, optional `subFields`, optional `canonical` bridge). Live DOM elements and widget adapters stay in separate in-memory maps (`getUniversalLocators()`), never serialized.
2. **Multi-Strategy Extraction (fault-isolated per strategy)**:
   - **Strategy A — Explicit**: `aria-labelledby`, `aria-label`, `aria-describedby`, `label[for]`, wrapping `<label>` (stripping hidden/status/nested interactive descendants), `<fieldset><legend>`.
   - **Strategy B — Structural**: wrapper cards/headings, inline leading text nodes inside `<td>`/`<p>`/`<div>`, preceding table label cells, depth-5 ancestor sibling walk (stopping when `ownControlCount > 1`).
   - **Strategy C — Spatial**: `getBoundingClientRect()` above/left alignment within container bounds, blocked by intervening controls (including `contenteditable`) and skipping labels explicitly bound to another control.
   - **Strategy D — Grouped**: matrix/grid tables, WAI-ARIA widgets (`src/widgets.ts` without portal gates), `[role="group"]` `<button aria-pressed>` toggle groups, native radio groups, rating scales, native checkbox groups (fieldset/shared `name`/wrapper row), composite date fields (part labels or Month/Day/Year `<select>` options), and repeated education/experience blocks.
   - **Strategy E — Text-first fallback**: visible interrogative/cue prompts without matched controls, stored separately in `textCandidates`.
   - **Strategy F — Consolidation**: label deduplication without merging genuinely distinct repeated questions, DOM order sorting, categorical certainty (no fake calibrated probabilities), and per-frame diagnostics.
3. **Decoupled Privacy & Optional Autofill**:
   - Excludes `password`, `hidden`, OTP, CSRF/tokens, CAPTCHA/Turnstile, React-Select `aria-hidden="true"` `tabindex="-1"` validation dummy inputs, and payment/SSN/driver-license labels (re-checked on resolved label text after consolidation). Only counts are reported in `sensitiveControlsExcluded`.
   - Open `shadowRoot`s are traversed (depth ≤ 6); cross-origin/inaccessible iframes are logged by sanitized hostname in `diagnostics.inaccessibleComponents`.
   - Optional autofill (`src/detect.ts` `applyFill` accepting external locators/adapters from `getUniversalLocators()`) never filters extracted questions; when multiple frames are scanned, bulk autofill checkboxes default-select only the primary frame. Unsupported controls retain extracted text and `Copy`/`Download` fallbacks.
   - `src/portals.ts` (`extractJobContext`) is now purely optional read-only metadata (`optionalContext`), never a scanning prerequisite.
- `src/scanner-ui.ts`: exposes `Start Scan`, `Stop Scan`, `Rescan`, per-origin `Grant access to this site` fallback when `activeTab` is not yet granted, full ordered question cards (with options, subfields, instructions, limits, required/optional/uncertain/unresolved badges, inline editors that collapse once filled/existing), separate `Possible text prompts without controls` disclosure, `Review & locate Submit ↗`, and `#diagnostics-panel`. See `BENCHMARK.md` for live Brave & Chromium accuracy measurements.
