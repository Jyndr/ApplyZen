# Testing ApplyPilot

Install dependencies and Chromium as described in [README](README.md). Run from the repository root with local loopback ports available. Never use real credentials, candidate documents or live application submission.

```sh
npm test
npm run build
npx playwright test
GENERATED_FORMS=1 npx playwright test
npm run test:generated
npm run benchmark
npm run benchmark:curated
```

Vitest runs grouped domain suites. Provider tests use mocked responses. Vault tests isolate the provider-registry mock. Playwright loads the built MV3 extension in temporary profiles with a single worker. The harness grants localhost or mock provider origins only to temporary manifest copies. Brave fixtures use the installed macOS executable when available and otherwise use Chromium. The generated matrix is opt-in and adds 100 browser cases. Use `npx playwright test -g "part of a title"` for a focused run.

The unit entry point is `tests/unit.test.ts`. Resolution, AI, isolated credential mocks and benchmarks have dedicated suites. Browser tests start in `tests/browser/browser.spec.ts`. The other suites cover application transitions and uploads, controls, questions, providers, and the generated and curated matrix. Use the existing group for new regressions.

## Benchmarks

Reports under ignored `benchmark-results/` are regenerated locally. Tests check safety and enumeration invariants. Inspect reported misses separately.

| Runner | What it measures |
| --- | --- |
| `npm run benchmark` | 10,000 seeded variations of 38 labels across ten synthetic profiles. Override BENCHMARK_SEED or BENCHMARK_CASES. `npm run test:stress` selects one million cases |
| `npm run benchmark:curated` | All 500 distinct IDs in `tests/curated/specifications.json`. Only 73 have executable question setups. The remaining 427 need dedicated actions and oracles |
| `npm test` | Also evaluates 20,000 catalogue pairs, answer correctness, retrieval and separate browser-independent regressions |

Baseline at 57b9fb6 used seed 20261222. Classification was correct for 9,034 of 10,000 variants with zero unsafe proposals by this oracle. Catalogue results were 19,820 correct and 180 incorrect populated values. The curated runner recorded 29 correct proposals, 39 correct abstentions, one incorrect answer (AP-017 name decomposition) and four missing capabilities. Browser fixtures separately exercise labels, hidden fields, permissions, uploads, manual fallbacks, navigation and confirmation. The historical 13-public-form smoke check found 184 rendered controls and 172 clean labels among 185 detections. Those observations are not current live qualification.

## Debugging and limits

- Inspect the panel or full tab for UI and storage. Inspect the service worker through the extensions page. Inspect the isolated content script on the fixture tab. Enable Developer mode in Settings for extraction and request diagnostics. Redact screenshots and traces before sharing.
- Check the actual website value after events and delayed resets. Verify file name, bytes, size restrictions, existing selections and failure messages. Website upload completion requires a website receipt. Check Next, Back, submission cancellation and missing receipts on fixtures only.
- For layout checks compare narrow and wide screenshots, keyboard focus, wrapping, collapsed sections and review state after returning from Settings. A viewport fixture cannot certify browser chrome.
- Synthetic PDF, DOCX and TXT cases include corrupt and image-only inputs. Evaluate real accuracy only with consented, labelled single- and multi-column examples, hyperlink associations and conflicting sources. Measure omissions and false claims separately.
- Live paid models, login-gated sites, cross-origin steps without access and invisible navigation are outside these tests. Active page processing needs an open extension view.
