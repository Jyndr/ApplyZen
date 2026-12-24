# ApplyPilot

ApplyPilot is a local-first Chrome MV3 candidate knowledge workspace with deterministic form assistance and optional user-configured AI suggestions. It never submits applications automatically.

## Install and try it

Use Node 22.12+ (tested with Node 24) and npm.

```sh
npm ci
npm run build
npm run mock
```

1. Open `chrome://extensions` or `brave://extensions`, enable Developer mode, choose **Load unpacked** and select `dist/`.
2. Open the localhost URL printed by the mock server. Click the pinned extension. Import a PDF, DOCX or TXT resume, or start with a blank profile.
3. Check each section, including links, contributions and preferences. **Learn this profile** opens a final review. Only confirm facts you recognize. You can save without approving imported facts.
4. Return to the fixture and click the extension to activate assistance on that tab. The toolbar grants temporary access. If the browser hides the address, click the toolbar icon on the target page again.
5. Use the header to visit Profile or Settings and return without ending the scan. Expand opens a separate extension tab. Stop assistance before switching applications.

## Development

| Command | Purpose |
| --- | --- |
| `npm run build` | Regenerate local location data, check TypeScript and build both Vite bundles |
| `npm run dev` | Watch the UI and worker build. Rebuild both bundles after content changes |
| `npm test` | Unit tests and local benchmark reports |
| `npx playwright install chromium` | Install the test browser |
| `npm run test:e2e` | Build and exercise the installed extension against local forms |

Reload the unpacked extension after building and refresh the test page. Use [Architecture](ARCHITECTURE.md) for runtime and data ownership, [Testing](TESTING.md) for the full matrix and debugging, and [Roadmap](ROADMAP.md) for open qualification work. [Product spec](PRODUCT_SPEC.md) preserves the original requirements. [Notices](THIRD_PARTY.md) cover the bundled location index.

## Optional AI configuration

The extension works without AI. Open **Settings**, select Gemini, OpenAI or OpenRouter, enter the provider API key, then choose **Test connection & load models**. Pick a listed model and choose **Save configuration**. Saving runs a small structured-output probe, which may incur a charge.

- **This browser session** keeps the key in memory in trusted extension session storage. Restarting the worker preserves it. Closing the browser or reloading the extension clears it. This leaves any earlier encrypted credential intact.
- **Future sessions, encrypted** saves a local encrypted copy. Choose a separate unlock secret of at least 12 characters. Unlock once in a new browser session. If you forget the secret, explicitly replace the encrypted key.
- While unlocked, trusted extension contexts can read the key. Content scripts and websites cannot. Encryption does not protect against a compromised browser or operating system. **Remove API key** removes both the session key and encrypted copy.

Enable **AI suggestions** and opt into **Automatic page assistance** for automatic page assistance. Existing users must also opt in. Only eligible questions, descriptions, choices, limits, relevant job context, up to five selected evidence entries per question and relevant approved answers go to the provider. AI resume interpretation is separate and only sends extracted text on request. Provider quotas apply. Check any general recommendation independently.

## Application workflow

1. Open **Profile**. Correct imported details and choose **Learn this profile**, then **Confirm displayed facts and save**. A generic save keeps unchanged imports unverified. Pending imports also appear as a review shortcut in the assistant.
2. Activate ApplyPilot on the application tab. Automatic filling uses saved, reviewed facts and approved answers in supported empty controls. For resume fields, ApplyPilot checks allowed formats and size, then tries the newest compatible original available locally. Check completed fields and file status on the website. Use **Download** for a protected picker.
3. Edit or reject suggestions. Approve individually or tick the ones to use and choose **Approve selected & fill**. Missing evidence needs your own answer. **Developer mode** in Settings exposes request, exclusion and page diagnostics.
4. Click Next or Back yourself. Keep the panel or expanded tab open for live processing. The assistant restores the active session when reopened on the same step. Use **Stop** to end it. Complete sensitive fields and submit yourself.
5. Check **History** for recorded steps. Only explicit submission confirmation starts the answer-learning review.

`server/ai.mjs` and `.env.example` remain as an earlier developer-only prototype. The extension no longer calls that localhost service. Do not use `VITE_*` variables for API keys or commit keys, browser profiles, exports, or candidate documents.


## Local data

Profile, application history and approved answers are stored in this browser profile. They are not encrypted. Original files are kept separately in IndexedDB. Use **Resumes** to download them and **Settings → Data & privacy** to export profile JSON or delete local data. JSON exports do not include original binaries or credentials. Secure or delete exported copies separately. Never paste credentials into project reports or candidate notes.
