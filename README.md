# ApplyPilot

ApplyPilot is a local-first Chrome MV3 candidate knowledge workspace with deterministic form assistance and optional user-configured AI suggestions. It never submits applications automatically.

## Optional AI configuration

The extension works without AI. In **Profile → Settings & advanced**, select **Google Gemini**, **OpenAI**, or **OpenRouter**, enter that provider's API key, and choose **Validate connection & load models**. Select a listed model, enter an unlock secret of at least 12 characters, and save. Saving runs a small structured-output test with the chosen model. Only one provider and model are active; there is no automatic key detection or failover. The key is encrypted with the unlock secret in extension-local storage and decrypted only in the background worker. You must unlock again after that worker restarts. Forgetting the secret requires replacing the credential. Extension storage is not inherently encrypted, and encryption does not protect against a compromised browser or operating system. **Remove credentials** deletes the saved ciphertext and clears the worker's unlocked key; disk-level secure erasure is not guaranteed.

Enable **Optional AI suggestions** only after deciding to share the limited question context with your chosen provider. On an unresolved eligible question, choose **Ask AI for suggestion**; two eligible questions can be requested together. Each request sends the question, at most five relevant approved evidence entries, and job context only when needed. Resume interpretation sends up to 10,000 characters of extracted resume text. Generated answers require **Review & fill suggestion** for each question. Unreviewed resume claims, passwords, legal consent, sensitive and personal factual questions are excluded. The worker applies bounded retries and local quotas. If AI is locked, disabled or unavailable, deterministic and manual assistance continue. **Ask AI to interpret this resume** adds cited, unreviewed draft facts; edit each fact before treating it as approved.

Profile Save now preserves `resume-extracted` provenance. Edit a specific extracted fact to review that fact; a generic save does not approve every extraction. AI suggestions do not become approved memory until the existing post-submission learning review.

`server/ai.mjs` and `.env.example` remain as an earlier developer-only prototype. The extension no longer calls that localhost service. Do not use `VITE_*` variables for API keys or commit keys, browser profiles, exports, or candidate documents.

## Development

