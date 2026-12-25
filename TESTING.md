# Testing ApplyZen

Install dependencies and Chromium as described in [README](README.md). Run from the repository root with local loopback ports available. Never use real credentials, candidate documents or live application submission.

```sh
npm test
npm run build
npm run build:diagnostics
npx playwright test
GENERATED_FORMS=1 npx playwright test
npm run test:generated
npm run benchmark
npm run benchmark:curated
```

Vitest runs grouped domain suites. Provider tests use mocked responses. Vault tests isolate the provider-registry mock. Playwright loads the built MV3 extension in temporary profiles with a single worker. Most tests use `dist/`. Tests that inspect developer diagnostics opt into `dist-diagnostics/`. The harness grants localhost or mock provider origins only to temporary manifest copies. Brave fixtures use the installed macOS executable when available and otherwise use Chromium. The generated matrix is opt-in and adds 100 browser cases. Use `npx playwright test -g "part of a title"` for a focused run.

The unit entry point is `tests/unit.test.ts`. Resolution, AI, isolated credential mocks and benchmarks have dedicated suites. Browser tests start in `tests/browser/browser.spec.ts`. The other suites cover application transitions and uploads, controls, questions, providers, and the generated and curated matrix. Use the existing group for new regressions.

## StackCart answer regression

Run `npm test -- tests/ai.test.ts tests/resolution.test.ts` and, after building, `npx playwright test tests/browser/providers.spec.ts -g StackCart`. The local form uses synthetic facts. The extension runs in Chromium with a simulated provider response. This verifies the adapter, worker, panel and website interactions. It does not measure live model behavior.

The earlier AI fixtures at `57b9fb6` and the implementation at `140f518` already required literal option substrings and exact evidence IDs. The later working-tree changes hoisted even single-use evidence, assigned excerpt IDs by retrieval rank, and reranked evidence after first-use extraction. Those changes made question scope harder to follow and could hide a validated result when the new ranking changed the original evidence set. Generic prior experience also lost its retrieval signal because “experience” was a stop word and the intent boost required a positive score. Validation exceptions were displayed as missing candidate information.

The seven-field fixture originally batched all seven questions. The expected trace after repair is as follows.

| Stage | Expected observation |
| --- | --- |
| Local planning | The role matches the heading, a reviewed internship supports prior experience, and saved work mode and notice period map to four verified website values in total. |
| Request | One generation for three remaining questions. The fit question includes `projects.0` alongside other relevant references. |
| Response and parsing | The simulated Responses API returns JSON in reverse question order. The adapter parses the output text and question IDs restore the association. |
| Validation and UI | ` Projects[0] ` resolves to `projects.0`. The mock appends an invented hackathon win. The fit editor retains the backend experience summary and prospective benefit and omits the win. The source excerpt is initially collapsed. Expanding it leaves the draft unchanged. Only the approved answer reaches the form. `projects.99` produces a validation error. An ended job leaves current employment open for clarification. Both fields stay blank. |

The answer-quality cases cover serialized records, extra response fields, evidence IDs in prose, unrelated education or jobs, unsolicited links and unsupported employment, qualifications, availability, technologies and metrics. A percentage tied to latency cannot establish revenue growth. An internship cannot establish five years of work experience. The same tests accept a first-person paraphrase of approved contributions, an explanation of prospective value, and an explicitly requested URL with exact evidence. The StackCart provider fixture supplies the example prose, so it checks separation and validation rather than live writing quality.

## Project-backed fit answers

Run `npm test -- tests/ai.test.ts -t "project-backed fit answers"`. The regression goes through `prepareAiRequest` and `validateAiResult` with the supplied synthetic Cloud Video Storage Platform fixture. It checks that the request retains the final HLS implementation detail, verifies paraphrases of several contributions and rejects invented employment, qualifications, metrics, technology, achievements and responsibilities. Three simulated zones cannot establish production deployment. An S3-inspired design cannot establish Amazon S3 usage.

A second fixture describes a PostgreSQL service with a React admin view. The former `validateNarrative` required a matching content word per factual sentence and at least one match overall. That rejected “I have hands-on experience building backend systems” even when the ID resolved correctly. The worker returned a per-question validation error and the panel displayed it. The regression accepts the summary with the cited service and rejects it with only a skill, a frontend project or an unrelated education record.

