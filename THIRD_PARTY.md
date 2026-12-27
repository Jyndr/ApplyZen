# Third-party licenses and data

## Bundled software

ApplyZen's own source is covered by the MIT license in `LICENSE`. Vite creates `THIRD-PARTY-LICENSES.md` from the packages it bundles. The release includes the notice with the applicable license texts and copyright statements.

The current bundle uses MIT, BSD-2-Clause, and Apache-2.0 software. ApplyZen uses the MIT option for dual-licensed JSZip. The PDF.js library and worker are licensed under Apache-2.0. Packages used solely to build or test the project do not ship in the extension.

## Retired location database

Earlier builds used `@countrystatecity/countries` 3.0.2 under ODbL 1.0. Its source notices identify missing provenance dates and sources with unresolved redistribution terms. We removed the dataset and location suggestions from the release build because we could not establish that the exported names were clear of those conditions. Candidate-entered and reviewed country, state, city, postal code, and street values still work with supported forms. [Upstream package](https://github.com/dr5hn/countrystatecity-npm) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
