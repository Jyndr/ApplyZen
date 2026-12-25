# ApplyPilot regression execution

25 December 2026 · Extension 0.4.0 · Baseline `04b935c` · local working tree

The [case ledger](docs/regression/cases.md) maps the 228 specification IDs to their instructions, expected behavior, actual observations, fixtures, repairs and reruns. The [baseline](docs/regression/before.json) and [revised](docs/regression/after.json) snapshots preserve the prompts and each golden question's outcome.

## Decision

The production build passed. The primary measured improvement was **70 of 70 supported drafts accepted**, compared with 34 of 70 on the unchanged revision. All 14 unknown personal answers stayed blank. The revised version handled all 14 locally. This comparison tests real retrieval, transport preparation, parsing and validation against prewritten responses. It gives no independent score for a live model's reasoning, writing or truthfulness.

| Specification disposition | IDs |
|---|---:|
| Passed on the recorded fixtures | 221 |
| Blocked, including two dependent gates | 4 |
| Not run | 3 |
| Remaining observed failures in the specified fixture checks | 0 |
| Total | 228 |

A specification ID can depend on several automated tests. One browser workflow can establish several specification IDs. Some results combine isolated failure injection with separate UI recovery checks. The ledger states what was exercised. Do not treat the count as a live provider or cross-browser release certification.

## Limits

| ID or scope | Status | Evidence and consequence |
|---|---|---|
| BR-01 | BLOCKED | Installed Google Chrome 159.0.8154.113 registered no worker after a clean headless unpacked launch. A second isolated attempt returned “Method not available” for the extension loading API. Native installation in branded Chrome remains unverified. |
| BR-03, BR-04, BR-05 | NOT RUN | Edge, Opera and Vivaldi were absent from the local Applications directory. No substitute was counted for them. |
| PR-19 | BLOCKED | The existing configuration holds a single active provider. The explicit Gemini to OpenRouter switch passed. There is no way to configure the specified automatic fallback. Adding a second credential path or transferring applicant data to another provider would change the current consent model. |
| GATE-03, GATE-05 | BLOCKED | The complete browser and provider gates depend on BR-01 and PR-19 respectively. All executed automated checks are reported separately. |
| Live generation | NOT RUN | No configured provider credentials were available. The live portion of GATE-04 is conditional. All provider endpoints in the regression harness were simulated. No real API spend, network latency, billable tokens or live writing quality were measured. |
| Product scope | Limited | The tests used synthetic forms and documents. They do not establish accuracy on arbitrary résumés, languages, browser versions, specialized editors, gated websites or protected widgets. The extension cannot enumerate individual closed shadow roots. |
| Interaction scope | Limited | Browser zoom used the extension workspace in a real tab. Native panel lifecycle was exercised separately. Browser permission changes and worker suspension used controlled events or forced restart. Keyboard and contrast checks sampled primary controls and palette values. |
| Data scope | Limited | Shared manual and legacy facts without document provenance cannot be assigned to a particular résumé retrospectively. New scoped history uses the selected hash. Existing global facts and preferences remain available under the original reuse policy. |
| AI boundaries | Limited | Classification, technical paraphrase and personal claim validation use conservative rules. General answers can still be wrong. Numeric general prose and unfamiliar citations can be rejected. Every generated suggestion still needs review. A page can exceed a model context window or the application request allowance even with bounded batches. |

The test harness used temporary profiles, loopback websites, synthetic documents and synthetic credential markers. The new end-to-end flow stopped at the final button. Existing confirmation and learning tests operate only against local simulated receipts. No real application was submitted. No original candidate data, credential, browser profile or export is included here.

## Run record

The host was macOS 27.2.1 with Node 24.6.0, TypeScript 5.9.3, Vite 7.3.8, Vitest 5.1.2 and Playwright 1.66.1. Playwright Chromium 161.0.8219.4 and installed Brave 157.1.99.57 ran the browser checks. The Brave engine reported 157.0.8103.79. A separate clean-profile probe in both browsers found MV3 version 0.4.0, one open side panel, no granted origins, and only activeTab, storage, scripting and sidePanel permissions. The inspected startup page reported no page or console errors. The full matrix used Chromium with selected Brave workflows. Local host and provider permissions were added to temporary test copies when needed.

