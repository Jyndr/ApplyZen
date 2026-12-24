# ApplyPilot

ApplyPilot is a local-first Chrome MV3 candidate knowledge workspace with deterministic form assistance and optional user-configured AI suggestions. It never submits applications automatically.

## Optional AI configuration

The extension works without AI. Open **Settings**, select Gemini, OpenAI or OpenRouter, enter the provider API key, then choose **Test connection & load models**. Pick a listed model and save. Saving runs a small structured-output probe, which may incur a charge.

- **This browser session** keeps the key in memory in trusted extension session storage. Restarting the worker preserves it. Closing the browser or reloading the extension clears it. This leaves any earlier encrypted credential intact.
- **Future sessions, encrypted** saves a local encrypted copy. Choose a separate unlock secret of at least 12 characters. Unlock once in a new browser session. If you forget the secret, explicitly replace the encrypted key.
- While unlocked, trusted extension contexts can read the key. Content scripts and websites cannot. Encryption does not protect against a compromised browser or operating system. **Remove API key** removes both the session key and encrypted copy.

Enable **Optional AI suggestions** and opt into **Automatically send unresolved questions** for automatic page assistance. Existing users must also opt in. Only eligible questions, descriptions, choices, limits, relevant job context, up to five selected evidence entries per question and relevant approved answers go to the provider. AI resume interpretation is separate and only sends extracted text on request. Provider quotas apply. Check any general recommendation independently.

## Application workflow

1. Open **Candidate Profile**. Correct imported details and choose **Confirm displayed facts and save**. A generic save keeps unchanged imports unverified. Pending imports also appear as a review shortcut in the assistant.
2. Activate ApplyPilot on the application tab. Automatic filling uses saved, reviewed facts and approved answers in supported empty controls. Check completed fields and any file attachment on the website.
3. Edit or reject suggestions. Approve individually or tick the ones to use and choose **Approve selected & fill**. Missing evidence needs your own answer. **Developer mode** in Settings exposes request, exclusion and page diagnostics.
4. Click Next or Back yourself. Keep the panel open for live processing. The assistant restores the active session when reopened on the same step. Use **Stop** to end it. Complete sensitive fields and submit yourself.
5. Check **Application History** for recorded steps. Only explicit submission confirmation starts the answer-learning review.

`server/ai.mjs` and `.env.example` remain as an earlier developer-only prototype. The extension no longer calls that localhost service. Do not use `VITE_*` variables for API keys or commit keys, browser profiles, exports, or candidate documents.

## Development

Use Node 22.12+ (development environment: Node 24). Run `npm install`, `npm run build`, then open `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select `dist/`. Click the toolbar action to open onboarding. The same UI is registered as a side panel.

`npm run dev` rebuilds on changes; refresh the onboarding page after a rebuild. Reload the extension in chrome://extensions when changing the manifest or service worker. Automatic extension reload is not implemented. `npm run mock` serves the isolated form fixture on localhost. `npm test` runs unit tests. Install Chromium with `npx playwright install chromium`, then run `npm run test:e2e`.

No environment variables or credentials are required for local deterministic use. Do not commit candidate exports or resumes.

## Use

Enter basic information and save. Import a PDF, DOCX or UTF-8 TXT file, review warnings, correct extracted text and approve. A deterministic parser prepopulates a structured draft for review. Conflicting existing basic values are preserved. Add project details through repeatable onboarding fields, use the detailed JSON template, or generate a prompt to manually use in a chatbot and paste its report. Report validation checks structure, not truth. Review every claim and supporting path before approval.

Export downloads JSON. Deletion clears extension data, not previously exported files. Chrome local storage is not application-level encrypted. Original resume files from new imports are retained locally in IndexedDB after approval and can be downloaded. For a recognized resume input, the assistant prefers the latest compatible saved original. Local file selection cannot prove remote upload completion. Protected uploaders offer a download for manual selection. Older imports can recover their original file by importing the same resume again. Profile JSON export excludes binaries; download originals separately.

## Engineering choices

TypeScript and Vite give a small modular build without a UI framework. PDF.js extracts text and annotation links locally; Mammoth converts DOCX into a detached document from which only text and safe links are read. Imported HTML is never inserted into the UI. Zod validates profile and project structures. Vitest covers deterministic logic; Playwright loads the actual extension into persistent Chromium, following https://playwright.dev/docs/chrome-extensions.

See ARCHITECTURE.md, ROADMAP.md and TESTING.md for boundaries and limitations. PRODUCT_SPEC.md preserves the complete agreed specification.

## Structured onboarding update

Onboarding starts with resume upload or Continue without resume, then shows a single editable profile. Preferences and additional knowledge are optional sections under Candidate Profile. Saved profiles remain editable through the Profile step. Skills use searchable removable chips, a local categorized vocabulary, aliases and custom values. Location suggestions use a bundled geographic database and accept manual values; no search text leaves the extension. Education, employment, projects and achievements support multiple editable entries. Job preferences include role/employment/work-mode chips, availability, compensation, writing style and custom options.

Resume import now creates a structured draft. Review and edit it, then approve the details together. Saved conflicting basic values are preserved and listed; distinct list entries are appended, so review possible near-duplicates. Original extracted text and normalized text remain separate. Recognition uses conservative section patterns, a skill dictionary, geometric PDF ordering and nearby link evidence. It cannot reliably understand every resume: ambiguous dates remain in source descriptions rather than being converted to invented dates. No personal contributions are inferred.

Existing version-1 profiles migrate on load: basic fields and skills populate the editor, and previous free-text sections remain editable under “Previous profile notes”. Save once to persist the migration. Export includes the structured `knowledge` object and provenance. User entry does not mean independently verified. Report import offers an explicit manual/AI origin selection.

Geographic data attribution, upstream notices and redistribution details: THIRD_PARTY.md. `npm run locations` reproducibly generates the local index, and runs automatically before production builds. Reload the extension in chrome://extensions after rebuilding.

## Application compatibility

Reload ApplyPilot in chrome://extensions after rebuilding, then refresh the application tab. Use **Application Assistant** for progress, review and manual fallback. Website edits appear after a short delay. Custom controls and unmatched dropdown choices may require action on the website. No data reset is necessary. See STABILIZATION.md for current evidence and AUDIT.md for historical findings.

# Progressive learning (in development)

Start a scan on an application page to activate temporary observation. After ApplyPilot detects an explicit submission confirmation, review each new answer, edit it, choose its reuse scope and approve or skip it. Approved answers are kept in the existing local answer memory; unapproved observations are cleared when the scan ends. A public resume link can be reused for equivalent resume/CV link questions. The extension uses one light cream-and-black interface. Cross-document submission performed directly on a website, broad ATS compatibility and the complete 500-case benchmark are still being qualified; see `TESTING.md` and `CURATED_TESTING.md`.
