# ApplyZen

<img src="public/icons/applyzen-128.png" alt="ApplyZen logo" width="96" height="96">

ApplyZen is a local-first browser extension that helps job seekers complete and review applications. It scans the active application, uses reviewed candidate knowledge to fill supported fields, and shows what still needs input. With a provider key and consent, AI-first autofill can draft answers grounded in the candidate’s résumé, profile, and approved answer history. The candidate reviews the result and initiates submission.

## Key features

| Feature | What ApplyZen does |
| --- | --- |
| AI-first autofill | Batches eligible empty fields, including some with a saved local answer, when bring-your-own-key (BYOK) AI is active. Direct contact details and other protected questions use local or manual handling. |
| Hybrid retrieval-augmented generation (RAG) | Finds relevant candidate evidence and approved answers using structured matching, keyword search, and local semantic scoring. |
| Candidate knowledge base | Organizes reviewed résumé facts, manually entered details, notes, project reports, and reusable answers. Keeps original résumé files available for selection, attachment, and download. |
| Answer generation and editable autofill | Checks generated answers against evidence and form constraints. Valid results can fill supported empty fields. The side panel lets candidates edit filled values, review pending suggestions, and copy answers where available. |
| Application learning | Tracks active application steps and confirmed submissions. Candidates choose which observed answers or corrections to remember and where they can be reused. |

## Installation and setup

Use the source checkout, Node.js 24 with npm, and a Chromium-based browser that supports Manifest V3 side panels and unpacked extensions. Run these commands from the repository root.

```sh
npm ci
npm run build
```

1. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
2. Enable **Developer mode**, select **Load unpacked**, and choose the generated `dist/` directory. Pin ApplyZen from the Extensions menu if desired.
3. After a rebuild, select **Reload** on the existing extension card and refresh open application tabs. Keep loading from the same directory to retain access to the existing extension’s local data.

