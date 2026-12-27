# ApplyZen 1.0.0 beta verification

**Status:** Local release candidate. Public distribution is pending the location-data review, publisher privacy and support information, and authorization.

## Package

[ApplyZen-1.0.0-chrome-web-store.zip](artifacts/ApplyZen-1.0.0-chrome-web-store.zip) contains 31 files and is 2,052,914 bytes.

```text
SHA-256  0cc285b9bf3194ffbd0bd3d16ad646fb6a49d9666f8690cff093a3e6d75ae647
```

The archive has an MV3 manifest at the root, version `1.0.0`, and display version `1.0.0 beta`. It requests `storage`, `sidePanel`, `activeTab`, and `scripting`. HTTP and HTTPS origin patterns are optional and requested by origin at runtime. There are no install-time host grants or manifest-injected content scripts. Extension scripts and workers are bundled locally. The packager verified the ZIP member allowlist, integrity, and extracted bytes against `dist/`. The ZIP includes the MIT project license, library license texts, and geographic data notices. Source maps, developer diagnostics, test files, and candidate exports were excluded by the package checks.

## Verification

| Check | Result |
| --- | --- |
| Clean package install | `npm ci --offline --no-audit --no-fund` installed 235 packages from the final lockfile in a temporary directory. |
| Production build and ZIP | `npm run package:release` passed with Node.js 24.6.0. Both Vite builds completed. Rollup removed two misplaced Zod annotations. |
| Diagnostics build | `npm run build:diagnostics` passed with the same nonfatal warnings. |
| Type and formatting checks | Production and strict checks over the test files, package script, and build configuration passed. `git diff --check` passed. The repository has no separate linter. |
| Unit and integration | `npm test` and `AP_MEASURE=1 npm test` each passed 246 tests across 13 files. |
| Full Playwright suite | 266/266 passed in 4.2m with the generated forms enabled. The release suite used the final ZIP, including the upgrade from the previous package. |
| Installed Chrome 159.0.8154.113 | 11/11 passed. Nine tests used the exact ZIP. Two more checked first-run provider setup and website isolation using the fixture harness. |
| Installed Brave 157.1.99.57 | 9/9 passed on the exact ZIP. |
| Screenshot capture | Two Chrome scenarios reran successfully with synthetic candidate data. The profile-review screenshot reflects the current confirmation dialog. |
| Synthetic stress benchmark | The million-case classification test passed. Its oracle recorded 975,124 correct classifications and zero automatic proposals where it expected no field. The remaining four tests in that file were filtered out for the stress run. |
| Dependency audit | Updated the development dependency esbuild from 0.27.7 to 0.28.2. The follow-up `npm audit` returned zero known advisories for the lockfile. |

The first browser attempt was interrupted after the sandbox denied loopback listeners and browser launch. The first unrestricted run passed 265/266. Its upgrade test timed out looking for the current confirmation label while the previous ZIP was still loaded. The fixture now recognizes the previous and current labels, and uses the actual old ZIP to check persisted profile data, original file bytes, credentials, and history after an in-place update. An extra strict type check also found one fixture read that needed the shared storage type. The corrected type check passed.

## Privacy and repository checks

- The application uses deterministic local profile data and approved memory before requesting page AI assistance. The browser checks exercise rejected provider responses, recoverable local resume review, and site-to-worker credential isolation. Provider responses and keys were simulated.
- The key persists in trusted extension storage on the current browser profile without password-based encryption. It is excluded from profile export. Model discovery and validation contact the configured provider. Resume interpretation can transmit extracted text, and application assistance requires separate page-sharing permission. Sites can read filled values and attached files before submission. See the [privacy policy draft](PRIVACY_POLICY.md).
- A credential-pattern scan covered the release working tree, reachable Git blobs, and three historical ZIPs. The matches reviewed were synthetic test values. No candidate documents, profile exports, or private browser profiles were found by the file-name review. The current fixtures replace a name that matched the publisher. Prior versions of those fixtures are still in Git history. The MIT copyright notice uses the repository's recorded author.
- The bundled software notices were reviewed for MIT, BSD-2-Clause, Apache-2.0, and the MIT option for JSZip. The location lookup is a separately licensed, machine-readable ODbL database. The packaged notices cover attribution but flag missing edition dates and source redistribution conditions. Their applicability to the projected location names has not been fully verified. See the [third-party data notes](../THIRD_PARTY.md).

## Publication holds and known limitations

- **Location data redistribution:** Resolve the upstream notice conditions that apply to the exported names before distributing the ZIP publicly.
- **Privacy and listing:** Confirm the publisher contact, replace the placeholder, host the privacy policy, and complete the dashboard disclosures. Store-side validation and review have not been performed.
- **Live provider and site coverage:** Complete authorized checks with fictional data before public release. The fixture results cover provider plumbing, controlled forms, and synthetic resumes. They do not establish live model quality, extraction accuracy on representative resumes, or support for every application platform.
- **User review:** Check name order and other structured fields, AI drafts, option values, and attachments. Native submit controls remain website actions, even when labeled as navigation. Dynamic forms, protected uploaders, conditional steps, and previously saved answers may require manual handling.

Use the [Chrome Web Store submission checklist](RELEASE-CHECKLIST.md) after the publication holds are resolved.
