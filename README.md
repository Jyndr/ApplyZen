# ApplyZen

<img src="public/icons/applyzen-128.png" alt="ApplyZen logo" width="96" height="96">

ApplyZen is a local-first browser extension that helps job seekers reuse reviewed résumé details and answers across applications. Open it on an application page to scan the form, fill supported fields from your saved profile and review anything that needs your input. You decide what goes into the application and when to submit it.

## What it does

| Feature | How it works |
| --- | --- |
| Résumé and profile management | Import PDF, DOCX or TXT files, review extracted facts and keep multiple original documents. Facts retain their source, and unapproved imports stay out of automatic fills. |
| Form assistance | Scan the active tab for labelled fields, choices, constraints and follow-up questions. ApplyZen fills supported empty controls with reviewed facts or approved answers and checks the resulting values. |
| Résumé selection | Choose an original for the application. ApplyZen checks format and size before attaching it to a supported field. Download the original for manual upload when the site requires it. |
| Application history | Resume work on the matching tab and step. Review which answers to remember after a confirmed submission. Reuse checks answer scope, freshness and the selected résumé when applicable. |
| Optional AI drafts | Use Gemini, OpenAI or OpenRouter to draft answers when saved information is insufficient. ApplyZen checks supporting evidence and field constraints, then lets you edit, approve or reject each draft. |

## Run locally

Use Node.js 24 and npm. The build produces an unpacked Manifest V3 extension in `dist/`.

```sh
npm ci
npm run build
```

1. Open `chrome://extensions` or `brave://extensions`, enable **Developer mode**, then choose **Load unpacked** and select `dist/`. See the browser verification notes below.
2. Run `npm run mock` and open the localhost URL printed in the terminal. This serves the repository's practice form.
3. Pin ApplyZen to the toolbar and click it on the practice page. Import a sample résumé or start with a blank profile.
4. Review the extracted details. Choose **Learn this profile**, then **Confirm displayed facts and save** to approve them. A normal save leaves unchanged imports unapproved.
5. Click ApplyZen on the form tab again to start scanning. Check the fields and attachments on the page, review suggestions, and enter missing or sensitive answers yourself. Use **Stop** to pause assistance.

If you already loaded this checkout, build it and use **Reload** on the existing extension card to get the ApplyZen name and icon. Refresh any form tabs that were already open.

## Configure AI (optional)

In **Settings**, choose a provider, enter its API key and select **Test connection & load models**. Select a model, choose how to store the key and click **Save configuration**. Saving runs a small structured-output check that can use provider quota. Enable **AI suggestions** and opt into **Automatic page assistance** to allow page requests.

ApplyZen tries reviewed facts and saved answers first. When it requests a draft, it sends the relevant question, constraints and selected evidence to the configured provider. General technical questions can be answered independently of candidate facts. A first request that needs résumé evidence can include minimized extracted text. Known gaps such as unknown preferences or availability stay with the candidate.

## Local data and privacy

Your profile, answer history and settings live in your browser profile. Original files are stored in IndexedDB. Use **Resumes** to download originals and **Settings → Data & privacy** to export profile JSON or delete local data. Candidate data and JSON exports are stored in readable form. The export excludes original binaries and credentials.

- **This browser session** keeps an API key in trusted extension session storage until the browser closes or the extension reloads.
- **Future sessions, encrypted** saves the key locally using a separate unlock secret of at least 12 characters. Unlock it in each new browser session.
- **Remove API key** clears both the active key and any saved encrypted copy.

## Development and testing

| Command | Purpose |
| --- | --- |
| `npm run build` | Generate the local location index, check TypeScript and build the extension |
| `npm run dev` | Watch the UI and worker build. Run a full build for content script changes |
| `npm test` | Run unit and integration tests and produce local benchmark reports |
| `npx playwright install chromium` | Install the test browser |
| `npm run test:e2e` | Build and run the standard browser suite |
| `GENERATED_FORMS=1 npm run test:e2e` | Include the 100 generated form cases in the browser suite |

Reload the unpacked extension and refresh the target page after a build. **Developer mode** in ApplyZen Settings shows scan, validation and verification diagnostics. Use synthetic data for local tests. The extension runs directly in the browser, and `server/ai.mjs` is an earlier development prototype.

For code layout, test reproduction and future work, see [Architecture](ARCHITECTURE.md), [Testing](TESTING.md), [Roadmap](ROADMAP.md) and [Third-party notices](THIRD_PARTY.md).

## Verified results

The 25 December 2026 regression run passed the production build, TypeScript checks, all 194 unit and integration tests and all 207 browser tests. It covered Playwright Chromium and selected workflows in Brave. Of 228 acceptance cases, 221 passed, four were blocked and three were unavailable.

On the same 84 synthetic prompts with scripted provider responses, the revised pipeline accepted **70 of 70 supported drafts**, up from 34, and left all 14 unknown personal answers blank without sending those prompts to the provider.

| Five-page benchmark | Before | After |
| --- | ---: | ---: |
| Estimated input tokens | 9,880 | 5,051 |
| Estimated total tokens | 16,380 | 10,819 |
| Generation requests | 5 | 4 |

Estimated total tokens fell **33.95%** and generation requests fell **20%**. Local processing in the measured run rose from 79.94 ms to 84.30 ms. See the [regression report](REGRESSION.md) and [case-by-case results](docs/regression/cases.md).

## Known limitations

- **Browser coverage.** Automated installation in stable Google Chrome was blocked by the test environment. Edge, Opera and Vivaldi were unavailable. The browser release gate remains open.
- **Form compatibility.** Closed shadow roots, frames without site access and protected uploaders can require manual work. Custom controls vary by website, and a site can reject a value after the extension verifies it in the page.
- **Résumé extraction.** Image-only PDFs require a text version or external OCR. Synthetic files cover common layouts. Extraction accuracy on a representative set of real résumés still needs measurement, and résumé tailoring remains future work.
- **AI reliability.** Live generation quality, latency and billed token use still need verification. A single provider is active at a time, so switching providers is manual. Valid drafts can be rejected, and accepted drafts still need review.
- **Matching and storage.** Benchmark gaps remain in name and education matching. Older facts without provenance cannot be tied to a specific résumé, and editing the same profile in multiple tabs can cause conflicts.