| Command or run | Observed result |
|---|---|
| Baseline `npm test` | 165 passed |
| Baseline `npm run build` | Passed |
| Baseline `npx playwright test --reporter=list` | 90 passed, 100 opt-in generated cases skipped |
| Same golden harness against archived baseline source | Failed as expected with 49 mismatches across 84 prompts. The original test suite lacked these assertions. |
| `AP_MEASURE=1 npm test` | 194 passed in 8 files, 627 ms in the recorded measurement run |
| `npm run build` | Passed, including location generation for 177,929 rows, TypeScript, 505 main modules and 15 content modules. Vite removed two misplaced purity comments in Zod. |
| Targeted strict TypeScript check from [TESTING.md](TESTING.md) | Passed for all new test files, including the imported candidate fixture |
| `git diff --check` | Passed |
| `GENERATED_FORMS=1 npx playwright test --reporter=list` | 207 passed in 3.7 minutes, zero failed, zero skipped. Includes 100 generated forms. |

A second ordinary `npm test` run passed 194 tests in 597 ms. The built manifest matched the public source byte for byte. Both native panel checks also passed a separate rerun in 2.1 seconds.

The package has no standalone lint or additional static analysis script. Both configured TypeScript and the stricter test-file command ran. The browser runner printed a color environment warning. No tests were deleted, skipped by a new exclusion, or relaxed. React 19.3.1, Vue 3.5.48, Angular 20.3.36 and their fixture tooling are development dependencies. The extension continues to use its existing UI architecture.

| Final Playwright suite | Passed |
|---|---:|
| [application.spec.ts](tests/browser/application.spec.ts) | 24 |
| [browser.spec.ts](tests/browser/browser.spec.ts) | 16 |
| [controls.spec.ts](tests/browser/controls.spec.ts) | 5 |
| [matrix.spec.ts](tests/browser/matrix.spec.ts) | 113 |
| [panel.spec.ts](tests/browser/panel.spec.ts) | 2 |
| [providers.spec.ts](tests/browser/providers.spec.ts) | 19 |
| [questions.spec.ts](tests/browser/questions.spec.ts) | 13 |
| [regression.spec.ts](tests/browser/regression.spec.ts) | 15 |

## Answer coverage and efficiency

The [fixture](tests/candidate-a.ts) contains the supplied education, nine listed skills and storage project. It contains no unsupported employment, availability, personal motivation, preference or reading history. The [golden test](tests/golden.test.ts) uses a single synthetic application with five logical pages. It calls production request preparation, panel batching, worker orchestration, the OpenAI Responses adapter with model identifier `mock-v1`, and both validation stages. The mock returns fixed structured HTTP 200 results in reverse ID order. It cannot choose better wording for one revision. Each page is immediately replayed to check cache use.

The baseline was extracted from Git into a temporary directory. Both runs used the same fixture, test harness, dependency versions and answer text. Prompt versions are identified by the baseline revision and exact instruction strings in the two snapshots. The provider returned no usage data for these scripted responses. The estimates use js-tiktoken 1.0.21 with o200k_base on the concatenated instructions, serialized input and JSON schema, and on the serialized response object. They exclude API envelopes, provider accounting and hidden tokens. The separate split-batch test checks aggregation of synthetic provider counters.

| Metric for one five-page application | Baseline | Revised |
|---|---:|---:|
| Estimated input tokens | 9,880 | 5,051 |
| Estimated output tokens | 6,500 | 5,768 |
| Estimated total | 16,380 | 10,819 |
| Cold requests | 5 | 4 |
| Requests on immediate replay | 0 | 0 |
| Supported answers preserved exactly | 34/70 | 70/70 |
| Unknown personal answers left blank | 14/14 | 14/14 |
| Unknown prompts sent to the provider | 13 | 0 |
| All checks satisfied per prompt | 35/84 | 84/84 |
| Measured local processing across the five pages | 79.94 ms | 84.30 ms |

Estimated input decreased **48.88%**, total decreased **33.95%**, and cold generation requests decreased **20%**. Output tokens on the four answerable pages were unchanged. The entire output reduction came from avoiding a batch of unknown personal questions. The one-run local time rose 4.36 ms. This measurement includes preparation and simulated transport through validation, excludes tokenizer work and warm replay, and does not support a speedup claim.

