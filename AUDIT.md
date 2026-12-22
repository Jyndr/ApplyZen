# Autofill reliability audit — 2026-12-22

Scope: the current repository now contains Phases 2/3, authorized for repair by the latest user request. Earlier Phase-1-only instructions and historical test notes do not describe the current code. No rewrite, data deletion, AI backend, RAG, or application submission was introduced.

## Data flow and concrete faults

PDF.js/Mammoth extraction → structured knowledge + provenance → editor corrections → chrome.storage.local candidate snapshot → scanner plan → frame-addressed content message → native setter/click → delayed DOM verification. Originals remain in IndexedDB and can be attached on explicit Autofill or downloaded.

1. `match.ts` only attached matchedOption for some canonical fields. City/state native selects had saved values but failed the generic ready check. All ordinary saved values now get exact normalized option matching. Unsupported options retain their saved value for copy and say select manually instead of claiming no saved answer. Substring matching was removed because it could choose a wrong country or answer.
2. `scanner-ui.ts` used a closure over the main UI's initial knowledge. External profile saves were invisible. The scanner now loads persisted knowledge for scans, subscribes to storage changes, and rechecks before Autofill. Unsaved editor drafts are not submitted to websites.
3. All-frame scan/fill broadcasts could get a reply from the wrong iframe. Scans now enumerate accessible frames, choose the strongest application frame, and address fills to that frame. Updates from unrelated frames no longer replace its plan. One frame is handled per scan; this is not combined cross-frame autofill.
4. `detect.ts` keys used DOM order. Per-element weak identities and a per-document epoch now survive insertions while preventing stale navigation targets. Detached, hidden, read-only and disabled elements are rejected before filling.
5. Existing select detection excluded index zero; checkbox fill lacked a live preservation guard. Meaningful first options and checked boxes are now preserved at execution time, even if the preview is stale.
6. Immediate assignment was incorrectly treated as website acceptance. Fill now waits 150 ms and checks connectivity, value/selection/file presence and native text validity. This catches observed delayed rejection, not arbitrary later server validation. Native setters remain in place; true trusted events cannot be synthesized.
7. Custom controls were discarded before classification, eliminating even copy fallback. They retain semantic classification and saved values but remain manual. Editable ARIA comboboxes are no longer mistaken for ordinary text inputs.
8. Added camelCase name/id normalization, 'Where are you based?', field-of-study and work-history mapping. Ambiguity is separated from missing data. Multiple education/employment records require manual selection; unreviewed extracted/AI claims require profile review rather than silent reuse. Legacy manually saved data without provenance remains usable.
9. Work-authorization and sponsorship are not equivalent. Sponsorship questions no longer receive an inverted authorization answer; flexible relocation no longer silently means yes. Malformed professional URLs cannot crash an entire fill plan.

## Preserved behavior and limits

No stored candidate values are rewritten. Legacy free-text notes remain preserved but are not guessed into structured autofill fields. Custom application answers in the unstructured additional-notes box do not have safe question/context mappings: they remain manual; AI/RAG and an answer-reuse database are outside this repair.

Manual fallback remains for ARIA custom widgets, shadow-root forms, ambiguous questions, multiple competing records, unavailable option values, unreviewed claims, inaccessible frames and unavailable resume binaries. Native file assignment is not evidence a remote upload completed. Several existing native defaults are intentionally preserved instead of overwritten.

No public ATS has been verified in this audit. Greenhouse, Lever, Ashby, Workday and real React-controlled forms remain unverified. Local deferred-reset tests exercise rejection timing but are not a React certification. Do not advertise universal or 90% success. No paid dependencies were added.

## Remaining architectural issues

- Main profile editor still writes whole snapshots; concurrent editors can conflict. Scanner freshness is fixed, not general multi-editor transactions.
- Original-file and metadata storage are not crash-atomic.
- Development watch command builds only the app bundle; use full production build after content-script edits.
- Global host permissions and automatic scans remain unchanged; a future permissions review should consider per-site activation.
- A comprehensive cross-ATS fixture corpus, target-specific custom control adapters, and real-world permissioned validation remain necessary before a broad beta claim.

## Modified files

