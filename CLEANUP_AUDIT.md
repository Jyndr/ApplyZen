# Cleanup audit — first batch, 2026-12-22

This is an incomplete audit, not certification that the entire repository has been
read or cleaned. No new scenario dataset or AI functionality was introduced.

## Rollback and baseline

The initial working tree was clean at commit
`e69bb89c82ac63853469b2073194e05ce8257961`.
A tracked-file snapshot is at `/tmp/applypilot-before-cleanup-20261222.tar`.
It excludes ignored files and local browser data. Restore only into a separate
empty directory; do not overwrite subsequent work.

Baseline build/type checking passed. Unit tests: 68/68 across 15 files, 346 ms.
Browser tests including generated matrix: 126/126, zero skipped/flaky/unexpected,
111.841 seconds. Raw browser baseline: `/tmp/applypilot-cleanup-before-browser.json`.
Baseline benchmark copies are `/tmp/applypilot-cleanup-before-catalogue.json`
and `/tmp/applypilot-cleanup-before-deterministic.json`.

## Findings and decisions

- `scanner-ui.ts` (1,939 lines) mixes session state, rendering, fill orchestration,
  storage changes and navigation. It needs a separate characterization-led review.
- `universal-extract.ts` (1,881 lines) combines traversal, label association and
  grouping. Splitting it safely requires documenting strategy ordering first.
- Many smaller modules use compressed one-line functions, making provenance and
  error paths harder to inspect.
- Targeted production searches did not find the searched synthetic candidate names,
  example.test addresses or Northstar/HARMAN fixture identifiers. This is not an
  exhaustive absence claim. The PDF layout comment contains an illustrative name;
  its joining rule uses geometry and character structure, not a name literal.
- Portal host recognition and Zoho/Google Forms/custom-widget selectors remain:
  these identify platforms and rendered controls, not candidate answers. No platform
  compatibility code was deleted or advertised as newly generalized.
- The phone calling-code table, skill catalogue and aliases represent deterministic
  domain rules; retaining them is intentional. Their completeness is not certified.
- Debounce and acceptance-window values need a documented rationale and measurement.
  They were not changed during cleanup.
- Candidate and answer writes remain whole-snapshot operations; original files and
  metadata are not crash-atomic across storage systems.
- Existing confirmation-gated submission pathways need a separate product/safety
  review against the written manual-submission requirement. No semantics were changed.

## Changes

1. Extracted pure name/phone helpers to `candidate-identity.ts` verbatim. Existing
   exports in `match.ts` remain compatible. No storage or answer policy changed.
2. Removed duplicate object-URL/anchor/timer handling from profile JSON export;
   it now calls the existing `files.download` helper with identical data and name.

No dependency, diagnostic, test, widget adapter or allegedly unused feature was
removed. No UI redesign, migration or candidate-data rewrite was performed.

## Remaining audit work

Full source/test/configuration review; runtime-aware dead-code analysis; adapter
boundary review; large-module characterization and extraction; comprehensive
hardcoding review; privacy/message-boundary review; error handling and typing;
consistent formatting; dependency usage review; broader performance attribution.
The requested comprehensive cleanup remains unfinished.

## First-batch verification

After: build/type checking passed; 68/68 unit tests, 353 ms. Browser suite
126/126 passed, zero skipped/flaky/unexpected, 112.030 seconds
(before 111.841 seconds). Full raw report:
`/tmp/applypilot-cleanup-after-browser.json`. Catalogue JSON is identical.
Seeded planner outcomes are identical excluding elapsed time: 89.09 ms before,
54.84 ms after. These single-run timings do not demonstrate a performance gain.
Browser lifecycle and generated-form resource checks remained enabled.
`git diff --check` passed. Existing bundle-size/dependency warnings remain.

## Continuation verification (2026-12-22)

- `git diff --check`: PASS (no whitespace issues).
- Targeted scan of `src/` for synthetic fixture literals (`Jayendra`, `Northstar`, `HARMAN`, `example.test`, `127.0.0.1`, `APP-2026`): 0 matches.
- `npm run build`: PASS (`tsc --noEmit`, `dist/app.js` `866.47 kB`, `dist/content.js` `112.57 kB`, `dist/background.js` `2.52 kB`, `dist/assets/app-CFJ6wXeS.css` `28.22 kB`; existing nonfatal Zod annotation & bundle-size warnings remain).
- `npm test`: PASS — **17/17 files, 70/70 tests** (`399 ms`).
- `npx playwright test tests/browser/curated.spec.ts --reporter=list`: PASS — **8/8 tests** (`5.1 s`, covering `AP-301/302/303/304/306/308/316/318`).
- Remaining items documented above and in `CURATED_TESTING.md` (splitting `scanner-ui.ts` / `universal-extract.ts`, implementing the remaining 453 curated specifications, and resolving `AP-017` name-part approval policy) are intentionally left for separate reviewed batches rather than speculative refactors.
