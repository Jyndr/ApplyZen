# ApplyZen 1.0.0 engineering and release report

27 December 2026 · macOS · **NOT READY TO LAUNCH**

The local release candidate completes the controlled workflow from an imported résumé through a browser restart, website filling, a simulated submission, one-click learning and use in a second application. The biggest remaining uncertainty is the required first-run AI connection. Provider responses were scripted. Live discovery, model output, billing, quota and latency remain unverified. The publisher contact and a public privacy URL are missing. No real application or store item was submitted.

## Build and upgrade

| Item | Verified artifact |
| --- | --- |
| Production output | `/Users/jatin/Desktop/ApplyZen/dist/` |
| Store upload | [ApplyZen-1.0.0-chrome-web-store.zip](ApplyZen-1.0.0-chrome-web-store.zip) in `/Users/jatin/Desktop/ApplyZen/release/` |
| ZIP SHA-256 | `5600be3580613cdb900fc4dacd982d3b9bb01e0ace39a7acb4d579b98b0ccdc4` |
| Size and contents | 2,039,984 bytes, 29 files, Manifest V3, version 1.0.0. CRC and exact file list passed. A second extraction and recursive comparison found zero differences from production. |
| Store screenshots | [Review](screenshots/review.png) and [Learning](screenshots/learning.png) are 1280 × 800 Chrome captures with fictional data, outside the ZIP. |