| Page and purpose | Prompts sent before / after | Input before / after | Output before / after | Local ms before / after |
|---|---:|---:|---:|---:|
| 1 · Semantic variants | 22 / 22 | 2,616 / 1,643 | 1,942 / 1,942 | 52.20 / 58.86 |
| 2 · Candidate evidence | 19 / 19 | 2,444 / 1,325 | 1,531 / 1,531 | 13.34 / 10.43 |
| 3 · General and research questions | 13 / 13 | 1,218 / 909 | 954 / 954 | 5.28 / 4.55 |
| 4 · Length, tone and synthesis | 16 / 16 | 2,509 / 1,174 | 1,341 / 1,341 | 6.92 / 8.97 |
| 5 · Unknown personal facts | 13 / 0 | 1,093 / 0 | 732 / 0 | 2.20 / 1.49 |

The fifth page had 14 questions. The baseline already excluded salary. The last revised timing measures local decisions with no generation. The 84 prompts include multiple paraphrases and overlap several specification IDs. Additional adversarial tests use independent synthetic facts.

## Failures and production repairs

### AI scope

On the unchanged pipeline, 20 scripted answers cited required evidence missing from their request and three failed the grounded-fact check. Fit recognition also missed five variants, role context was absent for two and one long question lost text. These secondary flags overlap the primary failures. [Answer context](src/ai/answer-context.ts) and [request preparation](src/ai/answer-assistance.ts) now use the combined prompt, recognize the additional intents, retain the relevant project and distinguish a skill list from project use. A prospective contribution still needs a grounded candidate fact. All 70 supported drafts passed, including 152-word and 131-character variants.

### General knowledge

