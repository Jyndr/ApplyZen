# ApplyZen Privacy Policy

**Effective date:** December 26, 2026  
**Product:** ApplyZen browser extension (Manifest V3, version `1.0.0`)

> **Publisher note:** Host this policy at a public HTTPS URL and replace `[PUBLISHER_CONTACT_EMAIL]` with your support email before submitting to the Chrome Web Store.

## Overview

ApplyZen helps job seekers complete and review job applications using their own browser-local profile and optional bring-your-own-key (BYOK) AI assistance. ApplyZen has **no developer-operated backend**, **no analytics or telemetry**, **no advertising**, and **does not sell or share user data with data brokers**.

## Data stored locally in your browser

All candidate data stays in your browser profile unless you choose to connect an external AI provider and consent to sharing:

- **Candidate profile and knowledge (`chrome.storage.local`):** contact details, education, work experience, projects, skills, achievements, links, preferences, notes, saved reusable answers, application session history, cached résumé interpretation records, local usage counters, and extension settings. **Stored unencrypted** within your browser profile.
- **Original résumés (`IndexedDB`, `applypilot-files/resumes`):** exact uploaded PDF, DOCX, or TXT files stored for selection, attachment, and download. **Stored unencrypted** within your browser profile.
- **Saved AI API key (`chrome.storage.local`):** stored persistently in this browser profile so you only enter it once. **Stored without password-based encryption** (not synced across devices). Access is restricted to trusted extension contexts (`TRUSTED_CONTEXTS`); keys are never exposed to webpages, content scripts, logs, error messages, or exported JSON. Older password-encrypted keys are migrated once using your previous password.
- **Temporary session state (`chrome.storage.session`):** active tab/step metadata and temporary review state. Cleared when the browser restarts.

Anyone with access to your browser profile or exported JSON files can read local browser storage. This storage model is convenient and does not provide the same protection against local device access as password-based encryption.

## Data sent to external AI providers (BYOK only)

AI features are optional and use **your own API key** for one provider you choose:

- **Google Gemini:** `https://generativelanguage.googleapis.com`
- **OpenAI:** `https://api.openai.com`
- **OpenRouter:** `https://openrouter.ai`

Requests are sent **directly from the extension's trusted service worker** to your selected provider only when you authorize them:

- **Résumé interpretation:** sends up to 10,000 characters of minimized extracted text (with common email, phone, card, and ID patterns redacted before sending).
- **Application question assistance:** requires your explicit data-sharing consent for the selected provider. Sends detected non-sensitive questions, options, instructions, job context, and only relevant retrieved evidence excerpts (up to 5 evidence entries and 2 prior approved answers per question). Standalone general technical questions omit candidate evidence and job context.
- **Never sent to AI providers:** passwords, OTP/verification codes, CAPTCHAs, government/tax IDs, payment details, protected demographics, legal consent fields, raw API keys, or unreviewed sensitive personal identifiers.

Your chosen provider's privacy policy, retention terms, and billing apply to requests sent with your key.

## Website access and permissions

- ApplyZen stays dormant until you click the toolbar icon or explicitly grant access to an origin.
- Permissions requested: `storage`, `sidePanel`, `activeTab`, `scripting`, and optional per-origin HTTP/HTTPS host access (requested only at runtime for a site or your selected AI provider).
- ApplyZen reads visible form controls on the authorized tab to detect questions, fill verified or validated values, and verify the resulting field state. It **never** submits applications automatically.

## Export and deletion

- **Export:** In **Settings → Data & privacy → Export profile JSON**, export `applyzen-data.json` containing candidate data, saved answers, and history (credentials and original résumé binaries are excluded; download originals separately in **Resumes**).
- **Delete:** Use **Delete all data** to permanently erase local ApplyZen data, stored résumés, saved answers, history, and API credentials from the browser profile. Previously downloaded files and data already sent to an external AI provider are unaffected.

## Chrome Web Store Limited Use

ApplyZen's use of information received from browser APIs adheres to the Chrome Web Store User Data Policy, including Limited Use requirements. Data is used solely to provide and improve the user-facing application-assistance features inside your browser.

## Contact

For privacy or support inquiries, contact `[PUBLISHER_CONTACT_EMAIL]`.
