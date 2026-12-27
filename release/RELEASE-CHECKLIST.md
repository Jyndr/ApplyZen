# ApplyZen 1.0.0 release checklist

**Publication on hold.** Review the [build report](PRODUCTION-BUILD-REPORT.md) for current results, the package digest and limitations. No public submission has been made.

## Local checks

- Build production and diagnostics separately. Run the unit suite, generated browser matrix, scripted benchmarks and million-case stress check.
- Keep a private copy of the previous ZIP before rebuilding. Run `npm run package:release` with Node 24 and Info-ZIP. The script checks paths, manifest, selected secret patterns, ZIP integrity and extracted bytes against `dist/`.
- Exercise the extracted ZIP on disposable profiles in each target browser using the [release test procedure](../TESTING.md). Confirm persistent keys after restart without a password, old-profile upgrade without reinstall, saved originals, review persistence, accepted website values and reuse.
- Review the [privacy policy draft](PRIVACY_POLICY.md), [listing](CHROME_WEB_STORE_LISTING.md) and [installation instructions](INSTALL.md). The persistent key is restricted to trusted extension contexts and has no password-based encryption.

## Publisher checks before requesting review

- [ ] Use an authorized Chrome Web Store developer account and complete its verification and account setup. [Chrome Web Store publishing instructions](https://developer.chrome.com/docs/webstore/publish)
- [ ] Complete one bounded live model-discovery and generation check per supported provider using approved test keys and fictional inputs. Local verification used simulated provider responses because live credentials were unavailable. Keep credentials in the extension’s BYOK inputs.
- [ ] Replace `[PUBLISHER_CONTACT_EMAIL]` with the publisher's verified support address. Publish the product’s privacy policy at a public URL and enter it under **Privacy practices**. Disclose local processing as well as optional transmission to the chosen provider. Cover candidate contact details, résumé and other imported content, application pages and user activity, local history and remembered answers, and the provider credential. Describe storage, deletion, export, encryption scope, provider handling, and how these uses satisfy Chrome Web Store Limited Use requirements. [Chrome Web Store privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [User data and Limited Use guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
- [ ] Complete the listing with accurate product copy, the 128 × 128 ApplyZen icon from the ZIP, and at least one screenshot. The [résumé review](screenshots/review.png) and [learning](screenshots/learning.png) PNGs use fictional inputs and are each 1280 × 800. Explain that first-run setup requires a user-supplied provider key, and provide review steps for the local workflow as well as optional AI. [Chrome Web Store listing guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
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