Thirteen valid general drafts previously failed for missing candidate citations. [General routing](src/ai/general-knowledge.ts) recognizes impersonal explanations and recommendations and excludes personal prompts. It removes candidate context for these questions and rejects personal claims and unverified links. Research links are limited to reviewed pairs for [Attention Is All You Need](https://arxiv.org/abs/1706.03762) and [BERT](https://arxiv.org/abs/1810.04805). The verified URL and rationale reached separate browser fields. A mismatched title, invented link and claim of personal reading were rejected.

### Unknown facts

The baseline sent 13 unknowable prompts. The [controller](src/ui/application/application-controller.ts) now respects local-only decisions from request preparation. Unknown joining dates, preferences, employment, certification, reading history and traffic figures stayed unresolved without a provider call on the fixture. No applicant history was synthesized.

### Answer validation

A listed tool could previously establish practical use, and removing an unsupported sentence could leave a draft below the minimum length. [Technical checks](src/ai/technical-evidence.ts) distinguish practical claims from listed skills. [Validation](src/ai/answer-assistance.ts) checks the resulting length. [Choice checks](src/ai/answer-evidence.ts) permit an explicitly supported binary skill answer and enforce option and count constraints. Regression tests rejected a project claim based only on Node.js in the skills list, retained the truthful skill statement, and rejected a four-word repair with a six-word minimum.

### Batching

Differently clipped copies of a project stopped shared evidence compression. Unnecessary identifiers, empty fields and repetitive instructions added cost. A malformed response could disrupt neighboring questions. [Compaction and mapping](src/ai/orchestrator.ts), [batch planning](src/ai/batch-plan.ts) and the [prompt contract](src/ai/contract.ts) now share identical evidence, deduplicate equivalent requests, enforce per-field constraints and map errors back to individual IDs. A 34-field run sent 33 distinct questions across bounded chunks, retained 33 valid answers and isolated one malformed entry. A separate 24-field case crossed the serialized size cap without losing options or instructions.

### Provider failures

The timeout previously ended when headers arrived. A stalled body could leave the request pending. [HTTP handling](src/ai/http.ts) covers headers and body consumption, distinguishes exhausted quota from transient throttling and limits retries. The [Gemini adapter](src/ai/providers/gemini.ts) no longer forwards arbitrary finish reasons. Tests checked nine HTTP error statuses, stalled success and error bodies, disconnection, invalid JSON, missing output and disabled models. A failed browser POST issued one request until explicit retry, then recovered. Rejection left the field empty.

### Source isolation

The most recent session could replace another tab's résumé choice. Filtering out another document's first row could also renumber a citation from `projects.1` to `projects.0`. [Tab storage](src/storage/tab-session.ts), [source filtering](src/features/resume/scoped-knowledge.ts), [retrieval](src/core/answers/retrieval.ts) and [answer memory](src/core/answers/answer-memory.ts) isolate application and document state. The new tests retained both document identities, the original citation path and the correct historical answer after switching. Changed or expired records were withheld.

### Startup and files

Malformed provenance could leave startup without an actionable recovery path. The [startup handler](src/ui/startup.ts) now offers retry without writing a blank profile. A full rerun exposed a compatibility regression when an older document lacked preview arrays. It failed three consecutive targeted runs. [Preview rendering](src/ui/main.ts) now accepts absent legacy links and warnings. Two consecutive upload retests verified the original bytes and input/change events. [Original lookup](src/features/resume/resume-selection.ts) refuses to substitute another document for an explicit choice. [Cache reads](src/ai/resume-interpretation.ts) reject malformed records and recheck excerpts against the available source.

### Field extraction

Short label bounds lost the end of a long question. [Explicit labels](src/extraction/questions/question-labels.ts) now preserve longer associated text and signal oversize input for manual review. A 50,000-character adversarial label remained bounded. Word ranges, required state, date hints, grouped selections, shadow limitations and replacement keys were exercised together with real framework bindings.

### Panel layout

Settings had a measured gap of 193.70 px. [Settings layout](src/ui/styles/settings.css) now keeps card gaps at or below 20 px in the tested widths. Real browser zoom revealed clipped toolbar controls in five combinations despite a passing overall width check. [Toolbar wrapping](src/ui/styles/workspace.css) fixed all 20 native width and zoom checks. Warning, danger and strong-border contrast previously measured 4.35, 4.28 and 1.25 against their sampled backgrounds. [Style changes](src/ui/styles/base.css) passed the new checks for 4.5 text and 3.0 strong edges while preserving the existing Brave input border and cream palette. The [native panel test](tests/browser/panel.spec.ts) verified full view to one panel, panel close and reopen.

### Diagnostics

The old output printed the synthetic email as an answer and included evidence text. [Diagnostics](src/ui/application/diagnostics.ts) now report field order, type, counts, validation state and verification flags without answer payloads. Browser checks confirmed the synthetic phone, street address and email were absent among 35 questions.

## Regression history and wider measurements

The initial expanded browser run passed 196 tests. After adding session and storage coverage, the 205-test run had 204 passes and the legacy preview failure. The next 206-test run had 205 passes and the Brave border regression. Neither failing assertion was changed. The revised palette, native zoom, panel handoff and diagnostic layout checks then passed together on the rebuilt extension. The final run includes every preceding browser case plus the native zoom matrix.

The mixed local application is the strongest end-to-end evidence. The first page showed four suggestions and zero verified progress. Approval wrote the edited fit answer, project description, supported React choice and Kafka explanation. It showed 67% completion with joining date and preferred arrangement blank. Two research fields and a conditional React answer were approved on later pages. The test checked the actual seven values, the set of prompts sent and an untouched submit sentinel.

The repository's separate benchmark tests measure capabilities beyond the supplied specification. Their test commands can succeed with known evaluation misses. The following measurements match the prior [documented baseline](TESTING.md).

| Measurement | Observed result |
|---|---|
| Reviewed answers | 150 correct of 150 |
| Deterministic classifications, seed 20261222 | 9,034 correct of 10,000. The benchmark marked zero proposed fills unsafe. |
| Catalogue | 19,820 correct of 20,000. The evaluator expected abstention on 90 given-name and 90 family-name cases where the resolver decomposed a full name. |
| Curated evaluator | 29 correct proposals, 39 correct abstentions, one incorrect answer and four missing capabilities. This evaluator did not implement 427 other rows. |

The remaining curated discrepancies were AP-017 for a first name derived from an unstructured name, AP-063 for current university, AP-065 for major and AP-069 and AP-497 for graduation year. These are existing limitations outside the supplied case set. Preserving the existing name behavior avoids changing unrelated form workflows that expressly test name splitting. The 427 unimplemented evaluator rows have no passing result from that evaluator.

## Reproduction

Use the commands in [TESTING.md](TESTING.md). The evaluated synthetic requests and responses can be reconstructed from the [question and answer fixture](tests/candidate-a.ts), the [harness](tests/golden.test.ts) and the two prompt snapshots. Error simulations use [provider tests](tests/reliability.test.ts) and [browser recovery tests](tests/browser/providers.spec.ts). No raw provider error bodies, documents or credential-bearing request headers are retained in the report.
