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

## Version 1.0.0 release checks

The [current report](release/PRODUCTION-BUILD-REPORT.md) supersedes historical counts below. Run `npm run test:stress` separately. Its million-case loop uses a 60-second runner timeout and overwrites `benchmark-results/deterministic.json`. Retain the result before running the 10,000-case benchmark again.

For a real prior-package upgrade, save a copy of the previous ZIP outside the checkout **before** packaging. Set `APPLYZEN_PREVIOUS_ZIP` to that absolute path. Use only trusted local builds. If omitted, the upgrade case constructs inconsistent metadata in a same-version installation.

```sh
npm run package:release
export APPLYZEN_PREVIOUS_ZIP="/absolute/path/to/previous.zip"
export APPLYZEN_ZIP="$PWD/release/ApplyZen-1.0.0-chrome-web-store.zip"
for target in chromium chrome brave
do
  APPLYZEN_BROWSER="$target" ./node_modules/.bin/playwright test tests/browser/release.spec.ts --reporter=line
done
```

The release harness extracts the ZIP in a temporary directory, loads the unmodified manifest via CDP, triggers the toolbar action for a routed loopback page and exercises the packaged panel document in an extension tab. A separate native case uses the browser-owned side panel with no other extension view. It checks the button hit target, dispatches one pointer press and release and verifies the dashboard and stored answer after 1.2 seconds. It runs headless, closes and restarts browser processes with the same isolated user data, and deletes that temporary directory after each case. It never opens the developer's login profile. Brave uses the macOS application executable. The release harness fails if the requested browser is unavailable. Provider I/O uses synthetic worker responses. The separate provider tests exercise the configuration UI. The quota test actually fills extension storage, then removes its own padding to test retry.

The additional compatibility run exercises first-run setup, model choice, credential isolation, migration, confirmation in an active form and framework inputs. It uses temporary copies with fixture origins where required.

~~~sh
for target in chrome brave
do
  APPLYZEN_BROWSER="$target" ./node_modules/.bin/playwright test tests/browser/providers.spec.ts tests/browser/regression.spec.ts -g "first run validates a provider|website content cannot invoke|migrates a legacy|auto-preselects free-tier|one profile confirmation|framework state and rendered values|a reused DOM node|verified contact and college" --workers=1
done
~~~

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

## Transformation baseline

The local backup branch `backup/pre-intelligence-9c4d8dd` points to the production source before the onboarding and website-handoff changes. The production and diagnostics builds succeeded. All 213 Vitest cases and all 213 browser cases including generated forms passed. The baseline uses the existing Gemini, OpenAI and OpenRouter worker adapters, local profile and answer storage, IndexedDB originals and local hybrid retrieval. The previous first-run route allowed upload before provider configuration. Resume interpretation was optional, and the application assistant could write AI answers before review. Provider tests use synthetic responses.

### Final verification

The production build, diagnostics build and strict TypeScript check of the changed tests passed. Vitest passed 219 of 219 tests. The final Playwright run passed 215 of 215 cases, including 100 generated forms, in 4.5 minutes with two workers and zero retries. The deletion and protected-upload cases also passed five consecutive runs apiece after the fixes. The deletion test waits for the asynchronous deletion confirmation. The protected-upload regression waits for each page and checks that selected drafts, their field targets and the original provider call survive navigation.

### Resume intelligence and local resolution

The production and diagnostics builds passed with nonfatal Rollup warnings about Zod annotations. The 219 Vitest cases include split batch failures, context-dependent retrieval, exact name and date evidence, and independent resume versions. The browser fixture in `providers.spec.ts` exercises the actual worker with synthetic model listing, key rejection, a structured probe, an invalid citation, retry, individual approval, identical bytes under a new filename, changed bytes and an IndexedDB byte comparison. These checks establish workflow behavior on synthetic materials. They do not estimate accuracy on real resumes.

| Local comparison | Backup | Updated |
| --- | ---: | ---: |
| Supported golden drafts accepted | 70/70 | 70/70 |
| Unknown personal questions kept local | 14/14 | 14/14 |
| Generation requests over five golden pages | 4 | 4 |
| Estimated golden input / output tokens | 5,051 / 5,768 | 5,051 / 5,768 |
| Median local golden page time with scripted responses | 17.81 ms | 18.00 ms |
| Questions sent from the mixed 11-field page | 6 | 3 |
| Estimated mixed-page input tokens | 1,633 | 1,377 |
| Synthetic intent catalogue correct | 19,820/20,000 | 20,000/20,000 |

The final golden rerun took 18.00 ms median locally. An earlier run took 17.00 ms. Neither includes network time.

