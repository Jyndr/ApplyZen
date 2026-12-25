# Local geographic data

Location suggestions are generated from `@countrystatecity/countries` 3.0.2, sourced from https://github.com/dr5hn/countrystatecity-npm and the Countries States Cities Database. Contains information made available under the Open Database License (ODbL) v1.0: https://opendatacommons.org/licenses/odbl/1-0/.

The derived country/state/city index is distributed as machine-readable `public/locations.json` and `dist/locations.json`, under ODbL 1.0. The reproducible transformation is `scripts/locations.mjs`; the dependency lock records the input package version. Upstream license and additional source notices are copied without modification into `public/location-notices/` and the distribution. Preserve these notices when distributing the database.

Vite generates `dist/THIRD-PARTY-LICENSES.md` with license texts for the bundled runtime libraries. The release ZIP includes that file and the location notices.

The skill catalog is maintained directly in `src/features/profile/skill-catalog.ts`; it is a small curated vocabulary, not a comprehensive occupational taxonomy. Add aliases with regression tests. Custom values remain supported.