Tests check that one independent unsupported sentence or clause can be removed and that validating the repaired result again leaves it unchanged. They also check that ambiguous provider flags and invalid evidence IDs fail before review. The StackCart browser test covers the approval boundary with one simulated generation.

On 2026-12-24 the production build passed. All 165 Vitest tests and all 190 Playwright tests passed with `GENERATED_FORMS=1`, including the Brave smoke check. Provider responses were simulated. The benchmark limitations below still apply.

Use synthetic inputs for diagnostics. Do not log raw provider bodies, candidate text or credentials.

## Benchmarks

Reports under ignored `benchmark-results/` are regenerated locally. Tests check safety and enumeration invariants. Inspect reported misses separately.

| Runner | What it measures |
| --- | --- |
| `npm run benchmark` | 10,000 seeded variations of 38 labels across ten synthetic profiles. Override BENCHMARK_SEED or BENCHMARK_CASES. `npm run test:stress` selects one million cases |
| `npm run benchmark:curated` | All 500 distinct IDs in `tests/curated/specifications.json`. Only 73 have executable question setups. The remaining 427 need dedicated actions and oracles |
| `npm test` | Also evaluates 20,000 catalogue pairs, answer correctness, retrieval and separate browser-independent regressions |

Baseline at 57b9fb6 used seed 20261222. Classification was correct for 9,034 of 10,000 variants with zero unsafe proposals by this oracle. Catalogue results were 19,820 correct and 180 incorrect populated values. The curated runner recorded 29 correct proposals, 39 correct abstentions, one incorrect answer (AP-017 name decomposition) and four missing capabilities. Browser fixtures separately exercise labels, hidden fields, permissions, uploads, manual fallbacks, navigation and confirmation. The historical 13-public-form smoke check found 184 rendered controls and 172 clean labels among 185 detections. Those observations are not current live qualification.

## Debugging and limits

- Inspect the panel or full tab for UI and storage. Inspect the service worker through the extensions page. Inspect the isolated content script on the fixture tab. In the diagnostics edition, enable Developer mode in Settings for extraction and request diagnostics. Redact screenshots and traces before sharing.
- Check the actual website value after events and delayed resets. Verify file name, bytes, size restrictions, existing selections and failure messages. Website upload completion requires a website receipt. Check Next, Back, submission cancellation and missing receipts on fixtures only.
- For layout checks compare narrow and wide screenshots, keyboard focus, wrapping, collapsed sections and review state after returning from Settings. A viewport fixture cannot certify browser chrome.
- Synthetic PDF, DOCX and TXT cases include corrupt and image-only inputs. Evaluate real accuracy only with consented, labelled single- and multi-column examples, hyperlink associations and conflicting sources. Measure omissions and false claims separately.
- Live paid models, login-gated sites, cross-origin steps without access and invisible navigation are outside these tests. Active page processing needs an open extension view.

## December 2026 regression suite

See the [execution report](REGRESSION.md) and [case ledger](docs/regression/cases.md). Use temporary profiles and synthetic fixture data. The browser suite includes real React, Vue and Angular runtimes bundled for the fixture only. The native side panel target and tab zoom checks require Playwright Chromium.

```sh
npm run build
npm run build:diagnostics
AP_MEASURE=1 npm test
GENERATED_FORMS=1 npx playwright test --reporter=list
npx tsc --noEmit --strict --types chrome,node --skipLibCheck --moduleResolution bundler --module esnext --target es2022 tests/golden.test.ts tests/integrity.test.ts tests/reliability.test.ts tests/browser/regression.spec.ts tests/browser/panel.spec.ts
git diff --check
```

For a focused golden rerun, use `AP_MEASURE=1 npx vitest run tests/golden.test.ts`. This writes `benchmark-results/golden.json` with question outcomes, the prompt, local timings and o200k_base estimates. The provider response is scripted. No key or network access is needed. The estimates exclude provider framing and should never be used as billing telemetry. The two checked-in snapshots include only synthetic prompts, counts and evaluation results. For a comparison with another revision, use a separate checkout with the same dependency versions and copy the same two files, `tests/candidate-a.ts` and `tests/golden.test.ts`, into that checkout. A failed assertion still writes the comparison artifact if the pipeline completes.
