# ApplyZen 0.4.0 production build report

**Local verification date** · 25 December 2026

**Distribution** · Chrome Web Store ZIP for manual submission

| Item | Verified result |
| --- | --- |
| Release file | [ApplyZen-0.4.0-chrome-web-store.zip](ApplyZen-0.4.0-chrome-web-store.zip) |
| Build input to ZIP | Only the production files generated in `dist/` |
| Archive size | 2,023,233 bytes compressed, 14,367,156 bytes extracted |
| Archive inventory | 29 files. The manifest, HTML, worker, and content script are at the ZIP root. Includes all bundled JavaScript, CSS, six icons, PDF.js worker, location catalogue, and third-party notices. |
| SHA-256 | `68bbc880f985d77ec63e2913ab7934a0308bd6557d5cdc9a2f580abc97f59426` |
| Integrity | `unzip -t` passed. Every archived file matched its production counterpart byte-for-byte. |
| Manifest | Valid Manifest V3 JSON, extension and toolbar branding `ApplyZen`, version `0.4.0`, module worker, and local script and worker CSP. Declared pages and icons resolve to bundled files. |
| Chrome install | **Load unpacked** succeeded from the extracted archive in Google Chrome 159.0.8154.113 on macOS. Chrome showed the enabled ApplyZen card and registered its service worker. |

## Production changes

- Separated the developer diagnostics UI, extraction debug views, and recorded AI request metrics into `dist-diagnostics/`. The production interface still shows extraction warnings and lets users set their per-application AI batch limit.
- Removed redundant named provider host patterns. The four required permissions are `storage`, `sidePanel`, `activeTab`, and `scripting`. Optional HTTP and HTTPS patterns allow single-origin grants for application sites and the chosen provider. A fresh install started with zero granted origins.
- Included build-generated licenses for bundled libraries and the notices for the static location catalogue. Retained internal historical storage and messaging identifiers so existing unpacked profiles remain compatible.
- Verified the archive against a runtime file allowlist. It excludes the diagnostic build, project source, dependencies as separate directories, tests and results, development server, configuration templates, source maps, local browser databases, and candidate exports. The runtime scan found no known credential patterns or synthetic test-data markers. The installed package started with empty candidate storage.

## Verification

| Check | Result |
| --- | --- |
| Production build | `npm run build` passed. TypeScript, the workspace and worker, the standalone content script, and the 177,929-row location catalogue built successfully. Vite discarded two misplaced annotations in Zod and completed the build. |
| Unit and integration | `AP_MEASURE=1 npm test` passed 213 tests in 10 files. Includes extraction, retrieval, AI generation and validation, request and response fixtures, credential handling, and local data integrity. |
| Browser matrix | `GENERATED_FORMS=1 npx playwright test --workers=2 --reporter=list` passed all 213 tests in 3.6 minutes, with zero failures or skips. Includes 100 generated cases, temporary Chromium profiles, and selected Brave checks. |
| Production extraction | The packaged browser pipeline passed the PDF, DOCX, link, image-only PDF, and corrupt-input fixture. The exact ZIP also passed a fresh TXT import and candidate approval in stable Chrome. |
| BYOK and transport | Mocked Gemini, OpenAI, and OpenRouter paths were exercised. The stable Chrome package verified OpenAI setup with an actual single-origin grant, simulated model discovery and structured-output probe, encrypted local vault storage, and an unlocked credential in trusted session storage. |
| Restart | A full stable Chrome restart retained the installed extension, reviewed résumé and candidate profile, encrypted vault, and exact provider grant. The session credential was cleared. Unlocking the encrypted key succeeded. Playwright also covers browser and service-worker restart paths and local session isolation. |
| Autofill and learning | Browser fixtures verified native and custom control fills, page-side acceptance and edits, application history, confirmed-submission review, and approved-answer reuse. Submission fixtures use local simulated receipts. |
| Stress benchmark | The deterministic million-case benchmark passed with `BENCHMARK_CASES=1000000 npm run benchmark -- --testTimeout=30000`. |
| Runtime dependency audit | `npm audit --omit=dev` reported zero vulnerabilities. The full development dependency audit reported one low-severity esbuild advisory for its Windows development server. That server is outside the packaged extension. [esbuild advisory](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) |
| Live provider reachability | Unauthenticated HTTPS model-list requests reached OpenAI (401), Google Gemini (403), and OpenRouter (401). Authenticated live listing and generation remain unverified because provider keys were unavailable. Simulation results measure the integration and validation paths on synthetic fixtures. |

An earlier browser run surfaced two fixture expectations for a PDF link’s canonical URL and the former permission list. Both checks passed after correction in focused reruns and the final full suite. After the final suite, the production rebuild reproduced the ZIP checksum above.

Chrome Web Store review, the public privacy-policy URL, and live provider generation checks are separate publisher steps. The archive was prepared locally and kept for manual submission. [Release checklist](RELEASE-CHECKLIST.md) · [Installation](INSTALL.md) · [Official packaging guidance](https://developer.chrome.com/docs/webstore/prepare)
