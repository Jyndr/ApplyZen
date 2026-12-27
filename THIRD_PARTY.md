# Third-party licenses and data

## Bundled software

ApplyZen's own source is covered by the MIT license in `LICENSE`. Vite creates `THIRD-PARTY-LICENSES.md` from the packages it bundles. The release includes the notice with the applicable license texts and copyright statements.

The current bundle uses MIT, BSD-2-Clause, and Apache-2.0 software. ApplyZen uses the MIT option for dual-licensed JSZip. The PDF.js library and worker are licensed under Apache-2.0. Packages used solely to build or test the project do not ship in the extension.

## Location database

Contains information from the Countries States Cities Database under the Open Database License (ODbL) 1.0. ApplyZen uses `@countrystatecity/countries` 3.0.2 as its input and projects country, state, and city names into a flat, machine-readable `locations.json`. The derived database is available under the ODbL 1.0. The release includes that JSON, the ODbL text, and the supplied notices under `location-notices/`. Keep these with redistributed copies. [Upstream package](https://github.com/dr5hn/countrystatecity-npm) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)

The upstream notices include unresolved source-provenance and redistribution conditions. Confirm their applicability to the exported names before distributing the ZIP publicly. See `location-notices/NOTICE-SOURCES.txt` in the package.
