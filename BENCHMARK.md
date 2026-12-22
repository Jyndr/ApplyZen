# ApplyPilot Real-World Extraction Benchmark (v0.2.0)

> Date: 2026-12-22
> Engine: `src/universal-extract.ts` (universal, user-initiated, read-only, framework-independent — no supported-platform registry required)
> Primary browser: **Brave Browser** (`/Applications/Brave Browser.app`)
> Secondary browser: **Chromium** (Playwright)
> Safety: Read-only `applypilot:start-scan` only. Zero values filled, zero forms submitted, zero CAPTCHAs or Turnstiles bypassed or solved.
> Harness note: The benchmark script copied `dist/` to a temporary directory and added `host_permissions` **only in that temporary copy** to simulate post-toolbar-click `activeTab` authorization. The repository's `public/manifest.json` and production `dist/manifest.json` keep strictly `activeTab`, `scripting`, `storage`, `sidePanel`, and `optional_host_permissions`.

---

## 1. Summary Metrics (13 Live Public Forms — Brave Primary)

| Metric | Value | Notes |
|---|---:|---|
| Live reachable public forms tested | **13** | 7 distinct platforms/frameworks (`Webflow`, `Greenhouse`, `Ashby`, `Lever`, `Tally`, pure HTML, React Bootstrap/DatePicker, legacy table HTML) |
| Total accessible non-sensitive logical questions (ground truth) | **184** | Inactive off-slide controls (`aria-hidden="true"`), disabled controls, and sensitive fields excluded |
| Total extracted questions | **185** | 1 split checkbox (`Custom` separated from `Pronouns` on `lever-zoox`) |
| Control discovery precision | **99.5%** (`184 / 185`) | Measures whether each extracted card corresponds to a distinct logical rendered control |
| Control discovery recall | **100.0%** (`184 / 184`) | Measures rendered, visible, accessible non-sensitive controls on the scanned step |
| Clean label precision | **93.0%** (`172 / 185`) | Excludes 12 imperfect/weak/split labels itemized honestly in Section 2 |
| Clean label recall | **93.5%** (`172 / 184`) | Exact semantic label match without generic `"Attach"`, sidebar bleed, humanized ID, or split group |
| Unresolved controls (`certainty: 'unresolved'`) | **0** | Across all 13 forms in both Brave and Chromium |
| Sensitive controls excluded | **46** | Includes reCAPTCHA/hCaptcha/Turnstile hidden fields, password/hidden inputs, and all 12 payment/CVV/SSN/DL fields on RoboForm (zero values leaked) |
| Scan duration (Brave) | **4.6 – 14.7 ms** | Median **~9.5 ms** |
| Scan duration (Chromium) | **3.7 – 13.7 ms** | Median **~8.2 ms** |

> [!NOTE]
> **These numbers apply strictly to the 13 reachable single-step views below.** They do **not** represent universal compatibility across all websites, 100% label accuracy, lazy-loaded option completeness, or multi-step/login-gated portals. Target expansion toward 50–100 verified forms remains open.

---

## 2. Per-Form Manually Audited Results (Brave Primary)