**Existing Brave installation.** Use the [in-place update instructions](INSTALL.md#update-an-existing-chrome-or-brave-installation). Keep the same browser profile, unpacked path and extension ID. If the installed folder is this checkout’s `dist/`, close the panel, click **Reload** on the existing card at `brave://extensions` and refresh the application tab. Otherwise replace the old unpacked files in their original folder before reloading. Leave storage intact. A separate installation can have its own ID and data.

Open **Profile → Review and confirm details**. Check each displayed value against its source, deselect any exceptions and choose **Confirm and continue** once. Use **Resumes → Review saved extraction** for a saved document if necessary. It works offline without another upload. The separate extraction retry can contact the provider.

## Investigation and repairs

I inspected the repository, product and audit notes, history, storage paths, production output and tests before editing. The base commit was `78da4a1` after `9c4d8dd`. I retained a private local checkpoint of the base, working status, pre-existing audit document rename and previous ZIP. The former ZIP matched the former production directory. Its SHA-256 was `558ca9733dbe398413b0b68aef60800db5d0b306a47a7a4c4d68d347e3e69c59`. The baseline unit suite passed 228/228 despite the failures below. No personal browser profile, actual candidate document or real key was used.

### Review and persistence

- I uploaded synthetic text with a name, contact details, school, graduation year, skills and a project. After bulk confirmation in the earlier build, nine evidence entries still showed pending origins. The email populated after restart while given name, family name, institution and year remained blank. The information existed in storage. Bulk confirmation promoted local parser results only, and AI-sourced fields remained pending. A pending name component could prevent use of an independently verified full name. Parent records and individual parts could disagree.
- The review now displays the facts, source excerpts and a selected count. Uncertain values start unchecked. One explicit confirmation marks selected local facts as `user-reviewed` and model suggestions as `ai-generated-and-user-approved`. Deselected facts remain pending. Ordinary saves cannot approve unchanged imports. Editing an achievement category no longer approves an untouched title. Certifications use the existing achievements section.
- Evidence is copied before independent edits. Legacy group evidence is expanded to populated parts. A pending group can be reconciled when every populated part already carries approval. Missing approval still requires the user. A document’s workflow flag and the review status of each fact remain separate.
- A partial model result could discard entire sections of useful local rows. The merge now uses unique matching identifiers within the document and retains unmatched parser records. Original bytes, text, source IDs and hashes stay available. Local recovery reuses the saved interpretation or deterministic text extraction. Stale editors cannot overwrite a newer save. Writes are serialized and the stored revision is read back.

### Website behavior and answer selection

- Matching now separates explicit names, verified full-name derivations, middle names and scoped approved aliases. It supports straightforward two-part and comma-separated family-first names. Ambiguous splits, mononyms and initials need explicit components. The engine checks applicable, unexpired memories before relying on a derived name. Existing meaningful website entries are protected.
- Country-aware phone comparison distinguishes national formats, international prefixes and dialing codes. A confirmed international number can populate separate dial and local controls. A phone alone gives a one-click WhatsApp suggestion. A separately approved WhatsApp answer can be reused. Name case, spacing and safe professional-link variants no longer cause spurious conflicts.
- A required asterisk hidden from assistive technology or attached to a single field wrapper could be missed. Extraction now associates these indicators with the correct control. Label checks distinguish attendance dates from the school name or graduation year and block qualified third-party uses of supported translated contact labels.
- Overlapping writes could lose their verification results. One mixed-form run showed 17% instead of 67%. Writes are serialized per frame and checked against current values, events, validity and the controls still on the page. The UI distinguishes pre-existing, verified, rejected, manual and skipped items. Custom options must belong to the right popup.
- One earlier ZIP put a person's name into an email input when React reused the same element. I reproduced it by relabeling a mounted control between scan and fill. Element identity alone was insufficient. Question and control identity now invalidate old keys, queued work refreshes the scan, and each item is checked again after earlier writes. The deterministic reproduction and the React transition each passed five consecutive reruns after repair.

### Learning and dashboard navigation

- The original synthetic test saved three manual answers and initially returned to the dashboard. Reloading the panel reopened the completed application. Differently worded controls stayed blank after restart. I could not reproduce the exact frozen click in the owner’s profile. The earlier flow awaited bookkeeping before entering a terminal state, left activation data available to automatic scans and matched too few equivalent labels.
- Submission now ends active scanning before asynchronous cleanup. A session-only tab and URL marker prevents automatic reopening. A deliberate new scan remains available. Trusted website edits and explicit confirmations are eligible for learning. Untouched fills and scripted defaults are excluded. The action footer stays visible.
- Selected answers are written with their scope and verified by reading storage. Unresolved replacements leave existing data intact and other valid entries continue. Failed saves retain the pending answers with an error and retry action. Completion clears transient application state, dismisses the card and renders the dashboard. Skipping adds no reusable answers. Normal application history is separate.

### AI context and controls

- A bare cover-letter request previously reached the provider boundary with the role and question but no supporting candidate details. It now follows the fit-answer path, retrieves relevant approved professional evidence and asks for a first-person body that omits unavailable contact details. Verification rejects unsupported authorship, including whole-project claims based only on a partial contribution.
- The packaged test observed the actual serialized worker request. It contained the approved RiverMap project and omitted the candidate’s name, email, phone, unknown salary prompt and synthetic credential. A scripted evidence-backed paragraph passed validation and appeared in the website textarea. Unknown salary stayed blank. This verifies routing, validation and writing. It cannot establish the quality of live prose.
- Model selection preserves an existing choice and avoids falling through to a paid alternative when a choice disappears. The initial OpenAI recommendation is explicitly labeled paid. Free-tier labels are limited to identified offers and returned IDs. The provider still determines account eligibility and actual charges.

## Browser evidence

[Reproduction commands](../TESTING.md#version-100-release-checks) · [Packaged workflow tests](../tests/browser/release.spec.ts)

Every package run unpacked the same ZIP into an isolated directory and loaded its original manifest, without additional host permissions. The tests used real browser processes, browser storage, IndexedDB, extension service worker, toolbar activation, content scripts, controlled loopback forms and fictional input. Browser restarts closed and relaunched the process with the same temporary profile. The first eight scenarios used the extension UI document in a tab. The ninth drove the actual browser-owned side panel with no extension tab. All runs were headless.

| Target | Extracted ZIP | Separate compatibility checks |
| --- | --- | --- |
| Google Chrome 159.0.8154.113 | 8/8 in 49.4 s plus native panel 1/1 in 8.2 s | 10/10 in 39.0 s |
| Brave macOS bundle 157.1.99.57 | 8/8 in 54.3 s plus native panel 1/1 in 6.1 s | 10/10 in 43.5 s |
| Playwright Chromium 161.0.8219.4 | 8/8 in 48.2 s plus native panel 1/1 in 5.7 s | Covered in the broader suite |

Three more repetitions of the native pointer-click case passed on each of Chrome (3/3 in 17.2 s) and Brave (3/3 in 17.5 s). These were additional repetitions of the same case.

The extra Chrome and Brave tests exercised provider setup and retry, credential isolation, one-time encrypted key migration, model choice, local-only filling, re-planning after approval, React, Vue, Angular and reused DOM nodes. These used the built extension with temporary fixture origin grants where needed. They are distinct from the unmodified ZIP checks.

| Requested scenario | Observation |
| --- | --- |
| A · Résumé to website | A synthetic TXT passed through both extractors with a simulated provider. The review showed 16 selected details. After one confirmation, the pending document flag cleared, no pending evidence remained and the knowledge record matched after restart. Seven initially empty controls received the correct given and family names, email, +44 prefix, ten-digit phone, university and year. The page recorded the values in input events and passed native validity checks. Profile review badges stayed clear. |
| B · Upgrade | A previous-ZIP installation with inconsistent provenance was replaced in place. The original document bytes, record metadata, approved project, preferences, legacy answer, history entry and provider selection were checked. Already reviewed project details stayed out of the dialog. The user confirmed the remaining names once, reloaded and filled both inputs. A separate recovery case reopened a cached extraction offline while keeping an approved fact. |
| C · Dashboard | In the native panel, the toolbar filled given and family names. The fixture accepted a manually entered number. The test hit-checked **Yes, remember**, issued one pointer press and release and checked the dashboard and the sole saved number after 1.2 seconds. Other cases covered an unresolved city change, name casing, a scripted joining date, explicit WhatsApp permission, skipped learning and no new answers. Filling real local storage to its quota caused a visible error and retained the values. After freeing test space, one retry saved all three. |
| D · Reuse | Manual first name, surname and mobile number were saved and supplied to differently worded fields in another application before and after a browser restart. Another run split a learned international telephone into the correct prefix and national controls. Approved global contacts can cross applications. Company, role, project, résumé and expiry checks still apply to scoped records. |
| E · Connected workflow | Upload, confirm, restart, activate, fill names and a supported cover letter, keep salary and unconfirmed WhatsApp blank, enter a new WhatsApp number, click the fixture submit button, remember once, restart and see that number and given name on a second form. Only provider I/O was scripted for generation. A synthetic provider credential was seeded for this workflow. The separate onboarding test exercised configuration. |
| F · Compatibility | The ZIP exercised a controlled React form, custom list selection, conditional input and step changes. The larger suite exercises Vue, Angular, hydrated Next.js, navigation and same-URL changes, grouped choices, uploads, required markers, dynamic controls, frames, open shadow roots and failure paths. No live ATS coverage is claimed. |
| G · Packaging | The exact ZIP above passed the unmodified-package workflows on all three targets. The package has no required host grants. A content script injected after real toolbar activation was denied access to provider storage. |

## Build, tests and benchmarks

| Check | Outcome |
| --- | --- |
| Production and diagnostics | `npm run package:release` and `npm run build:diagnostics` passed with Node 24.6.0. The production command ran the location generator (177,929 rows), `tsc --noEmit`, both Vite builds and package verification. Rollup removed two misplaced annotation comments in Zod. |
| Type checking | Production TypeScript and a separate strict check of the changed tests, helper dependencies and release packager passed. |
| Unit and integration | `npm test` and `AP_MEASURE=1 npm test` each passed 236/236 across 12 files. |
| Full browser run | `GENERATED_FORMS=1 ./node_modules/.bin/playwright test --workers=3 --reporter=line` passed 232/232 in 4.2 minutes with no skips or failures. This includes 100 generated forms and the browser-owned panel case. The default engine was Chromium with selected Brave coverage. This run used a separate temporary output directory. |
| Scripted quality and retrieval | 84/84 exact golden outcomes, 150/150 scripted answers. All ten labeled project retrieval queries found the intended project first and in the top three. |
| Deterministic classification | Seed 20261222 produced 9,750/10,000 matches. The million-variant stress run produced 975,124/1,000,000. Both recorded zero automatic proposals where the fixture explicitly expected no canonical field. |
| Synthetic catalogue | 20,000/20,000 expected actions across 200 intents, ten shared wording patterns and ten synthetic profiles. Many expected actions are abstentions. |
| Curated scenarios | 33 correct proposals and 40 correct abstentions. **427 of 500 have no executable setup and action check in this runner.** The runner verifies enumeration. Only the 73 implemented cases count as evaluated. |

The deterministic and stress sets reuse 38 labels with capitalization or required markers across ten profiles. I inspected their failures and used them to develop attendance-date and localized contact protections. These results are regression measurements on known cases. The remaining correspondence prompt lacked an explicit email or postal channel, so the classifier deferred. Zero unsafe proposals under the benchmark’s limited rule does not establish general safety. For example, its ten profiles had either no school or multiple schools, which concealed a wrong answer with one school. The new unit test exercises that case.

### Failures encountered during development

- An early full run had 223 passes and three failures involving a fit draft, portfolio and progress. The draft claimed authorship beyond the evidence. Its original overclaim remains a negative unit case, and the positive provider fixture now describes the supported contribution. The website checks led to fixes for value preservation and write verification.
- The next run had 229 passes and one failure because a PDF test expected an edit to approve the entire row. It now checks that the unchanged part stays pending and then verifies explicit confirmation. A later 230/230 run still missed the subsequent Chromium ZIP failure described above (7/8). That defect now has its own regression test.
- A later run passed 230/231. One Brave visual assertion used the old direct-child button selector. It now checks the sticky footer and requires the action to be in the viewport. The rerun passed 231/231 in 5.0 minutes before the new native case was added.
- The initial million-case run exceeded the runner’s five-second timeout. The stress command now allows 60 seconds with the same case count and assertions. The final timed loop ran in approximately 5.89 seconds. The ignored local folder `benchmark-results/` holds the latest measurements, including `stress.json` kept separately from `deterministic.json`.

## Security, privacy and provider review

- The MV3 manifest requests `storage`, `sidePanel`, `activeTab` and `scripting`. HTTP and HTTPS are optional origin patterns for runtime requests. There are no required host permissions or manifest-injected content scripts. Extension scripts and workers are self-hosted and objects are disabled. Website submission, legal consent and verification challenges remain with the user.
- The saved key persists in local browser extension storage with access limited to trusted extension contexts. **The persistent key is readable to someone with browser-profile access.** It has no recurring unlock and no password-based encryption after migration. The tests cover one-time legacy unlock, persistence, denied content-script access, worker authorization, omission from exports and separation from usage data. They used synthetic credentials.
- Choosing a résumé can transmit up to 10,000 characters of extracted text to the selected provider. First-run connection testing also uses the provider. Page sharing is separately authorized. Redaction and untrusted-text filtering reduce exposure, but free text can still contain names and other personal information. A site can read populated values and attachments immediately. Skipping learning keeps information out of reusable memory while application history can still contain it. See the [policy draft](PRIVACY_POLICY.md).
- The packager checks the manifest, path allowlist, required files, common key patterns, fixture markers, developer paths, source maps and diagnostics markers. No personal documents, profile exports, credentials, browser profiles, test harness, source maps or diagnostic UI were found in the package. This is a code and artifact review, with no external security certification.

The [Gemini pricing schedule](https://ai.google.dev/gemini-api/docs/pricing) lists free-tier input and output for the shortlisted Flash or Flash-Lite models. The first choice is `gemini-3.5-flash-lite` when returned. Older IDs can have restrictions or route elsewhere. Check [Gemini deprecations](https://ai.google.dev/gemini-api/docs/deprecations) for the account’s existing model. [OpenAI’s API pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini) supports the paid label. [OpenRouter’s free router](https://openrouter.ai/docs/guides/routing/routers/free-router) selects eligible free models and has [account limits](https://openrouter.ai/docs/api/reference/limits). Availability, usage of free-tier data and pricing can change. Provider documentation and mocked discovery do not establish account access.

## Principal files

| Area | Implementation and tests |
| --- | --- |
| Import and review | [Merge](../src/features/resume/combine-extractions.ts), [claim reconciliation](../src/features/profile/claim-review.ts), [review UI](../src/ui/profile/profile-review.ts), [profile editor](../src/ui/profile/profile-editor.ts), [workflow](../src/ui/main.ts), [candidate storage](../src/storage/candidate-repository.ts) |
| Classification and reuse | [Field classifier](../src/core/questions/field-classifier.ts), [localized contacts](../src/core/questions/localized-contact.ts), [identity](../src/core/answers/candidate-identity.ts), [resolver](../src/core/answers/answer-resolver.ts), [memory](../src/core/answers/answer-memory.ts), [page plan](../src/ui/application/page-plan.ts) |
| Website interactions | [Extraction](../src/extraction/questions/question-extractor.ts), [required markers](../src/extraction/questions/question-attributes.ts), [content script](../src/content/content-script.ts), [DOM verification](../src/content/dom-interaction.ts), [widget adapters](../src/content/widget-adapters.ts) |
| Post-submission | [Application controller](../src/ui/application/application-controller.ts), [review](../src/ui/application/submission-review.ts), [learning](../src/features/application/learning-session.ts), [answer storage](../src/storage/answer-repository.ts), [tab lifecycle](../src/storage/tab-session.ts) |
| AI and provider settings | [Context](../src/ai/answer-context.ts), [retrieval](../src/core/rag/hybrid-rag.ts), [request policy](../src/ai/ai-first.ts), [contract](../src/ai/contract.ts), [evidence](../src/ai/technical-evidence.ts), [security](../src/ai/security.ts), [model recommendations](../src/ai/model-recommendations.ts), [settings](../src/ui/settings.ts) |
| Regression and release | [Unit cases](../tests/stabilization.test.ts), [packaged scenarios](../tests/browser/release.spec.ts), [DOM regression](../tests/browser/regression.spec.ts), [provider tests](../tests/browser/providers.spec.ts), [packager](../scripts/package-release.ts), [testing guide](../TESTING.md) |

## What remains before public release

1. Run a bounded, authorized discovery, connection, interpretation and generation check against each supported provider with fictional inputs. Inspect the resulting prose, validation failures, account charges and rate limits. No authorized live test credentials were available.
2. Confirm the installation path and run the [same-ID update](INSTALL.md#update-an-existing-chrome-or-brave-installation) on the intended Brave installation before relying on personal data. The owner’s profile was deliberately untouched. Controlled fixtures cannot certify a particular résumé, the reported site or every form. Synthetic TXT, PDF and DOCX checks do not establish general parsing accuracy. Protected uploaders, inaccessible frames, ambiguous names and missing facts may still need manual input. Exercise representative, authorized application pages without submitting or sending personal information. Prioritize the unevaluated curated scenarios that affect the release.
3. Replace the contact placeholder with the verified publisher address and host the [privacy policy](PRIVACY_POLICY.md) publicly. Complete the developer account, privacy fields, permission justifications and Limited Use disclosures. See [Chrome Web Store privacy practices](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy).
4. Use the [store listing, screenshots and reviewer instructions](CHROME_WEB_STORE_LISTING.md), [release checklist](RELEASE-CHECKLIST.md) and [Chrome publishing instructions](https://developer.chrome.com/docs/webstore/publish). Upload the ZIP manually only after authorization and final review. Check dashboard validation, distribution settings and the listing before requesting review.

The package is available for local validation. No store draft, public policy, upload, review request or publication was created.
