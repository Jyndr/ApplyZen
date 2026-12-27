# ApplyZen

<img src="public/icons/applyzen-128.png" alt="ApplyZen logo" width="96" height="96">

ApplyZen is a local-first Chromium browser extension that helps job seekers complete, review, and manage job applications. It scans the active application form, fills verified profile facts and approved answers first, optionally uses your own AI API key to draft and auto-fill validated low-risk answers, attaches compatible saved résumés when supported, and keeps the candidate in control of every edit and final submission.

ApplyZen never submits applications automatically, never collects passwords or anti-bot inputs, and never charges for AI usage.

**Upgrading an existing installation?** Reload the same unpacked directory. Open Profile to confirm pending facts together or use **Resumes → Review saved extraction** to recover a stored document offline. See [upgrade instructions](release/INSTALL.md) and the [1.0.0 verification report](release/PRODUCTION-BUILD-REPORT.md). A provider connection is required on first run. Application sharing is a separate choice.

## Key features

| Feature | What ApplyZen does |
| --- | --- |
| Simple provider onboarding | Connect **Google Gemini**, **OpenAI**, or **OpenRouter** with your own API key (one active provider at a time). Direct links open the official key page in a new tab. Recommended models are highlighted with free/paid notes when available, alongside an expandable full list of compatible models returned for your key. |
| Local-first autofill | Fills verified profile details, structured facts, and approved reusable answers directly from browser-local storage before making any AI request. |
| Automatic validated AI filling | On by default (`Automatically fill AI answers` in Settings). Safe, validated, non-sensitive, non-conflicting answers—evidence-backed or general technical knowledge—are written to eligible empty fields and verified on the website. Auto-filled answers appear under **Completed fields** with `Filled ✓`, `AI-generated · Review`, collapsed supporting evidence, **Edit on website**, **Undo autofill**, and **Regenerate**. Turn the toggle off to review every AI draft before filling. |
| General & technical questions | Distinguishes personal facts, preferences, experience, candidate narratives, general knowledge, technical reasoning, hypothetical engineering, external references, and mixed questions. Paper recommendations require verified reference metadata and stay in review when uncertain. Respects explicit page rules prohibiting AI assistance. |
| Intelligent résumé attachment | Reconstructs the saved original `File` from IndexedDB with its original filename and MIME type, selects the best compatible résumé for the role and accepted file types, supports native inputs, hidden button-linked controls, accessible dropzones, and dynamic/framework forms, and distinguishes local attachment from website-confirmed upload. |
| Application workspace & learning | Shows compact progress, **Completed fields**, **Needs your input** (click any question to focus the website control), optional questions, manual website-only items, and upload status. Tracks edits and confirmed submissions so you explicitly choose which answers to remember for future applications. Auto-filled AI answers are never auto-learned as verified candidate facts. |

## Cost and API keys (BYOK)