| # | Form ID | Platform / Framework | URL (live read-only snapshot) | GT Qs | Extracted | Imperfect / Split | Unresolved | Sensitive Excl. | Brave (ms) | Chromium (ms) | Options / Required Accuracy & Limitations |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | `webflow-cognivance` | Webflow (Custom) | `https://www.cognivance.com/application-form` | 6 | 6 | 0 | 0 | 1 | 4.6 | 3.7 | `Position Applied For` (`6` options, `req: unknown`); other 5 required flags accurate. Slide 2 (`Resume *`, `Cover Letter`) is `aria-hidden="true"` until `Next`. Cloudflare Turnstile ignored. |
| 2 | `greenhouse-figma` | Greenhouse | `https://job-boards.greenhouse.io/figma/jobs/6118332004?gh_jid=6118332004` | 19 | 19 | 1 | 0 | 1 | 12.2 | 10.3 | Required flags propagated from hidden React-Select validation inputs. **Imperfect**: `Q7` labeled `"Attach"` (not `"Resume/CV"`; `"Resume/CV"` kept in separate `textCandidates`). React-Select options (`opts: 0`) are lazy-loaded only on click. `reCAPTCHA` + Google Picker iframes reported inaccessible. |
| 3 | `greenhouse-anthropic` | Greenhouse | `https://job-boards.greenhouse.io/anthropic/jobs/5183044008` | 7 | 7 | 1 | 0 | 1 | 7.9 | 9.5 | **Imperfect**: `Q6` labeled `"Attach"`. `Country` / `Phone` `req: unknown`. Lazy React-Select `opts: 0`. `reCAPTCHA` + Google Picker iframes reported inaccessible. |
| 4 | `greenhouse-twitch` | Greenhouse | `https://job-boards.greenhouse.io/twitch/jobs/8886748002` | 36 | 36 | 4 | 0 | 1 | 11.9 | 13.7 | Checkbox group (`Q19`, `6` options) + required flags accurate. **Imperfect**: `Q7`/`Q8` labeled `"Attach"`, `Q22` fell back to `"question 38784354002"`, `Q29` labeled `"Select..."`. Lazy React-Select `opts: 0`. |
| 5 | `ashby-supabase` | Ashby | `https://jobs.ashbyhq.com/supabase/3b5d54ca-741b-45ac-bd3f-31605a0d3541/application` | 15 | 15 | 1 | 0 | 1 | 6.8 | 7.5 | All 3 Yes/No `aria-pressed` toggle-button groups extracted (`opts: 2` each), required status `unknown` on toggle groups. **Imperfect**: `Q1` top resume-autofill dropzone captured sidebar metadata text instead of `"Autofill from resume"`. `reCAPTCHA` iframe reported inaccessible. |
| 6 | `ashby-linear` | Ashby | `https://jobs.ashbyhq.com/linear/6dd5500a-4bd4-4f57-ba09-7b07acefecf4/application` | 10 | 10 | 1 | 0 | 1 | 8.1 | 7.9 | Yes/No toggle-button group (`5+ years SaaS`) extracted (`opts: 2`). **Imperfect**: `Q1` top autofill dropzone captured sidebar metadata text. 3 extra visible prompt lines retained separately in `textCandidates`. |
| 7 | `lever-zoox` | Lever | `https://jobs.lever.co/zoox/7339161e-38c3-4102-b76f-afe2f917dc5f/apply` | 12 | 13 | 1 | 0 | 11 | 6.3 | 8.2 | `Resume/CV`, `Full name`, `Email`, `Phone` required flags fixed (`✱` U+2731). `Gender` (`4`), `Race` (`9`), `Veteran` (`4`) option counts accurate. **Split**: `Pronouns` grouped (`10` options), `Custom` checkbox separated (`name` differs). `hCaptcha` excluded (`sens: 11`). |
| 8 | `lever-gopuff` | Lever | `https://jobs.lever.co/gopuff/8ba7e681-42c2-46c4-9981-3ef3c1c3fb5c/apply` | 26 | 26 | 0 | 0 | 16 | 14.7 | 12.1 | `State` (`77` options), `Country` (`250` options), 6 required Yes/No radios, age range (`8`), race checkboxes (`8`), veteran/disability (`3`). Minor verbose bleed on `Q21` (`"Select all that apply"` duplicated) and `Q26` (inline disability description). `hCaptcha` excluded (`sens: 16`). |
| 9 | `tally-template` | Tally | `https://tally.so/r/3qDpEY` | 1 | 1 | 0 | 0 | 0 | 8.1 | 7.8 | Step 1 only (`"Wanna play a game?"`, `2` options). Multi-step subsequent questions unavailable until rendered. |
| 10 | `httpbin-html` | Pure HTML (Unknown) | `https://httpbin.org/forms/post` | 7 | 7 | 0 | 0 | 0 | 6.9 | 6.0 | Clean extraction of `<fieldset><legend>` radio (`3` options) & checkbox-group (`4` options), text, tel, email, time, textarea. |
| 11 | `eviltester-html` | Table HTML (Unknown) | `https://testpages.eviltester.com/pages/forms/html-form/` | 7 | 7 | 0 | 0 | 2 | 13.9 | 13.9 | Inline `<td>` text labels resolved (`Username`, `TextArea Comment`, `Filename`, `Checkbox Items`, `Radio Items`, `Multiple Select Values`, `Dropdown`). Password + hidden input excluded (`sens: 2`). **Limitation**: checkbox/radio option strings used `value` attributes (`cb1..cb3`, `rd1..rd3`) because text sits outside `<label>`. |
| 12 | `roboform-messy` | Legacy HTML (Unknown) | `https://www.roboform.com/filling-test-all-fields` | 27 | 27 | 1 | 0 | 12 | 10.4 | 8.9 | **All 12** Credit Card / CVV / Expiration / Issuing Bank / Card Phone / SSN / Driver License fields excluded via post-label privacy check (`sens: 12`). `Date Of Birth` Month/Day/Year grouped into `1 composite-date` (`3` subfields). **Imperfect**: composite label generalized to `"Date"`. |
| 13 | `demoqa-react` | React Form (Unknown) | `https://demoqa.com/automation-practice-form` | 11 | 11 | 2 | 0 | 0 | 11.1 | 6.7 | `Date of Birth` resolved cleanly via depth-5 ancestor walk; `Hobbies` grouped (`3` options); `Gender` (`3` options). **Imperfect**: `Q7 "subjects Input"` and `Q8 "hobbies Wrapper"` fell back to humanized IDs. `City` select disabled until `State` chosen; `Select State` lazy React-Select (`opts: 0`). |

