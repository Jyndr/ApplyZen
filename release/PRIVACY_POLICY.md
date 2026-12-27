# ApplyZen privacy policy

ApplyZen 1.0.0 · Updated 27 December 2026

ApplyZen helps you review and complete job applications. It has no ApplyZen account server, advertising, telemetry service or data broker integration. It uses information from browser APIs for application assistance, local history and the features you choose. It does not sell your information or use it for advertising.

## What stays on your device

ApplyZen stores the following in the current browser profile, without browser sync or password-based encryption.

- Your candidate profile, education, skills, experience, preferences, notes, project reports, document text, source references, cached interpretations and approved reusable answers.
- Settings, local usage counters, application history and up to 50 application sessions. Session records can include page addresses, questions, drafts, filled answers, validation results and submission evidence. Skipping learning keeps answers out of reusable memory. It does not delete application history.
- Your selected provider, model and API key. The key is saved in local extension storage so it can work across restarts. Access to local and session storage is restricted to trusted extension contexts. The service worker uses the key to authenticate directly to the selected provider. The extension excludes the saved key from messages to websites and content scripts, diagnostic output and profile exports. Older encrypted keys require the previous password once for migration.
- Original PDF, DOCX or TXT files in IndexedDB. The extension keeps these separately so you can download or attach the original file.

Temporary tab and review information is held in memory and browser session storage. Closing the panel can discard unsaved edits. Someone with access to your browser profile or device may be able to read stored information, including the provider key. Keep downloaded files and profile exports private.

## What the application website receives

When you activate ApplyZen on a tab, it reads visible questions, options, form values, instructions, job information and page changes needed for assistance, progress and submission detection. It uses the storage, sidePanel, activeTab and scripting permissions. It may ask for optional access to a particular website or AI provider origin. There are no required host permissions at install time.

Automatic filling can place reviewed details, approved answers, validated AI drafts or a compatible original résumé into the site. The site can read, save or upload that information immediately, even before final submission. Activate ApplyZen only on sites you trust. You can stop the scan or turn off automatic filling. ApplyZen leaves passwords, verification challenges, consent decisions and final submission to you. Review all answers and attachments before submitting.

## What an AI provider receives

First-time setup requires a provider and your own API key. The extension contacts Google Gemini (generativelanguage.googleapis.com), OpenAI (api.openai.com) or OpenRouter (openrouter.ai) over HTTPS for model discovery, connection testing and requested assistance. OpenRouter may route requests to another model provider. The provider's data use, retention, regional availability, quotas and billing terms apply. A free tier can have different data-use terms from a paid tier.

Choosing a new résumé for interpretation authorizes sending up to 10,000 characters of extracted text to your configured provider. The original binary is kept out of this request. The extension attempts to redact common email, phone, payment card and ID patterns. Names, work history and other identifying text can remain. Review your document before choosing it. A matching local interpretation can be reused. Reviewing a saved extraction locally does not initiate a new interpretation request.

Application assistance requires separate page-sharing permission for the chosen provider. Eligible requests may contain question text, options, constraints, job or company context, selected website answers and relevant excerpts from your profile, approved answers, projects or résumé. A selected older résumé may be interpreted first if it has no cached result. The extension filters recognized sensitive fields and instruction-like content. Automated filters can miss personal information in free text or website content. Provider requests go directly from the extension worker to the provider. ApplyZen has no intermediary server.

## Your controls

Use Settings to manage the key, sharing and automatic filling. You can revoke site permissions through the browser. Removing a key does not cancel a provider account or revoke the key with its issuer.

Under **Settings → Data & privacy**, **Export profile JSON** downloads candidate data, including document text, saved answers and local application history. It excludes the saved provider credential and original file bytes. Download originals separately from **Resumes**. Use **Delete all data** to erase local ApplyZen records and originals. This does not remove downloads, website submissions, provider records or browser permission grants.

## Contact

For privacy or support inquiries, contact [PUBLISHER_CONTACT_EMAIL].