Use Node 22.12+ (development environment: Node 24). Run `npm install`, `npm run build`, then open `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select `dist/`. Click the toolbar action to open onboarding. The same UI is registered as a side panel.

`npm run dev` rebuilds on changes; refresh the onboarding page after a rebuild. Reload the extension in chrome://extensions when changing the manifest or service worker. Automatic extension reload is not implemented. `npm run mock` serves the isolated form fixture on localhost. `npm test` runs unit tests. Install Chromium with `npx playwright install chromium`, then run `npm run test:e2e`.

No environment variables or credentials are required for local deterministic use. Do not commit candidate exports or resumes.

## Use

Enter basic information and save. Import a PDF, DOCX or UTF-8 TXT file, review warnings, correct extracted text and approve. A deterministic parser prepopulates a structured draft for review. Conflicting existing basic values are preserved. Add project details through repeatable onboarding fields, use the detailed JSON template, or generate a prompt to manually use in a chatbot and paste its report. Report validation checks structure, not truth. Review every claim and supporting path before approval.

Export downloads JSON. Deletion clears extension data, not previously exported files. Chrome local storage is not application-level encrypted. Original resume files from new imports are retained locally in IndexedDB after approval and can be downloaded. Website upload remains out of scope. Older imports can recover their original file by importing the same resume again. Profile JSON export excludes binaries; download originals separately.

## Engineering choices

TypeScript and Vite give a small modular build without a UI framework. PDF.js extracts text and annotation links locally; Mammoth converts DOCX into a detached document from which only text and safe links are read. Imported HTML is never inserted into the UI. Zod validates profile and project structures. Vitest covers deterministic logic; Playwright loads the actual extension into persistent Chromium, following https://playwright.dev/docs/chrome-extensions.

See ARCHITECTURE.md, ROADMAP.md and TESTING.md for boundaries and limitations. PRODUCT_SPEC.md preserves the complete agreed specification.

## Structured onboarding update

Onboarding starts with resume upload or Continue without resume, then shows a single editable profile. Saving advances to optional job preferences, followed by optional additional knowledge. Saved profiles remain editable through the Profile step. Skills use searchable removable chips, a local categorized vocabulary, aliases and custom values. Location suggestions use a bundled geographic database and accept manual values; no search text leaves the extension. Education, employment, projects and achievements support multiple editable entries. Job preferences include role/employment/work-mode chips, availability, compensation, writing style and custom options.

Resume import now creates a structured draft. Review and edit it, then approve the details together. Saved conflicting basic values are preserved and listed; distinct list entries are appended, so review possible near-duplicates. Original extracted text and normalized text remain separate. Recognition uses conservative section patterns, a skill dictionary, geometric PDF ordering and nearby link evidence. It cannot reliably understand every resume: ambiguous dates remain in source descriptions rather than being converted to invented dates. No personal contributions are inferred.

Existing version-1 profiles migrate on load: basic fields and skills populate the editor, and previous free-text sections remain editable under “Previous profile notes”. Save once to persist the migration. Export includes the structured `knowledge` object and provenance. User entry does not mean independently verified. Report import offers an explicit manual/AI origin selection.

Geographic data attribution, upstream notices and redistribution details: THIRD_PARTY.md. `npm run locations` reproducibly generates the local index, and runs automatically before production builds. Reload the extension in chrome://extensions after rebuilding.

## Two-step onboarding

New users now upload a resume (or skip), review only contact details plus a compact extraction summary, and choose **Finish onboarding**. Missing location is optional. Detailed extracted claims are saved as **resume-extracted**, not silently approved. The dashboard provides collapsed editable sections with counts; open a section and save it when ready. Preferences, resumes and detailed knowledge remain available from navigation. Per-field repetitive status labels have been removed; extraction diagnostics remain under an advanced disclosure.

The latest flow supersedes the earlier multi-step onboarding described above. See EXTRACTION_EVALUATION.md for parser changes, limitations, the proposed one-request AI comparison, and the future progressive-collection contract.

## Autofill reliability audit (2026-12-22)

See AUDIT.md for root causes, corrected data flow and remaining unsupported controls. Reload ApplyPilot in chrome://extensions after `npm run build`, then reload the job page so the new content script is installed. Open **This page**, inspect the proposed values and click **Autofill**. Approved saved profile updates now refresh the panel without reopening it. Review extracted sections before reusing their claims. Custom controls, ambiguous questions and unmatched dropdown choices retain manual/copy fallback. Never submit until you personally review the application.

A native upload field can receive a saved original resume after explicit Autofill; this does not verify the server uploaded it. Earlier text calling all website uploads out of scope is historical. Real ATS compatibility remains unverified. No user data reset is required for these fixes.

## Interactive application workspace

On **This page**, native application fields now have answer controls. Website edits appear after a short debounce. Use **Save for future applications** to remember a completed website answer, or **Save & Autofill** to save and attempt a panel answer. A conflicting saved value prompts before replacement. Failed fills retain the saved answer for Copy/manual use. Existing website values remain protected. Custom question reuse is limited to the exact question and application origin/path/query; inspect each suggestion before applying it.
# Progressive learning (in development)

Start a scan on an application page to activate temporary observation. After ApplyPilot detects an explicit submission confirmation, review each new answer, edit it, choose its reuse scope and approve or skip it. Approved answers are kept in the existing local answer memory; unapproved observations are cleared when the scan ends. A public resume link can be reused for equivalent resume/CV link questions. The extension uses one light cream-and-black interface. Cross-document submission performed directly on a website, broad ATS compatibility and the complete 500-case benchmark are still being qualified; see `TESTING.md` and `CURATED_TESTING.md`.
