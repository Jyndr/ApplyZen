# Testing ApplyZen

Use Node.js 24 and disposable browser profiles. Keep real candidate data, credentials, and live application submissions out of tests.

```sh
npm ci
npx playwright install chromium
npm run typecheck
npm test
npm run build
npm run build:diagnostics
GENERATED_FORMS=1 npx playwright test --workers=4 --reporter=line
```

Vitest exercises profile import and review, deterministic field resolution, answer memory, and simulated provider behavior. Playwright exercises the extension in browser profiles created for each fixture. Most tests use `dist/`. Diagnostics tests use `dist-diagnostics/`. `GENERATED_FORMS=1` adds 100 generated form cases. See the [regression ledger](docs/regression/cases.md) and [historical regression report](REGRESSION.md) for fixture coverage. The [release verification report](release/PRODUCTION-BUILD-REPORT.md) records current results.

## Test the packaged build

Requires `zip` and `unzip`. To exercise an upgrade from an earlier package, copy that ZIP outside the checkout before packaging and set `APPLYZEN_PREVIOUS_ZIP` to the saved path. Otherwise, the upgrade test seeds legacy data in the current build.

```sh
npm run package:release
export APPLYZEN_ZIP="$PWD/release/artifacts/ApplyZen-1.0.0-chrome-web-store.zip"
for target in chromium chrome brave
do
  APPLYZEN_BROWSER="$target" npx playwright test tests/browser/release.spec.ts --reporter=line
done
```

The ZIP tests load its extracted, unmodified manifest, invoke toolbar activation, and exercise import approval, saved files, storage, restart, learning, and an actual browser-owned side panel. Chrome and Brave require installed desktop browsers. The harness uses Brave's standard macOS installation path. Model interactions use simulated responses.

## Benchmarks

| Command | Scope |
| --- | --- |
| `npm run benchmark` | 10,000 seeded variations of 38 labels across ten synthetic profiles. |
| `npm run test:stress` | The same generator with one million cases. This overwrites the 10,000-case report. |
| `npm run benchmark:curated` | Planner checks for the materialized subset of the 500 curated scenario IDs. The browser matrix checks additional scenarios. |
| `AP_MEASURE=1 npm test` | Unit tests with additional scripted answer measurements under the ignored `benchmark-results/` directory. |

Automated fixtures measure behavior on known inputs. Live model quality, account availability and billing, representative resume extraction, and general ATS compatibility need separate verification.

## Debug a local failure

Use `npm run mock` for the practice form. Inspect the panel, the service worker from `chrome://extensions`, or the content script in the fixture tab. In `dist-diagnostics/`, turn on **Developer mode** in ApplyZen Settings for sanitized diagnostics. Redact traces and screenshots before sharing them. For fill and upload issues, confirm the site retained the intended value or accepted the actual file.
