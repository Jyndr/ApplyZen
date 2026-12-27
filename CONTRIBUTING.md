# Contributing to ApplyZen

Bug reports, reproducible autofill failures, documentation fixes, and pull requests are welcome. Good starting points include form extraction, answer quality and retrieval, accessibility, browser compatibility, and synthetic regression fixtures.

## Issues

Include your browser and ApplyZen versions, the steps to reproduce, and what you expected to happen. For a form issue, describe the field label and type or share a small fictional reproduction. Use synthetic names, documents, and answers. Keep API keys, personal details, private URLs, and browser profiles out of issues, screenshots, fixtures, and commits.

## Pull requests

1. Fork the repository and make changes on a branch. Use Node.js 24 and run `npm ci`.
2. Prefer fixes that work across forms. Use standard labels, roles, attributes, and browser behavior before adding an adapter.
3. Verify the change with `npm run build`, `npm test`, and the relevant Playwright tests. Install Chromium with `npx playwright install chromium`. Use `npm run mock` to exercise the local practice form with fictional data.
4. Open a pull request describing the user-visible behavior, the checks you ran, and any remaining limitations. Use a regression fixture when existing coverage would miss the issue.

See the [testing guide](TESTING.md), [architecture notes](ARCHITECTURE.md), and [MIT license](LICENSE).
