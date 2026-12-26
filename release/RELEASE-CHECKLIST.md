# ApplyZen 1.0.0 release checklist

**Package prepared for manual submission.** This checklist covers the local release artifact and the remaining publisher steps.

## Local release checks

- [x] Built the TypeScript, UI, module service worker, and content script with the production configuration.
- [x] Confirmed Manifest V3, version 1.0.0, ApplyZen branding, local extension CSP, and the expected entry points and icon sizes.
- [x] Separated developer diagnostics and request metrics from the production bundle. Retained the user’s per-application AI batch limit.
- [x] Reviewed permissions. The package has four required API permissions, optional per-origin access, and no install-time host grants.
- [x] Checked the production files for credential patterns, synthetic test markers, and development assets.
- [x] Verified ZIP integrity, root-level `manifest.json`, local dependencies and assets, and extraction byte-for-byte against `dist/`.
- [x] Used **Load unpacked** in stable Chrome on the extracted ZIP, then verified ApplyZen starts in a clean profile.
- [x] Exercised BYOK with mocked provider responses. The stable Chrome smoke used the actual host permission flow and confirmed the grant was limited to the selected origin. See the build report for provider and persistence results.
- [x] Restarted stable Chrome and verified that the extension, candidate profile, résumé, and provider grant persisted. The unlocked key cleared and could be restored using the encrypted vault.
- [x] Exercised résumé extraction, reviewed candidate data, hybrid retrieval, generation, verified autofill, and application history on synthetic fixtures. [Production build report](PRODUCTION-BUILD-REPORT.md)
- [x] Passed all 213 unit and integration tests and all 213 Playwright tests. Rebuilt production after the full browser suite and verified the ZIP checksum again.

## Publisher checks before requesting review

- [ ] Use an authorized Chrome Web Store developer account and complete its verification and account setup. [Chrome Web Store publishing instructions](https://developer.chrome.com/docs/webstore/publish)
- [ ] Complete one bounded live model-discovery and generation check per supported provider using approved test keys and fictional inputs. Local verification used simulated provider responses because live credentials were unavailable. Keep credentials in the extension’s BYOK inputs.
- [ ] Publish the product’s privacy policy at a public URL and enter it under **Privacy practices**. Disclose local processing as well as optional transmission to the chosen provider. Cover candidate contact details, résumé and other imported content, application pages and user activity, local history and remembered answers, and the provider credential. Describe storage, deletion, export, encryption scope, provider handling, and how these uses satisfy Chrome Web Store Limited Use requirements. [Chrome Web Store privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [User data and Limited Use guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
- [ ] Complete the listing with accurate product copy, the 128 × 128 ApplyZen icon from the ZIP, and at least one 1280 × 800 or 640 × 400 screenshot made with fictional inputs. Explain that AI features require a user-supplied provider key, and provide review steps for the local workflow as well as optional AI. [Chrome Web Store listing guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
- [ ] Upload only [ApplyZen-1.0.0-chrome-web-store.zip](ApplyZen-1.0.0-chrome-web-store.zip), review the dashboard’s package validation, verify privacy disclosures, and request review manually. [ZIP requirements](https://developer.chrome.com/docs/webstore/prepare)

## Permission justifications for the dashboard

| Permission | Current user-facing purpose |
| --- | --- |
| `storage` | Store the candidate profile, history, settings, approved answers, and your saved API key locally (trusted extension contexts only, never synced). Hold temporary tab/session state in session storage. |
| `sidePanel` | Display the ApplyZen workspace, detected fields, review controls, and settings alongside the application. |
| `activeTab` | Give temporary access to the selected tab only when the user activates ApplyZen. |
| `scripting` | Inject the packaged content script into the authorized application tab to detect controls, fill approved or validated values, and verify the result. |
| Optional HTTP and HTTPS host patterns | Support a specific application origin chosen at runtime when temporary access is insufficient. The same patterns cover the selected HTTPS AI provider. Requests target one identified origin at a time. The package grants no host access by default. |

**Single purpose:** Help job seekers review and complete job application forms using their own candidate information. Optional AI assistance uses the provider they configure. [Chrome permission guidance](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions)
