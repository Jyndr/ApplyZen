# ApplyZen 1.0.0 beta release verification

**Status** · Packaged locally. Publication is pending the provider-terms review, privacy policy deployment, and publisher approval.

## Package

[ApplyZen-1.0.0-chrome-web-store.zip](artifacts/ApplyZen-1.0.0-chrome-web-store.zip) contains 24 files and is 896,682 bytes.

```text
SHA-256  06dabada4bf2d0a80a573e2886e6e4b90c2a926b250d02d85c6777dd3fc42808
```

The Manifest V3 ZIP identifies version `1.0.0` with display version `1.0.0 beta`. It includes the extension code, icons, MIT license, and bundled library notices. ZIP integrity, the path allowlist, and exact extracted bytes were verified against `dist/`. The retired catalog, source maps, diagnostics, and test fixtures are absent from the package. Required permissions are `storage`, `sidePanel`, `activeTab`, and `scripting`. Optional HTTP and HTTPS access is requested by origin.

## Verification

| Check | Result |
| --- | --- |
| Production build and ZIP | `npm run package:release` passed, including TypeScript and both production builds. Rollup removed two misplaced Zod annotations. |
| Diagnostics build | `npm run build:diagnostics` passed with the same nonfatal warnings. |
| Unit and integration | `npm test` passed 246/246 tests across 13 files. |
| Chromium suite with generated forms | 264 passed, 2 failed, 0 skipped in 3.6 minutes. The Gemini default-selection test passed. The release cases passed on the final ZIP, including the in-place upgrade from the previous package. |
| Live provider verification | Unverified for Gemini, OpenAI, and OpenRouter. Automated provider tests use simulated responses. |
| Website and browser coverage | Browser checks use controlled application fixtures. Live ATS coverage and representative resume extraction accuracy remain unverified. |
| Release documentation | Local links and static GitHub Pages files checked. The GitHub remote continues to point to `Jyndr/Project`. The intended destination is `Jyndr/ApplyZen`. |

## Browser failures

- `tests/browser/browser.spec.ts` · **Structured onboarding, local geography, chips, preferences and restart persistence** timed out at 60 seconds. It still waits for a city suggestion button from the catalog that was intentionally removed.
- `tests/browser/application.spec.ts` · **One-click activation, compact header and profile round-trip** timed out at 60 seconds. The timeout did not identify a failing assertion. This test does not establish that manual location saving passed.

Both tests ran with their existing assertions. Their failures remain in the release record.

## Approved beta behavior

- Gemini again preselects the first available lightweight recommendation. The default is based on the model rather than the wording of its billing notice. Existing model choices, all three providers, and BYOK handling are preserved.
- OpenRouter requests still require structured output and exclude endpoints classified as collecting user data. Model discovery can list a model that has no eligible endpoint at generation time. Live availability and compatibility with this restriction are unverified. [OpenRouter routing documentation](https://openrouter.ai/docs/guides/routing/provider-selection#requiring-providers-to-comply-with-data-policies)
- Location suggestions were removed because the bundled data had unresolved redistribution conditions. Location fields still accept manual values. Existing saved locations remain eligible for autofill on supported forms. The previous location-suggestion test still expects the removed behavior. [Third-party notices](../THIRD_PARTY.md)
- Field detection, context, retrieval, AI drafts, and upload verification remain limited to supported use cases and require user review before submission.

## Remaining publication checks

- **Gemini terms and Chrome Limited Use.** A user-supplied API key does not establish the Google project's billing status. Google describes different unpaid and paid data handling, restrictions on intended use and audience, and regional requirements. Existing resume redaction can leave names and work history in text. Confirm the intended use, audience, distribution, and permitted provider configuration before certifying the dashboard. [Gemini API terms](https://ai.google.dev/gemini-api/terms) · [Chrome Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use)
- **Public policy and Store publisher approval.** The policy is prepared at `docs/privacy-policy.html`. Verify its planned GitHub Pages URL and complete the Store declarations after authorization. [Policy and hosting guide](PRIVACY_POLICY.md) · [Store checklist](RELEASE-CHECKLIST.md)
- **Public source history.** Earlier reachable commits contain the retired location dataset and publisher-name examples. Review what will be published in the intended repository. [Historical fixture review](HISTORICAL-FIXTURE-REVIEW.md)