The mixed-page comparison uses the first local-resolution fixture in `tests/ai-first.test.ts`, with the same fields, reviewed profile and job context on both revisions. The estimate uses o200k_base on the instructions, serialized compact batch and answer schema. Local planning and serialization took 2.72 ms median on the backup and 1.64 ms on the updated code over 500 interleaved runs per revision after 50 warmups. Browser tests were also running. These local timings vary with system load. Live-provider latency, billed tokens, quota behavior and writing quality remain unmeasured. No live test key was configured.

The seeded million-case classifier run identified 900,135 intents correctly and recorded zero unsafe proposals under its limited oracle. The separate scripted answer set passed 150/150. The curated question runner recorded 33 correct proposals and 40 correct abstentions. Its materializer now carries the fixture’s explicit enrollment status into candidate education rows. Expected answers are unchanged. The other 427 scenarios lack executable checks in that runner. They are excluded from the pass count.

For browser checks the extension helper supports `APPLYZEN_BROWSER=chrome`, `brave` and `edge` in isolated profiles. Chrome stable and Edge load the temporary unpacked extension through a browser CDP session. Edge uses the installed Playwright channel or the executable selected by `APPLYZEN_EDGE_EXECUTABLE`. Brave uses the macOS application executable. The helper only grants additional test hosts in the temporary copy. Running a suite that launches its own browser directly does not switch that suite’s executable.

Chrome stable 159.0.8154.113, Brave (macOS bundle 157.1.99.57) and Edge 159.0.4402.72 each passed 20 focused cases across three runs of 11, 7 and 2. Coverage includes BYOK onboarding, extraction recovery, draft regeneration after a changed role, batching, local-only resolution, approval and reuse, React, Vue, Angular, Next.js, multi-step navigation, accessible frames, per-tab resume selection, uploads, minimize and maximize. The last two cases restore a batch after a service-worker restart and Back/Next navigation across a native form and an ARIA single-page form. Each case verifies that the provider was called once. Edge ran from a temporary copy of Microsoft’s signed macOS package.

```sh
for browser in chrome brave edge
do
  APPLYZEN_BROWSER=$browser npx playwright test tests/browser/providers.spec.ts tests/browser/ai-first.spec.ts tests/browser/regression.spec.ts tests/browser/next.spec.ts -g "first run validates|website choice|same-URL steps|10 unresolved|BYOK settings|Angular framework|React framework|Vue framework|Next.js server|confirmed submission saves|verified contact" --workers=2 --timeout=50000 --reporter=line
  APPLYZEN_BROWSER=$browser npx playwright test tests/browser/providers.spec.ts -g "internship workflow" --workers=1 --reporter=line
  APPLYZEN_BROWSER=$browser npx playwright test tests/browser/regression.spec.ts tests/browser/application.spec.ts -g "cross-origin frame grant|settings spacing|approved mixed form|per-tab selected resume|minimize works with and without|automatic navigation across native|automatic resume upload selects" --workers=2 --reporter=line
done
```


## Public release preparation run (2026-12-26)

All AI provider calls in this run used mocked/scripted responses and synthetic profiles; live provider billing, latency, availability, and writing quality were not tested because no live API keys were configured.

- **Unit & integration (`npm test`):** `225 / 225` passed across `11` files (including `tests/ai-policy.test.ts`, `tests/golden.test.ts`, and `tests/integrity.test.ts`).
- **Builds (`npm run build && npm run build:diagnostics`):** passed with `tsc --noEmit` clean (nonfatal Rollup Zod comment warnings only). `dist/` scan found no API keys, synthetic fixture data, old product names, or diagnostics-only metrics/UI.
- **Playwright standard suite (`npx playwright test --workers=2 --reporter=line`):** `115` passed, `100` opt-in generated skipped, `2` failed initially (`browser.spec.ts:292` async deletion race; `providers.spec.ts:1224` stale `"protected"` wording check). After fixing those two test assertions, re-running them passed `2 / 2` (`8.0s`).
- **Playwright generated forms (`GENERATED_FORMS=1 npx playwright test tests/browser/matrix.spec.ts -g generated --workers=2 --reporter=line`):** `100 / 100` passed (`1.9m`).
- **Focused Chrome (`APPLYZEN_BROWSER=chrome`):** `6 / 6` passed (`18.2s`) covering simplified AI settings, auto-fill/undo/regenerate/no-auto-learn, `prohibitsAi` page rules, DOCX/hidden resume upload, native cross-document workflow, and visible AI gates/worker restart/retry.
- **Focused Brave (`APPLYZEN_BROWSER=brave`):** `6 / 6` passed (`17.1s`) on the same 6 compatibility checks.
- **Diff hygiene (`git diff --check`):** clean.