---

## 3. Defects Found & Fixed During Live Benchmarking

Running against live Brave/Chromium forms caught and drove 8 **universal** fixes in `src/universal-extract.ts` (zero domain-specific gates):

1. **React-Select hidden validation dummy inputs** (`aria-hidden="true"` + `tabindex="-1"` sibling of `[role="combobox"]`) previously created duplicate inputs and `"Unresolved field"` ghosts on Greenhouse; excluded while propagating `required` to the paired combobox.
2. **ARIA toggle-button groups** (`[role="group"]` containing 2–8 `<button aria-pressed>`, even when paired with hidden form-library inputs) now extract as logical `radio` questions with their option buttons (promoted all 3 Supabase and 1 Linear Yes/No questions out of `textCandidates`).
3. **Wrapping `<label>` noise stripping & Unicode required marker (`✱` U+2731)** cleaned Lever `Resume/CV`, `Current location`, and required flags without reading hidden upload-error spans.
4. **Non-`<fieldset>` checkbox groups** (shared `name` within a form, or wrapper rows containing ≥2 checkboxes and no other inputs) grouped Lever `Pronouns`, EvilTester `Checkbox Items`, and DemoQA `Hobbies` cleanly.
5. **Inline leading text nodes** inside `<td>`/`<p>`/`<div>` (e.g., `Username:<br><input>`) and before checkboxes resolved EvilTester table labels cleanly.
6. **Ancestor sibling walk depth** expanded from 3 to 5 (still stopping if `ownControlCount(parent) > 1`), resolving React wrapper hierarchies like DemoQA `Date of Birth`.
7. **Post-label privacy re-check** now runs `SENSITIVE_NAME_RE` on consolidated label text (expanded to cover `card verification code`, `credit card type`, `card expiration`, `card issuing bank`, `social security`, `driver license`), excluding all 12 sensitive fields on RoboForm even with obfuscated `name`/`id` attributes.
8. **Composite date `<select>` grouping** detects adjacent Month/Day/Year `<select>` options sharing a date label.

---

## 4. Unavailable, Closed, or Unverified Portals (Reproducible Manual Steps)

| Portal | Status | Reason |
|---|---|---|
| Zoho Recruit (`sparkplusacademia.zohorecruit.in/.../250632000000423162`) | Previously live-measured (18 main / 34 tabular fields); **posting now closed** (`"This job posting is no longer available"`) | Earlier DOM findings remain covered by `zoho-recruit-e2e` in `tests/browser/compatibility.spec.ts` |
| Lever (`jobs.lever.co/shieldai`) | 0 open links on board | Replaced with `lever-zoox` and `lever-gopuff` |
| Jotform (`form.jotform.com/211424318342041`) | `"Form is missing"` | No live public Jotform URL included yet |
| Google Forms (`docs.google.com/forms`), Microsoft Forms, Typeform | Offline fixture tested for Google Forms (`google-forms-e2e`); **live public URLs not yet benchmarked** | Search results did not expose stable public form URLs; org M365 forms require sign-in |
| Workday, LinkedIn Easy Apply, Wellfound, Internshala, Naukri | **Unverified live** | Account/login walls and anti-automation terms; never bypassed |

### Reproducing the Automated Benchmark
```bash
npm run build
node /Users/jatin/.gemini/antigravity/brain/68311a47-d0af-4d3c-843b-122f67f28b84/scratch/benchmark_real_forms.mjs --browser=brave
node /Users/jatin/.gemini/antigravity/brain/68311a47-d0af-4d3c-843b-122f67f28b84/scratch/benchmark_real_forms.mjs --browser=chromium
```

### Manual Testing Procedure (for Login-Gated Portals & Expanding Toward 50–100 Forms)
1. Load the unmodified `dist/` folder in **Brave** (`brave://extensions` → Developer mode → Load unpacked) or **Chrome** (`chrome://extensions`).
2. Browse normally and confirm ApplyPilot injects **no** popup, **no** badge, and **no** content script.
3. Open a target job application form (e.g., Google Forms, Microsoft Forms, Typeform, Workday, LinkedIn, Wellfound, Internshala, Naukri, or an unknown startup career page).
4. Click the **ApplyPilot** toolbar icon to open the Side Panel and grant temporary `activeTab` access for that tab, then click **Start Scan**. (If Chrome/Brave requires explicit site access, use the single-origin **Grant access to this site** button.)
5. Expand **Developer diagnostics** and record: frames scanned, native/custom counts, Shadow DOM roots, sensitive excluded count, strategies used, unresolved count, inaccessible components, and duration.
6. Manually count actual visible accessible questions on that step and compare against extracted cards (`TP`, `FP`, `FN`, imperfect labels, missing options, required mismatches). **Never submit a real application during testing.**
7. Click **Stop Scan** and verify the badge clears and newly revealed fields are no longer tracked.
