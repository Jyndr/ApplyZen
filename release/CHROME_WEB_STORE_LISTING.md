# ApplyZen Chrome Web Store Listing Draft

## Basic listing metadata

- **Name:** `ApplyZen`
- **Version:** `1.0.0`
- **Category:** Productivity
- **Language:** English
- **Pricing:** The extension is free. First-run setup requires your own API key. Provider charges may apply.

## Single-purpose statement

> ApplyZen helps job seekers review and complete job application forms using their own browser-local candidate profile and a provider they configure.

## Short summary (≤ 132 characters)

> Review and autofill job applications using a local profile, saved résumés, and your own AI provider key.

## Detailed description

ApplyZen is a local-first browser side panel for completing and reviewing job applications while keeping you in control.

**What ApplyZen does**
- **Local-first autofill:** Fills verified profile details, structured facts, and approved reusable answers directly from browser-local storage before requesting AI help on application questions.
- **Simple AI provider setup (BYOK):** First-time setup requires Google Gemini, OpenAI, or OpenRouter with your own API key (one active provider at a time). Direct links open the official key page in a new tab, free-tier models are recommended and preselected by default whenever available (`gemini-3.5-flash-lite` on Gemini; `openrouter/free` or `$0` models on OpenRouter), and free vs paid options are clearly labeled (including OpenAI's lack of an ongoing free API tier, separate from ChatGPT). Enter your API key once—it stays saved in this browser profile across restarts with no recurring unlock password. ApplyZen does not charge for AI requests or include a built-in AI service.
- **Automatic validated AI filling (toggleable):** By default, safe, validated, non-sensitive, non-conflicting answers—evidence-backed or general technical knowledge—are written to eligible empty fields and verified on the page. Review them under **Completed fields** with `Filled ✓`, `AI-generated · Review`, collapsed supporting evidence, **Edit on website**, **Undo autofill**, and **Regenerate**. Turn **Automatically fill AI answers** off in Settings to approve every draft before filling.
- **Compatible résumé attachment:** Keeps original PDF, DOCX, and TXT files in IndexedDB, attaches compatible versions when supported, distinguishes local attachment from website confirmation, and provides concise download/manual fallback for protected pickers.
- **Post-submission learning:** Never submits applications automatically. After a confirmed submission, choose **Yes, remember** to save selected new answers and return straight to the dashboard, or **Skip learning** to discard them. Auto-filled AI answers are never auto-learned as verified facts.

**Privacy & security**
- No ApplyZen backend, no analytics, no ads.
- Local records and keys persist in the browser profile without password encryption or sync. Your key authenticates requests to the provider. Choosing a résumé sends minimized text for interpretation. Page sharing separately authorizes relevant questions, job context and evidence. Websites can read filled values and attachments before submission.
- Optional per-origin host permissions keep browsing private until you activate ApplyZen on a tab.
- Export your JSON data or delete all local data at any time.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `storage` | Store the candidate profile, settings, approved answers, history, and your saved API key locally (trusted extension contexts only, never synced). Hold temporary tab/session state in session storage. |
| `sidePanel` | Display the ApplyZen workspace, detected questions, review controls, and settings alongside the active application tab. |
| `activeTab` | Grant temporary access to the active tab only when the user clicks the ApplyZen toolbar icon. |
| `scripting` | Inject the packaged `content.js` script into the authorized tab to detect form fields, fill verified/validated values, and confirm DOM state. |
| `optional_host_permissions` (`http://*/*`, `https://*/*`) | Request access at runtime only for a specific application origin or the selected AI provider endpoint (`generativelanguage.googleapis.com`, `api.openai.com`, or `openrouter.ai`). Zero host access is granted on install. |

## Assets required before publishing

- **Icon:** `public/icons/applyzen-128.png` (128 × 128 PNG, already included in the ZIP).
- The [résumé review](screenshots/review.png) and [post-submission learning](screenshots/learning.png) screenshots are 1280 × 800 captures of the packaged Chrome workspace with fictional data. Upload the PNGs separately from the ZIP.
- **Privacy Policy URL:** Host `release/PRIVACY_POLICY.md` at a public HTTPS URL (replacing `[PUBLISHER_CONTACT_EMAIL]`).

## Reviewer test instructions

1. Load ApplyZen and open a practice form with fictional details (e.g., name, email, role, textarea).
2. Complete first-run setup with a test key and model. Connection testing uses provider quota. Use fictional information and skip résumé import to enter a profile manually, or choose a synthetic document and review the selected extracted facts.
3. Activate the extension on a practice application. Verify local filling with page sharing off. With separate permission, review an AI draft. Submit only on a controlled fixture and check learning and reuse. ApplyZen never submits automatically.