The extension runs directly in the browser using the files in `dist/`. Configure AI access in the extension settings. The `server/` directory and `.env.example` belong to an earlier localhost prototype. See [browser coverage](#current-limitations) for the environments exercised.

For the first Chrome Web Store release, use the packaged build and follow the [release installation instructions](release/INSTALL.md) and [submission checklist](release/RELEASE-CHECKLIST.md).

### Try it on the practice form

```sh
npm run mock
```

Open the loopback URL printed by Vite. The fictional Northstar Careers form has contact fields, preferences, a file picker, and a second step.

1. Click ApplyZen on the practice tab. Import a fictional résumé or choose **Continue without resume**, then save a fictional name and email.
2. Open ApplyZen again on the practice tab and choose **Start Scan** if shown. Check the name and email on the form and confirm the prefilled phone number was preserved.
3. Try **Next step** and **Preview completion** on the practice site. The preview shows a local message and sends no application.

## BYOK configuration

ApplyZen uses one active provider and model. Local profile autofill and approved answer reuse remain available when AI is unconfigured or the saved key is locked.

| Provider | Model discovery and generation |
| --- | --- |
| Google Gemini | Gemini model listing and `generateContent` on `generativelanguage.googleapis.com` |
| OpenAI | Model listing and the Responses API on `api.openai.com` |
| OpenRouter | Models available to the key and chat completions on `openrouter.ai` |

1. Open **Settings → AI Intelligence**, select a provider, and enter an API key from your provider account.
2. Click **Test connection & load models**. Grant access to the provider origin when the browser prompts you, then choose a model from the list.
3. Choose **This browser session** for a temporary credential, or **Future sessions, encrypted** to save an encrypted copy. The saved option requires a separate unlock secret of at least 12 characters. Use **Unlock saved key** at the start of a new browser session.
4. Confirm the provider data-sharing disclosure and click **Save configuration**. ApplyZen runs a small structured-output probe against the selected model before enabling the configuration. The probe and subsequent generation can consume provider quota or incur charges.
5. Use **Remove API key** to clear the active credential and any encrypted copy and disable AI assistance. If the unlock secret is lost, replace the saved credential with a provider key.

## Technology stack

| Layer | Tools |
| --- | --- |
| Extension | TypeScript, HTML, CSS, and native DOM APIs. Chromium Manifest V3 APIs provide the side panel, service worker, tab access, and script injection. |
| Build and validation | Vite builds the panel and module worker, then builds the injectable content script as a separate IIFE bundle. TypeScript checks the source and Zod validates data and AI response contracts. |
| Document extraction | PDF.js (`pdfjs-dist`) reads PDF text, layout, and annotations. Mammoth reads DOCX content and links. The browser reads TXT files. |
| Storage and retrieval | Chrome extension local and session storage, IndexedDB for original files, Web Crypto for credential encryption, and TypeScript implementations of BM25 and local vector scoring. The build generates and bundles a local matching catalogue from `@countrystatecity/countries`. |
| Tests | Vitest and Playwright. Browser fixtures exercise controls on plain HTML, React, Vue, and Angular pages. Synthetic document and token-estimation tooling includes `pdf-lib`, `docx`, and `js-tiktoken`. |

## Architecture overview

The side panel coordinates scanning, local answer planning, résumé selection, AI review, and application history. The background service worker handles toolbar activation and trusted AI messages. The content script runs in accessible document frames. It observes controls, reports logical questions and job context, and checks the result of each fill in the page. Requests to Gemini, OpenAI, or OpenRouter originate in the service worker.

```mermaid
flowchart LR
    Site["Application website"] <-->|"Scan, fill, verify"| Content["Content script"]
    Content <-->|"Frame messages"| Panel["ApplyZen side panel"]
    Panel --> Planning["Local answer planner and hybrid retrieval"]
    Planning -->|"Scoped evidence and approved answers"| Panel
    Panel <-->|"Candidate, history, and original files"| Storage[("Browser-local storage")]
    Planning -->|"Read saved knowledge"| Storage
    Panel <-->|"Trusted extension messages"| Worker["Manifest V3 service worker"]
    Worker <-->|"Credential and configuration"| Storage
    Worker <-->|"Authorized structured requests"| Provider["Selected AI provider"]
```

The build produces `dist/index.html` for the side panel and workspace, `dist/background.js` for the worker, and `dist/content.js` for on-demand injection. The active tab, frame, application identity, and page signature bind results to the step that produced them. [Source-level architecture notes](ARCHITECTURE.md)

## Candidate knowledge management

- **Details and Preferences** hold editable contact information, education, experience, skills, projects, achievements, links, and work preferences. Blank or uncertain details can be left for manual entry.
- **Resumes** accepts PDF, DOCX, and UTF-8 TXT files up to 10 MB. Local parsing extracts text, links, and candidate facts into a reviewable draft. ApplyZen stores the original bytes separately from the extracted text and keeps a document hash and source ID. Select **Download original resume** to retrieve the original file.
- **Review imported facts** with **Learn this profile** and **Confirm and continue**. Use **Save without confirming imports** to leave extracted claims pending and **Review imported profile details** to return later. Extraction retains source references and excerpts where available. Existing saved facts survive import conflicts, and editing an individual fact leaves other imported claims pending.
- **Knowledge** supports manual notes and reviewed project reports. ApplyZen can prepare a prompt for an external analysis workflow. Paste the structured report back into ApplyZen and select **Validate and approve project** after reviewing its evidence and your personal contributions. Repository functionality alone cannot establish personal authorship.

The unified knowledge model records provenance, a source or evidence ID, supporting excerpts where available, and verification and confidence labels. **Verified** means the information came from the candidate or was explicitly reviewed for use. **Unreviewed** covers pending imports, **AI-inferred** covers model interpretations awaiting verification, and **stale** marks entries such as outdated saved answers. High, medium, and low confidence reflect trust and review status in the app. They are rule-based labels. AI-inferred facts can supply context under retrieval rules and require individual review before becoming trusted profile facts.

## AI answer generation pipeline

1. **Detect questions.** After toolbar activation, ApplyZen reads visible controls, accessible labels, grouped choices, instructions, and field limits. It supports native controls and selected custom widgets, watches for changes on dynamic forms, and captures the available job title and description. **Rescan** and **Stop** manage the active scan.
2. **Route questions and retrieve context.** The local planner considers reviewed facts, compatible remembered answers, existing values, and control support. With AI-first active, eligible empty fields can enter the AI batch even when the local planner has a match. Direct contact fields and sensitive declarations take the local or manual path. Known missing personal facts, such as an unsaved postal code, remain for the candidate. General technical questions take a separate route without candidate evidence.
3. **Batch and generate.** The panel groups equivalent requests and splits large pages using model-specific budgets. Each batch has at most 30 distinct questions. The worker compacts common context while retaining each question’s evidence references and asks the selected provider for structured answers keyed by question ID. A first request that needs résumé context can also send minimized extracted text from the selected résumé and request a source-backed interpretation in the same call. ApplyZen caches the interpretation by document hash and keeps its facts marked as inferred.
4. **Validate and correct.** The worker checks structure, question IDs, evidence references, allowed choices, length limits, and important candidate claims. Local repair can normalize references, map supported choices, and remove unsupported clauses before revalidating. Eligible failures can receive one targeted correction request per batch within the application quota. Results that remain unsupported or need clarification stay available for manual resolution.
5. **Fill, verify, and edit.** Results still matching the current form can fill eligible empty controls. The content script rechecks the live field before writing and verifies the value after dispatching input events. Use **Filled answers — review & edit** in the panel or edit values on the site. For pending suggestions, inspect **Supporting evidence** when shown, edit the text, then choose **Approve & fill** or **Reject**. Use **Copy** where supported or complete the field on the site.

## Hybrid RAG

The side panel assembles a deduplicated knowledge view from saved structured facts, approved project reports, notes, selected résumé material, and answer memory. The builder also represents confirmed application summaries as unreviewed history. Page retrieval excludes unreviewed items, stale entries, and direct personal identity records. It filters by candidate and selected résumé where provenance is available, and applies the configured reuse scope to remembered answers.

| Channel | How it works |
| --- | --- |
| Structured | Matches query intent to typed facts such as education, work experience, and preferences, and checks eligible approved answers. |
| Keyword | Runs BM25 over eligible knowledge. Question terms carry more weight than job-description terms. |
| Semantic | Uses cosine similarity over cached browser-local vectors built from hashed text features, character n-grams, and related-term groups. It uses no hosted embedding service or vector database. |

Ranking combines the three scores with evidence quality and a small recency boost for eligible answers and experience records. ApplyZen deduplicates similar excerpts and assembles a bounded, question-specific payload with evidence IDs and up to two prior approved answers where relevant. Shared passages can appear once per batch with references back to the applicable questions. The AI-first pipeline can use matching AI-inferred résumé excerpts as context while keeping their provenance.

## Application learning

1. **Capture changes during an active scan.** ApplyZen tracks observable edits to supported answers across application steps. Pre-existing values form a baseline. Sensitive fields, consent controls, and file contents are excluded from learning. When an answer came from AI, ApplyZen can preserve the original draft, cited evidence IDs, and the candidate’s final wording separately.
2. **Wait for confirmation.** The candidate initiates submission on the website. For recognized final actions, the existing panel can also expose **Confirm & Submit** as an explicit user-triggered action. ApplyZen looks for a new visible confirmation or accessible status message and captures a reference number when available. A missing receipt leaves the result **Unconfirmed**. After checking the website, the candidate can choose **I confirmed submission on the website**. Unconfirmed attempts receive no automatic retry.
3. **Review and approve reuse.** In **Save new answers for future applications**, edit or deselect observed answers, choose a reuse scope such as company, role, or individual application, and set a review date for preferences if needed. Select **Remember selected answers** or **Skip learning**. Conflicts with saved information require explicit replacement.
4. **Retrieve later.** Approved answers can inform future local fills or AI context when the scope, current evidence, and résumé version allow reuse. The **History** view shows saved application steps and confirmed submissions.

## Application data flow

```mermaid
flowchart TD
    Import["Import PDF, DOCX, or TXT"] --> Extract["Extract facts, links, and evidence"]
    Import --> Original[("Store original résumé")]
    Extract --> Verify["Candidate reviews and approves facts"]
    Verify --> Knowledge[("Saved candidate knowledge")]
    Form["Activate ApplyZen on an application"] --> Scan["Detect questions and existing values"]
    Scan --> Plan["Plan local fills and eligible AI requests"]
    Knowledge --> Plan
    Memory[("Approved answer memory")] --> Plan
    Plan -->|"Local answer"| Fill["Fill supported controls and verify page values"]
    Plan -->|"AI active and field eligible"| Draft["Retrieve evidence, generate, and validate"]
    Draft -->|"Valid or candidate approved"| Fill
    Plan -->|"Unsupported or missing answer"| Review["Review, edit, or complete the form"]
    Draft -->|"Needs input"| Review
    Fill --> Review
    Original -->|"Select, attach, or download"| Review
    Review --> Submit["Candidate initiates submission"]
    Submit --> Confirm{"Website receipt or candidate confirmation?"}
    Confirm -->|"Yes"| Learn["Review observed answers for reuse"]
    Learn -->|"Candidate approves"| Memory
    Confirm -->|"No"| Unconfirmed["Unconfirmed result"]
```

Select the intended résumé before submitting. **Attach resume** checks compatibility for supported upload controls. Use **Download** and the site’s own file picker when manual selection is required. A locally attached filename is evidence of browser-side selection only. Check the upload status on the site.

## Security and privacy

- **API keys.** The key input sends the credential to the trusted extension worker. The unlocked key lives in trusted session storage. Persistent storage uses Web Crypto PBKDF2 and AES-GCM with the candidate’s separate unlock secret. Webpages and content scripts cannot call the worker’s credential endpoints. ApplyZen redacts recognized secrets from diagnostics and errors.
- **Candidate data isolation.** The browser profile holds local candidate data, settings, answer memory, and application history. IndexedDB stores original files. Candidate records and exports are readable by anyone with access to those files or stores. The encrypted vault protects the provider credential. Retrieval also checks candidate identity and, where applicable, the selected résumé and answer scope.
- **External transmission.** Site access and provider access are requested separately. Authorized AI requests go directly to the selected provider and can contain questions, instructions, choices, relevant job context, evidence excerpts, and prior answers. Requests that need résumé interpretation can also carry minimized extracted résumé text. Provider billing, handling, and retention depend on the selected provider.
- **Untrusted content.** ApplyZen processes page text, documents, and reports as data. It renders imported excerpts as text, filters sensitive fields, redacts recognized secrets and direct identifiers, strips common prompt-injection patterns from AI inputs, instructs providers to treat input as data, and validates their results before use. These safeguards are pattern- and evidence-based and have incomplete coverage.
- **Export and deletion.** **Data & privacy → Export profile JSON** creates `applyzen-data.json` with candidate data, saved answers, and application sessions and history. Original résumé binaries and credentials are excluded. Download originals separately in **Resumes**. **Delete all data** clears local ApplyZen data after confirmation, including stored originals and credentials. Previously downloaded files remain on disk.

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run build` | Generate the location catalogue, run the TypeScript check, and build all extension entry points into `dist/`. |
| `npm run build:diagnostics` | Build the optional developer diagnostics edition into `dist-diagnostics/`. Run the production build first to generate the location catalogue. |
| `npm run dev` | Watch the diagnostics edition’s UI and worker. Start with `npm run build:diagnostics`, and rerun it after content script changes. Load or reload `dist-diagnostics/` in the browser manager. |
| `npm run mock` | Serve the fictional application on loopback. |
| `npm run locations` | Regenerate the location catalogue. The build runs this automatically via `prebuild`. |
| `npm test` or `npm run test:quick` | Run all Vitest suites. |
| `npx playwright install chromium` | Install the Playwright Chromium browser before running browser tests. |
| `npm run test:e2e` or `npm run test:browser` | Build both editions and run the standard Playwright suite. Most browser cases use the production build. |
| `GENERATED_FORMS=1 npm run test:e2e` | Include the 100 generated form cases in the browser suite. |
| `npm run test:generated` | Build and run only the generated form cases. |
| `npm run benchmark`, `npm run benchmark:curated` | Run the seeded deterministic benchmark or the curated runner. |
| `npm run test:stress` | Run the million-case deterministic benchmark. If it exceeds Vitest’s default five-second timeout, use `BENCHMARK_CASES=1000000 npm run benchmark -- --testTimeout=30000`. |

The package has no standalone lint script. The build includes TypeScript checking. In the diagnostics edition, open **Settings → Advanced diagnostics → Developer mode** to inspect scan and AI diagnostics. Inspect the service worker from the browser’s extension manager. After resolving a provider error, use **Retry AI for this page** when offered. If Playwright reports missing extension files, build both editions before invoking Playwright directly.

## Testing

| Coverage | What it checks |
| --- | --- |
| Unit and integration | Vitest covers extraction, profile and answer resolution, scope and freshness, hybrid retrieval, credential handling, provider adapters, and validation. |
| Chromium browser | Playwright loads the built extension in temporary profiles and exercises panel activation, native and custom controls, dynamic steps, uploads, verified fills, and local submission and learning fixtures. |
| AI quality regressions | Scripted provider responses test evidence retrieval, structured output, grounding, local repair, correction, abstention, and edited-answer reuse. Run `AP_MEASURE=1 npx vitest run tests/golden.test.ts` for the golden comparison fixture. |
| Benchmarks | Seeded and curated synthetic forms exercise detection and answer resolution. Coverage of the curated catalogue varies by case and action. |

The recorded December 2026 regression accepted 70 of 70 supported drafts, up from 34, and kept all 14 unknown personal answers local and blank. Estimated token counts and the recorded request reduction are from a five-page synthetic fixture using scripted responses. They measure pipeline behavior under the fixture. Live writing quality, provider latency, and billed token use remain unmeasured. [Testing guide](TESTING.md) · [Regression report](REGRESSION.md) · [Case ledger](docs/regression/cases.md)

## Project structure

| Path | Responsibility |
| --- | --- |
| `public/manifest.json`, `index.html`, `vite*.config.ts` | MV3 permissions and entry points, workspace document, and build configuration |
| `src/ui/` | Side panel, application controller, profile editing, settings, review, and history |
| `src/background/`, `src/content/` | Toolbar activation, trusted AI messages, page observation, control interaction, and verification |
| `src/extraction/` | Form question and job-context discovery, PDF layout extraction, and document parsing |
| `src/core/answers/`, `src/core/questions/`, `src/core/rag/` | Local field classification, answer planning and memory matching, hybrid scoring, and vector indexing |
| `src/features/` | Candidate and unified knowledge models, résumé selection and scope, application sessions and learning, and browser permissions |
| `src/ai/`, `src/storage/` | BYOK provider adapters, credentials, batching, answer validation, and browser storage repositories |
| `mock/`, `tests/` | Practice page, automated fixtures, benchmarks, and browser tests |

[Architecture](ARCHITECTURE.md) · [Roadmap](ROADMAP.md) · [Third-party notices](THIRD_PARTY.md)

## Current limitations

- **Browser coverage.** The release package was loaded unpacked in stable Chrome. The automated suite also covers Playwright Chromium and selected Brave workflows. Edge, Opera, and Vivaldi are outside this release run.
- **Form coverage.** Closed shadow roots, inaccessible frames, irregular controls, lazy options, and protected uploaders can require manual work. Active assistance needs an open ApplyZen view. A site can reject a value after it passed a browser-side check.
- **Résumé coverage.** Text extraction depends on document layout and available text. Image-only scans require a text version or external OCR. Synthetic tests cover common cases. Representative extraction accuracy remains unmeasured, and name and education matching have known gaps. Legacy facts without document provenance can remain shared across résumé versions. Résumé tailoring is future work.
- **Provider and answer quality.** A model must pass the structured-output probe. ApplyZen holds one active provider and switching providers requires a candidate action and consent. Provider errors, request allowances, and context limits can leave fields unresolved. Rule-based validation can reject valid paraphrases or miss unsupported claims. Review generated answers before submitting.
- **Learning and storage.** Submission detection depends on observable site feedback or explicit candidate confirmation. It cannot establish later acceptance by the employer. Concurrent edits from multiple extension views can conflict.
