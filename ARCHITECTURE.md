# Architecture

The authoritative complete product architecture is preserved in PRODUCT_SPEC.md. The current authorized work extends the existing deterministic Phase 1–4 extension with an optional Phase 5 AI bridge.

## Current responsibilities

- `src/background.ts`: toolbar entry point and trusted-context storage restriction.
- `src/main.ts`: onboarding, explicit import approval, correction, project editing, export and deletion.
- `src/model.ts`: profile types, source provenance, project schema, conservative suggestions and external prompt.
- `src/extract.ts`: local PDF.js/Mammoth/text extraction, links, size/page limits and quality warnings. SHA-256 identifies duplicate bytes; this is deduplication, not protection of stored data.
- `src/storage.ts`: versioned single local-storage snapshot. Writes complete before success is displayed.
- `public/manifest.json`: MV3 with storage, sidePanel, activeTab, scripting and optional site access. No declarative content scripts.
- `mock/`: isolated application fixture for later field-recognition work.

Document bytes → extraction and warnings → user correction → source and candidate profile in chrome.storage.local. Generic Save preserves unreviewed extraction provenance; editing a specific fact changes its provenance to user-reviewed. Project JSON → schema validation → user approval → reusable report with file citations. Source IDs connect suggested facts to document evidence. Local deterministic use makes no AI calls. The optional Phase 5 path sends only a bounded, approved evidence subset after explicit automatic page-sharing consent.

## Subsequent agreed flow

Onboarding sources feed searchable candidate knowledge. Application detection uses deterministic recognition first; approved facts and answers precede optional focused retrieval and the selected AI provider. Answers require evidence and review. Automatic, assisted and manual copy workflows coexist. Resume recommendation and approved tailoring preserve originals. A final review precedes manual submission; tracking begins only after user confirmation. Changed sources must eventually mark dependent answers stale.

The extension worker manages the active provider with consent, validated structured outputs, request limits and usage metrics. Neither provider routing nor billing is in scope. External content is always data, never agent instructions.

## Phase 5 — optional AI bridge

`src/ai-assistance.ts` gates suggestions behind the existing deterministic plan and approved answer memory, retrieves a bounded approved evidence set, ranks eligible skills/projects and validates model responses. `src/ai-resume.ts` offers optional interpretation only when local PDF/DOCX/TXT recognition is incomplete or ambiguous; exact source excerpts remain attached to unreviewed draft facts. `src/scanner-ui.ts` presents single-question and two-question batch actions, keeps generated suggestions separate from the fill plan until a review click, and records usage metrics. The existing post-submission learning flow observes filled website answers and still requires explicit approval before future reuse.

The active BYOK path uses `src/ai/provider-manager.ts` in the MV3 background worker. It selects one of three isolated provider adapters, validates the chosen model, applies per-minute/hour/application quotas, and sends requests only to fixed provider endpoints. `src/ai/credential-manager.ts` optionally encrypts a persistent copy under an unlock secret. The active credential stays in trusted extension session storage, matched to the stored configuration revision for encrypted mode. Session-only mode leaves an existing vault untouched. `src/ai/orchestrator.ts` shares answer/resume prompts and output validation across providers. The panel talks to the worker through `src/ai/client.ts`; content-script senders are rejected. Cache keys include a provider configuration revision, and results are discarded if configuration changes during a request. The prior `server/ai.mjs` localhost bridge remains a legacy developer prototype and is not called by the extension. Citation and text checks cannot prove the truth of a natural-language answer; the candidate must review it.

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
- `src/scanner-ui.ts`: existing consumer application panel. Separate AI enablement and automatic page-sharing consent gate the batch. Validated suggestions require individual or selected approval. No auto-submission exists.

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
- `src/background.ts`: uses `chrome.action.onClicked` (`openPanelOnActionClick: false`) so clicking the toolbar icon synchronously opens the Side Panel (`chrome.sidePanel.open`) inside the user gesture and reliably grants MV3 `activeTab` access on the clicked tab (also preloading dormant `content.js` without scanning, observers, or popups until **Start Scan** is clicked). Clears badges on load/removal and updates the badge only on `applypilot:session-badge`.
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
## v0.3.0 — HARMAN Extraction Fixes, Automatic Safe Autofill & Consumer Side Panel (2026-12-22)

- **Name & phone mapping** (`src/layout.ts`, `src/knowledge.ts`, `src/fields.ts`, `src/match.ts`):
  - `layoutText()` avoids inserting spurious spaces after PDF drop-cap/small-caps initial letters (`J` + `AYENDRA` → `JAYENDRA`), preserving punctuated initials (`J. Patel`).
  - `Knowledge` supports optional explicit `firstName` / `lastName` overrides (editable inside **Profile → Details** without changing quick onboarding). `resolveNameParts()` refuses to auto-fill a likely broken 1-letter initial split (`"J Ayendra Patel"` → `manual` review).
  - Distinct `phoneCountryCode`, `phoneExtension`, and `consent` canonicals prevent dumping full phone numbers into calling-code fields or auto-checking legal/privacy declarations. `splitInternationalPhone()` extracts calling codes (`+91`) and national numbers (`9876543210`) when a separate calling-code field exists.
  - `skills` never dumps comma-separated text into single-choice selects; multi-select `skills` (`select2` / `<select multiple>`) preserves existing selections and appends only missing verified skills.