- **ApplyZen is free to use and does not include a built-in AI service.**
- You supply your own API key from one supported provider:
  - **Google Gemini:** [aistudio.google.com/apikey](https://aistudio.google.com/apikey) — recommends a free-tier model (`gemini-3.5-flash-lite`, with usage limits; free-tier requests may be used to improve Google products) by default when returned for your key. Paid tiers unlock higher limits. Older models can have access restrictions. Verify pricing and availability in your own account.
  - **OpenRouter:** [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) — recommends `openrouter/free` (auto-routes free models supporting structured output) or a `$0` 32k+ context model by default when available. Free models have usage limits (typically 20 req/min, 50 req/day without credits) and availability varies. Paid models remain optional.
  - **OpenAI:** [platform.openai.com/api-keys](https://platform.openai.com/api-keys) — **no ongoing free API tier.** API billing is separate from ChatGPT (free ChatGPT access does not include free API usage). All OpenAI models are clearly labeled **Paid API**.
- ApplyZen automatically preselects the recommended free-tier model on initial setup when available, clearly labels **Free tier** vs **Paid** models (including when expanded), never silently switches from free to paid, and preserves existing users' manually selected models.
- Saving a configuration runs a small structured-output check on the chosen model. That check and subsequent AI requests count toward your provider's quota or billing.

## Installation and getting started

Use Node.js 24 with npm and a Chromium-based browser supporting Manifest V3 side panels and unpacked extensions.

```sh
npm ci
npm run build
```

1. Open `chrome://extensions` in Chrome, `brave://extensions` in Brave, or `edge://extensions` in Edge.
2. Enable **Developer mode**, click **Load unpacked**, and select the generated `dist/` folder. Pin ApplyZen from the Extensions menu if desired.
3. Click the ApplyZen toolbar icon to open the side panel:
   - **Connect an AI provider:** choose Google Gemini, OpenAI, or OpenRouter, follow the direct link to create an API key, paste your key, click **Find available models**, pick a model, review the separate page-sharing option, and click **Test connection and save**. Your API key is saved on this browser profile so you only need to enter it once.
   - **Import a résumé (optional):** upload a PDF, DOCX, or UTF-8 TXT file (up to 10 MB) or continue without one. Use **Review and confirm details**, uncheck exclusions, then **Confirm and continue** to save the selected values. **Save without confirming imports** leaves imported claims pending.
   - **Open an application tab:** click ApplyZen in the toolbar (or **Start Scan** if shown) to detect fields, fill supported details, attach compatible résumés, and review generated or manual items.
4. After rebuilding from source, click **Reload** on the extension card and refresh open application tabs. Keep loading from the same directory to retain browser-local data.

See [release/INSTALL.md](release/INSTALL.md) and [release/RELEASE-CHECKLIST.md](release/RELEASE-CHECKLIST.md) for unpacked release installation and Chrome Web Store submission notes.

### Try the local practice form

```sh
npm run mock
```

Open the loopback URL printed by Vite. The fictional Northstar Careers form exercises contact fields, preferences, a file upload, and a second step without submitting anything over the internet.

## How AI filling and review work

1. **Detect & classify.** ApplyZen scans visible controls, open shadow roots, accessible iframes, labels, groups, limits, and job context. If the page explicitly prohibits AI assistance, ApplyZen skips automatic AI requests.
2. **Fill verified local facts first.** Reviewed profile facts, approved reusable answers, and existing page values are resolved locally without contacting any provider.
3. **Batch & validate unresolved questions.** Eligible unresolved questions are grouped by model budget (up to 30 distinct questions per batch). Responses are validated in the service worker against strict schemas, exact evidence IDs, option labels, word/character limits, and personal-claim checks. Unsupported clauses may be stripped locally or retried once when eligible.
4. **Auto-fill safe answers or hold for review.**
   - When **Automatically fill AI answers** is **on** (default), validated, high-or-medium-confidence, non-sensitive, non-conflicting answers are written to eligible empty `text`, `textarea`, and `select` fields and verified against the live DOM. Reference/paper recommendations, preferences, legal/consent/demographic/salary fields, ambiguous questions, conflicts, and failed validations stay in review or manual input.
   - Auto-filled answers appear under **Completed fields** with `Filled ✓`, `AI-generated · Review`, collapsed **Supporting evidence**, **Edit on website**, **Undo autofill**, and **Regenerate**. Edits made directly on the website always win and are never overwritten.
   - When **Automatically fill AI answers** is **off**, drafts wait for explicit approval before filling.
5. **Confirm & optionally learn.** Submit on the website yourself. After a website receipt or explicit confirmation, you choose which observed answers or edits to save, with reuse scopes (such as company, role, or technical) and optional review dates.

## Résumé attachment behavior

ApplyZen keeps original résumé binaries in IndexedDB alongside a content hash. On compatible upload fields, it selects the best matching résumé (honoring `accept` types, size limits, and any explicit per-application choice), reconstructs the `File` with its original name and MIME type, and applies it via `DataTransfer` (or accessible dropzone events) after locating associated hidden inputs before clicking any trigger.

A filename assigned to `input.files` does **not** prove server acceptance. ApplyZen reports upload stages honestly:
- **Upload completed** — visible website confirmation for the attached filename.
- **Attached to page** — accepted by the input control, awaiting website confirmation.
- **Uploading…** — progress indicator detected on the page.
- **Rejected** — website error/alert detected.
- **Manual upload required** — protected picker, incompatible file, missing original, or unconfirmed drop; provides **Download** and an option to open/focus the website upload control via user gesture.

## Privacy, storage, and security

- **Saved API keys.** The trusted service worker sends the key to the selected provider for authentication. The key is excluded from website messages, content scripts, logs and exported JSON. Your API key is saved persistently in `chrome.storage.local` (restricted to `TRUSTED_CONTEXTS`, **not** synced to other devices, and **not** password-encrypted) so you only need to enter it once and do not have to unlock after restarts. This is a convenience trade-off and does not offer the same local-device protection as password-based encryption. Older password-encrypted keys prompt one final unlock to migrate automatically. Changing providers or removing the key clears the saved credential and resets page-sharing consent.
- **Local candidate data.** Profile details, settings, approved answers, résumé intelligence, and application history are stored in `chrome.storage.local` **unencrypted**. Original résumé files are stored in IndexedDB (`applypilot-files/resumes`) **unencrypted**. Anyone with access to this browser profile or exported JSON can read those files.
- **External data sharing.** Site access and provider network permissions are optional host grants requested only when needed. When enabled and consented, AI requests go directly from the extension service worker to your chosen provider (`generativelanguage.googleapis.com`, `api.openai.com`, or `openrouter.ai`) and may include detected questions, options, instructions, job context, relevant evidence excerpts, and (during résumé interpretation) minimized extracted résumé text. Provider retention and privacy policies apply.
- **Untrusted content.** Imported résumés, reports, and webpage content are treated strictly as data—never rendered as raw HTML. Recognized secrets are redacted from errors and diagnostics.
- **Export and deletion.** Use **Settings → Data & privacy → Export profile JSON** to export `applyzen-data.json` (credentials and original résumé binaries are excluded; download originals separately under **Resumes**). **Delete all data** clears local ApplyZen data, originals, and credentials after confirmation.

Storage keys keep legacy `applypilot*` names internally so in-place reloads preserve existing browser data.

## Development and test commands

| Command | Purpose |
| --- | --- |
| `npm run build` | Generate the location catalog (`@countrystatecity/countries`), run `tsc --noEmit`, and build the production extension into `dist/`. |
| `npm run build:diagnostics` | Build the optional developer diagnostics edition into `dist-diagnostics/` (run `npm run build` first if `locations.json` needs generating). |
| `npm run dev` | Watch the diagnostics edition UI and service worker. |
| `npm run mock` | Serve the fictional local practice form. |
| `npm run package:release` | Build, package and verify the production ZIP with Node 24, zip and unzip. |
| `npm test` | Run all Vitest unit and integration tests. |
| `npm run test:e2e` | Build both editions and run the Playwright browser suite (requires `npx playwright install chromium`). |
| `GENERATED_FORMS=1 npm run test:e2e` | Include the 100 generated form cases. |
| `npm run test:generated` | Build and run only the generated form cases. |
| `npm run benchmark` / `npm run benchmark:curated` | Run synthetic classification/resolution benchmarks. |

Automated provider and browser tests use mocked/scripted provider responses and synthetic profiles—they verify extension behavior, validation, persistence, and DOM interactions, not live provider latency, billing, or writing quality.

## Project structure

| Path | Responsibility |
| --- | --- |
| `public/manifest.json`, `index.html`, `vite*.config.ts` | MV3 manifest (`1.0.0`), minimal permissions (`storage`, `sidePanel`, `activeTab`, `scripting`), optional host access, strict CSP, and Vite build configs |
| `src/ui/` | Side panel and full-view workspace, settings & onboarding, profile review, history, and application controller |
| `src/background/`, `src/content/` | Service worker, toolbar activation, trusted AI bridge, DOM observation, filling, generated-fill undo, and file attachment |
| `src/extraction/` | Question extraction, job context, PDF.js / Mammoth / TXT parsing, and structured résumé parser |
| `src/core/` | Question model, field classifier, local answer planner, memory matching, and local hybrid RAG |
| `src/features/` | Candidate/unified knowledge models, résumé selection, application sessions, learning, and permissions |
| `src/ai/`, `src/storage/` | Provider adapters, model recommendations, question policy, auto-fill eligibility, validation, credential vault, and storage repositories |
| `mock/`, `tests/` | Fictional practice app, unit/integration suites, Playwright browser suites, and benchmarks |

Further reading: [Architecture](ARCHITECTURE.md) · [Testing](TESTING.md) · [Roadmap](ROADMAP.md) · [Third-party notices](THIRD_PARTY.md)

## Known limitations

- **Browser testing.** Automated testing covers Chromium (Playwright), plus focused compatibility checks in Chrome and Brave (and Edge in prior runs). No store listing is published yet.
- **Website variance.** Closed shadow roots, cross-origin frames without permission, irregular custom widgets, lazy-loaded dropdowns, and protected file pickers can require manual completion. Active assistance requires an open ApplyZen panel or tab.
- **Live AI behavior.** No live API keys are bundled or used in automated CI. Live writing quality, rate limits, billing, and model availability depend on your chosen provider and account.
- **Résumé parsing.** Image-only PDFs require OCR before import. Complex multi-column layouts and unreviewed legacy facts can require manual corrections.
- **Storage & privacy.** Local candidate data, original files, and the saved API key are stored without password-based encryption in the browser profile (`TRUSTED_CONTEXTS` only). Multi-tab concurrent edits can conflict.

## Contributing

Keep changes minimal, deterministic-first, and local-first. Never commit real candidate documents, API keys, exports, or browser profiles. Run `npm test`, `npm run build`, and relevant Playwright suites before submitting changes, and clearly note mocked vs live checks.
