# ApplyZen Chrome Web Store Listing Draft

## Basic listing metadata

- **Name:** `ApplyZen`
- **Version:** `1.0.0`
- **Category:** Productivity
- **Language:** English
- **Pricing:** Free (BYOK: users supply their own AI API key if using AI features; providers may charge)

## Single-purpose statement

> ApplyZen helps job seekers review and complete job application forms using their own browser-local candidate profile and optional user-supplied AI assistance.

## Short summary (≤ 132 characters)

> Review and autofill job applications using a local profile, saved résumés, and optional bring-your-own-key AI assistance.

## Detailed description

ApplyZen is a local-first browser side panel for completing and reviewing job applications while keeping you in control.

**What ApplyZen does**
- **Local-first autofill:** Fills verified profile details, structured facts, and approved reusable answers directly from browser-local storage before calling any AI service.
- **Simple AI provider setup (BYOK):** Connect Google Gemini, OpenAI, or OpenRouter with your own API key (one active provider at a time). Direct links open the official key page in a new tab, free-tier models are recommended and preselected by default whenever available (`gemini-3.5-flash-lite` on Gemini; `openrouter/free` or `$0` models on OpenRouter), and free vs paid options are clearly labeled (including OpenAI's lack of an ongoing free API tier, separate from ChatGPT). Enter your API key once—it stays saved in this browser profile across restarts with no recurring unlock password. ApplyZen does not charge for AI requests or include a built-in AI service.
- **Automatic validated AI filling (toggleable):** By default, safe, validated, non-sensitive, non-conflicting answers—evidence-backed or general technical knowledge—are written to eligible empty fields and verified on the page. Review them under **Completed fields** with `Filled ✓`, `AI-generated · Review`, collapsed supporting evidence, **Edit on website**, **Undo autofill**, and **Regenerate**. Turn **Automatically fill AI answers** off in Settings to approve every draft before filling.
- **Compatible résumé attachment:** Keeps original PDF, DOCX, and TXT files in IndexedDB, attaches compatible versions when supported, distinguishes local attachment from website confirmation, and provides concise download/manual fallback for protected pickers.
- **Post-submission learning:** Never submits applications automatically. After a confirmed submission, choose **Yes, remember** to save selected new answers and return straight to the dashboard, or **Skip learning** to discard them. Auto-filled AI answers are never auto-learned as verified facts.

**Privacy & security**
- No ApplyZen backend, no analytics, no ads.
- Candidate profiles, history, original résumés, and your saved API key stay in this browser profile only (not synced across devices and not password-encrypted). API key storage is restricted to trusted extension contexts and keys are never exposed to webpages, logs, or exported JSON.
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
- **Screenshots:** Upload at least one `1280 × 800` or `640 × 400` PNG/JPEG showing ApplyZen with fictional data (recommended: onboarding/provider setup, active side panel with completed & manual fields, and post-submission learning review).
- **Privacy Policy URL:** Host `release/PRIVACY_POLICY.md` at a public HTTPS URL (replacing `[PUBLISHER_CONTACT_EMAIL]`).

## Reviewer test instructions

1. Load ApplyZen and open a practice form with fictional details (e.g., name, email, role, textarea).
2. Local workflow can be tested without an API key (Settings → Data & privacy works fully offline; profile details autofill locally when onboarding is completed).
3. Optional AI workflow requires supplying a valid Gemini, OpenAI, or OpenRouter API key, selecting a model, and granting data-sharing consent. ApplyZen never submits forms automatically.
