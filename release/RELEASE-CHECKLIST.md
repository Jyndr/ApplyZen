# Chrome Web Store submission checklist

Jayendra Patel is the independent publisher of ApplyZen. The support and privacy address is [developer.jyndr.patel@gmail.com](mailto:developer.jyndr.patel@gmail.com). The intended project is [Jyndr/ApplyZen](https://github.com/Jyndr/ApplyZen).

## Before upload

- [x] Remove the location suggestion dataset with unresolved source conditions from the current package. Manual location fields and existing saved locations are in scope for release. [Third-party notices](../THIRD_PARTY.md)
- [ ] Review the intended use, audience, and distribution against Gemini's API terms and Chrome Web Store Limited Use. ApplyZen's BYOK connection test does not verify the Gemini project's billing status. Resolve any incompatibility before certifying the dashboard disclosures. [Gemini API terms](https://ai.google.dev/gemini-api/terms) · [Chrome Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use)
- [ ] After publisher authorization, host the policy from `main` and `/docs` in `Jyndr/ApplyZen`. Confirm the HTTPS page is public before putting the URL in the dashboard. [GitHub Pages instructions](PRIVACY_POLICY.md) · [Expected privacy policy URL](https://jyndr.github.io/ApplyZen/privacy-policy.html)
- [ ] Review the source and history to be published to the intended repository. The current checkout's history contains earlier location data and fixtures with the publisher's name. [Historical fixture review](HISTORICAL-FIXTURE-REVIEW.md)
- [ ] Review the remaining test failures and unverified provider behavior before choosing distribution settings. Confirm the developer account and use the listing, screenshot, and review notes. [Release report](PRODUCTION-BUILD-REPORT.md) · [Listing](CHROME_WEB_STORE_LISTING.md)
- [ ] After publisher confirmation, upload the [production ZIP](artifacts/ApplyZen-1.0.0-chrome-web-store.zip), check dashboard validation, and request review. [ZIP requirements](https://developer.chrome.com/docs/webstore/prepare) · [Chrome publishing instructions](https://developer.chrome.com/docs/webstore/publish)

## Permission justifications

| Manifest permission | Purpose |
| --- | --- |
| `storage` | Saves the candidate profile, settings, provider key, history, and remembered answers in the current browser profile. Temporary tab and review state uses session storage. |
| `sidePanel` | Displays questions, answers, and review controls alongside the application. |
| `activeTab` | Provides temporary access to the active tab when the user clicks ApplyZen's toolbar icon. |
| `scripting` | Runs the packaged content script on an authorized tab to scan eligible fields, fill values, and verify form state. |
| Optional HTTP and HTTPS host patterns | Let users grant access to individual application sites or the configured HTTPS AI endpoint as needed. The package declares zero required host permissions. |

## Privacy practices

**Single purpose** · Help people fill and review supported job application forms using their own information.

**Remote code** · Select the option for no remote code. The extension bundles its executable scripts and PDF worker. It treats provider responses as data.

| Data category | Disclose how ApplyZen handles it |
| --- | --- |
| Personally identifiable information | Local profile and document details such as names and contact information. Extracted text and relevant excerpts can be sent to the configured AI provider with the controls described in the policy. |
| Authentication information | User-supplied AI API key stored locally in trusted extension contexts and sent to authenticate to that provider. |
| Location | Country, state, city, postal code, and street details entered or reviewed by the candidate. |
| Financial information | User-supplied employment compensation information can appear in candidate data or application answers. |
| Personal communications | Candidate-authored material such as cover letters or application responses can be processed and stored as part of the application workflow. |
| Web history, user activity, and website content | Application URLs and titles, page transitions, visible questions and answers, edits, autofill results, and submission evidence on application pages the user activates. |

Local records, original files, exports, and external transfers are described in the [privacy policy](../docs/privacy-policy.html). Model discovery and connection tests contact the selected provider. Resume interpretation can send extracted text. AI drafting for application pages requires separate sharing approval. OpenRouter's routing restriction can make some listed models unavailable for generation. [Chrome privacy practices](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [Chrome user data guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
