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