Implementation: `src/fields.ts`, `src/match.ts`, `src/detect.ts`, `src/content.ts`, `src/scanner-ui.ts`, `src/knowledge.ts`.
Tests: `tests/match.test.ts`, `tests/browser/extension.spec.ts`.
Documentation: `AUDIT.md`, `AGENTS.md`, `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `TESTING.md`.

Final validation: production build passed; 35 unit tests passed; 11 Chromium integration tests passed in 12.0 seconds. Public-site validation and actual React/custom-widget qualification remain outstanding.

## Multi-step repair — 2026-12-22

Before edits, the Northstar regression failed because the requested continuous setting did not exist. Source inspection found: all `links.*` review states gated every professional link; successful bulk fills did not clear panel drafts; save-on-existing created drafts despite already applied values; scan updates could replace outcome values and overwrite in-flight results; validation used one generic message; a refreshed profile aborted the bulk operation instead of rebuilding it. These paths were corrected in `scanner-ui.ts` and `match.ts` without changing stored data.

A map of verified outcomes now survives transient scans separately from drafts. Successful fills clear drafts; saved values are not drafts. Fill execution is locked against concurrent bulk runs. Repeated automatic attempts are limited by field identity/value. The optional setting is off by default and only continues on the same document/application URL; disabling or navigation stops it. No submit is triggered. Northstar's intentionally prefilled phone and meaningful Remote default remain untouched.

Portfolio review is scoped to the matched link, not unrelated certificates. The inline answer editor allows explicit approval/correction without opening Profile. Boolean presentation uses Yes/No. Validation identifies the field and permitted choices or native validation reason. Internal statuses retain backwards-compatible names; UI differentiates Ready, Filled, Already completed, Needs input, Invalid/rejected answers, Unsupported and Ambiguous.

Files changed for this repair: `src/scanner-ui.ts`, `src/match.ts`, `tests/match.test.ts`, `tests/browser/extension.spec.ts`, and the audit/testing/architecture/roadmap documentation. No AI integration.

## Phase 4 completion audit — 2026-12-22

The partial milestone is superseded by persistent scoped answer memory and existing-panel
integration. No originals or candidate records were deleted or migrated destructively. Legacy
answers remain available for review; their unknown context is never silently promoted to global.
The snapshot check is deliberately conservative and can require review after unrelated edits.

Same-URL browser testing exposed a race: a fill response could adopt a new scan identity before
the observer update revoked consent. Both fill responses and observer scans now check identity;
busy scans are queued and applied when filling settles. The content script independently rejects
requests bearing the old application session. Company and role context fields reset on transition.

Validation: production build passed; 49/49 unit tests; 14/14 Chromium integration tests. The
labelled synthetic retrieval fixture achieved 10/10 top-1 and 10/10 top-3 project hits. Public ATS,
large-scale retrieval relevance and invisible job changes remain unqualified. No external AI,
embeddings, vector database, application submission or website protection bypass was introduced.
Phase 4's local handoff is ready for a separately implemented Phase 5.

## v0.2.0 Privacy, Permissions & Extraction-Decoupling Audit — 2026-12-22

The earlier broad `host_permissions` and declarative `content_scripts` architecture noted above is superseded.

- **Least-privilege MV3**: `public/manifest.json` now declares only `storage`, `sidePanel`, `activeTab`, `scripting`, and `optional_host_permissions: ["http://*/*", "https://*/*"]`. No content scripts run during normal browsing, no floating popups auto-inject, and no badges appear until the user clicks **Start Scan**.
- **MV3 `activeTab` caveat**: clicking a button inside an already-open Side Panel does not itself grant `activeTab` on a tab where the toolbar icon was not clicked. `src/scanner-ui.ts` surfaces a single-origin **Grant access to this site** fallback via `chrome.permissions.request({ origins: [pattern] })` and handles redacted `tab.url` values in `resolveTargetTab()`.
- **Decoupled extraction**: `src/universal-extract.ts` preserves questions independently of portal recognition, `classifyField()`, or autofill compatibility. Live DOM nodes remain in an in-memory map (`getUniversalLocators()`), cleared on **Stop Scan**.
- **Post-label privacy guard**: live benchmarking against `roboform.com/filling-test-all-fields` revealed that checking only `name`/`id`/`placeholder`/`aria-label` missed obfuscated credit card, CVV, expiration, bank, SSN, and driver-license inputs. `SENSITIVE_NAME_RE` is now re-checked against the consolidated label text before storing or emitting any question; all 12 sensitive controls on RoboForm were excluded with zero value/label leakage.
- **Multi-frame safety & session revocation**: universal extraction reads all accessible frames, while bulk autofill defaults checkbox selection to the primary frame only so embedded ATS iframes do not fill unrelated parent-page fields. `adoptFrameResult()` consistently revokes `continuous` consent and clears drafts/outcomes/company/role context whenever primary-frame session identity changes.
- **Remaining limits**: `chrome.storage.local` whole-snapshot writes can still race across concurrent editor tabs; IndexedDB + `chrome.storage` remain non-atomic across crashes; lazy-loaded dropdown options (React-Select) cannot be enumerated without opening menus during read-only extraction; inactive `aria-hidden` slides remain excluded until revealed; `50–100` form benchmarking and login-gated portals remain unverified. No AI backend, external requests, or auto-submission exist.
