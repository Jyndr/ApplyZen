# Chrome Web Store submission checklist

ApplyZen 1.0.0 beta. Publisher review and confirmation are required before public distribution. See the [release report](PRODUCTION-BUILD-REPORT.md) for local verification and remaining issues.

## Before upload

- [ ] Confirm which open upstream source conditions apply to the bundled location names. Resolve any applicable attribution or redistribution gaps before distributing the ZIP. [Data and licensing notes](../THIRD_PARTY.md)
- [ ] Run bounded live connection and generation checks with authorized test keys and fictional data for Gemini, OpenAI, and OpenRouter. The automated release tests use simulated provider responses.
- [ ] Confirm the publisher's support address, replace `[PUBLISHER_CONTACT_EMAIL]`, and host the privacy policy at a public HTTPS URL. Disclose the local profile, files and history, the provider key, and optional AI transfers. Complete the data handling, Limited Use, and remote code declarations in the dashboard. [Privacy policy draft](PRIVACY_POLICY.md) · [Chrome privacy practices](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [User data policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
- [ ] Set up the verified Chrome Web Store developer account and review the listing, category, support information, icon, screenshots, and reviewer instructions. [Listing draft](CHROME_WEB_STORE_LISTING.md) · [Chrome listing guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
- [ ] After publisher confirmation, upload the [production ZIP](artifacts/ApplyZen-1.0.0-chrome-web-store.zip), check the dashboard validation and distribution settings, and request review. [ZIP requirements](https://developer.chrome.com/docs/webstore/prepare) · [Chrome publishing instructions](https://developer.chrome.com/docs/webstore/publish)

## Permission justifications

| Manifest permission | Purpose |
| --- | --- |
| `storage` | Keeps the candidate profile, settings, provider key, history, and remembered answers local. Keeps tab-session state in session storage. |
| `sidePanel` | Displays questions, answers, and review controls alongside the application. |
| `activeTab` | Provides temporary access to the active tab when the user clicks ApplyZen's toolbar icon. |
| `scripting` | Runs the packaged content script to scan eligible fields, fill values, and verify form state. |
| Optional HTTP and HTTPS host patterns | Let the user grant access to an individual application origin or the configured HTTPS AI endpoint. Install-time host access is empty. |

**Single purpose** · Help job seekers fill and review supported job application forms using their own information.