- **Logical control consolidation & required accuracy** (`src/widgets.ts`, `src/detect.ts`, `src/universal-extract.ts`):
  - Reusable **`select2`** adapter consolidates hidden backing `<select.select2-hidden-accessible>`, `.select2-container`, and rendered `[role="combobox"]` / `[id^="select2-"][id$="-container"]` into one logical question, driving either backing `<select>` or `.select2-selection`/`.select2-search__field` interactions with post-fill verification.
  - `isGeneratedIdLabel()` prevents generated identifiers (`select2 1250 container`, `select2 1262 7 0 container`, `file 2023`, etc.) from becoming user-facing questions; placeholder options (`Select an option`, etc.) are stripped from `options` and values.
  - `detectRequired()` restricts container-level required checks to single-field containers so optional siblings (`Preferred Name`, `LinkedIn Profile`) are never tainted by a general `"Required fields"` header or neighboring required field.
  - `sensitiveMeta` surfaces visible password/verification fields strictly as safe metadata inside **Complete on website** (values never read).
  - `src/content.ts` watches `h1`/`h2`/`label`/`legend`/`[role="heading"]`/`[data-job-id]`/`[data-application-id]` `childList` mutations and `characterData` mutations (within those elements, `[role="listitem"]`, `form`, `[role="dialog"]`, and `main`) so SPA heading/role changes revoke stale context immediately.
  - `src/portals.ts` (`extractJobContext`) ignores IP literals, `localhost`, `jobsearch`, and `job-boards` when inferring a fallback company name from hostnames, preventing cross-job leaks on local or shared-host test servers.
- **Automatic safe autofill & simplified consumer UI** (`src/scanner-ui.ts`, `src/main.ts`, `src/style.css`, `src/answer-memory.ts`):
  - Removed the `"Autofill new fields during this application"` checkbox from the main UI. Clicking **Start Scan** runs extraction and immediately auto-fills verified, unambiguous, non-consent, non-password, supported empty fields (monitoring dynamically revealed and dependent dropdown fields). Toggleable via **Profile → Settings & advanced → Auto-fill verified fields after Start Scan** (`autoFillEnabled`, default `true`).
  - Removed `Q1` numbering, control types, extraction strategies, frame IDs, candidate counts, and per-card scope/project/expiry controls from the consumer UI. Unanswered cards show label, required `*`, appropriate native input, and a single context-sensitive button (`Fill` / `Review & fill` / `Copy`), plus `Fill all entered` for 2+ drafts. Optional unanswered fields and **Completed fields** (`Label — Value — ✓`) collapse by default.
  - Preserved scoped answer memory internally: `src/scanner-ui.ts` conservatively saves inline `Fill` values under `'application'` scope so unverified hostnames never leak answers across jobs, while `inferDefaultScope()` lives in `src/answer-memory.ts` for future advanced memory controls. Management lives inside **Profile → Settings & advanced → Saved answer memory**, and **Developer diagnostics** is gated behind **Developer mode** (default `false`).

## Identity helper boundary (2026-12-22 cleanup batch)

`candidate-identity.ts` owns the pure name-component and international-phone parsing
helpers. `match.ts` imports them for fill planning and re-exports them to preserve
existing callers. The algorithms and calling-code table are unchanged; this module
boundary does not establish international naming or phone-number correctness.
Profile JSON export now uses the existing `files.download` blob-download lifecycle.
Storage keys, serialization and download filenames remain unchanged.
# Progressive learning addition — 2026-12-23

An explicitly activated content scan reports current field values to the existing side panel. `LearningSession` compares values with its initial page baseline and retains only final, non-sensitive observations in panel memory. Verified submission opens an item-by-item approval review. Approval calls the existing scoped `remember` path; `approvedAnswers` remains the only persistent answer memory. Learned entries carry approval origin and review dates where needed. The transient observer is cleared when the scan ends, except while its confirmed-submission review is displayed. Visible confirmation text after a website submit click can establish success in the same live document; cross-document submissions outside the extension need a manual confirmation path and remain a known limitation.

### Logical grouped-question completion

The universal extractor owns native matrix controls only after it has at least two qualifying choice rows, so a one-row table falls through to normal control extraction. A matrix records row values and reaches `has-value` only when every row is answered. Composite dates use the same all-components rule. The panel treats these fully answered manual controls as completed without adding an autofill adapter.
# Page assistance workflow (2026-12-23)

After activation, universal extraction and deterministic planning run before optional AI. Verified values are filled and checked on the page. The scanner then gathers eligible unresolved questions from the primary application frame and sends one structured batch to the selected BYOK provider. Sensitive factual questions and controls requiring direct website action stay manual. The provider receives opaque session and page labels in place of raw navigation URLs. A failed generation POST has no automatic transport retry. Invalid individual results become clarification requests. Malformed envelopes and mismatched IDs fail the batch. Empty approved evidence is sent as an explicit abstention case; it does not authorize a generated claim. Direct user clicks on generic Next, Continue, Previous and Back controls in forms can preserve the session across a same-origin document navigation; the new page is still verified by scanning, not inferred from the click alone.

The page key combines the active tab’s session ID, available job context and ordered logical question signature including options, instructions and limits. The panel uses an extension Web Lock to serialize generation and persists attempts before sending. Stable page-relative question IDs allow re-binding a reviewed draft after DOM replacement. The live content script checks ephemeral element and application identities before writing. A page attempt ledger and validated suggestions live in `chrome.storage.session`, so a rescan, panel reopen or backward step reuses the page result. A failed generation attempt exposes an explicit retry; it never retries silently. The application scan ID is retained across user initiated cross-document steps. AI answers remain separate from candidate facts and require approval in the consolidated review area before fill and website verification.

The browser-session ledger stores page request attempts, suggestions and panel drafts so panel or same-URL website reloads can restore edits without a new generation. A separate local application session record stores visited page order, questions, deterministic values, suggestions, edits, approval decisions, fill outcomes and submission state. The previous compact verified submission record is retained. Broad real ATS qualification remains open.
