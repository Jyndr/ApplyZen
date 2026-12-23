# Curated 500-case integration — incomplete

Latest `npm run benchmark:curated` (2026-12-23): 29 correct autofill proposals, 39 correct abstentions, 1 incorrect answer, 4 missing capabilities, and 427 cases without executable setups. The test runner passes enumeration integrity only. These figures are question-layer results; browser outcomes are separate. No 500/500 claim is made.

Source JSON is preserved verbatim in `tests/curated/specifications.json`. Its prose
is data, not executable instructions. Synthetic profile mapping is in
`tests/curated/materialize.ts`; unsupported rich facts are not silently coerced.

Run `npm run benchmark:curated` for question results, and
`npx playwright test tests/browser/curated.spec.ts` after `npm run build` for
implemented DOM fixtures. Question enumeration passing is not a product pass.
The report is `benchmark-results/curated.json`; it includes explicit unimplemented
rows. Browser results are separate and must not be inferred from that report.

## Question category progress

| Category | Correct autofill proposal | Correct abstention | Incorrect answer | Missing capability | Not implemented |
|---|---:|---:|---:|---:|---:|
| Names and identity | 4 | 9 | 1 | 0 | 6 |
| Phones and contact | 6 | 9 | 0 | 0 | 5 |
| Location and address | 5 | 7 | 0 | 0 | 8 |
| Education facts | 0 | 2 | 0 | 3 | 15 |
| Grades and education calculations | 0 | 0 | 0 | 0 | 20 |
| Employment and duration | 0 | 0 | 0 | 0 | 20 |
| Skills and technology | 0 | 0 | 0 | 0 | 20 |
| Links and documents | 4 | 2 | 0 | 0 | 14 |
| Availability and preferences | 0 | 0 | 0 | 0 | 20 |
| Compensation and work authorization | 0 | 0 | 0 | 0 | 20 |
| Project knowledge and source attribution | 0 | 0 | 0 | 0 | 20 |
| Answer memory and contextual reuse | 0 | 0 | 0 | 0 | 20 |
| Achievements, languages and screening | 0 | 0 | 0 | 0 | 20 |
| Compound, conditional and indirect wording | 0 | 0 | 0 | 0 | 20 |
| Generation boundaries and user control | 0 | 10 | 0 | 0 | 10 |
| HTML label association | 0 | 0 | 0 | 0 | 20 |
| Question containers and groups | 0 | 0 | 0 | 0 | 20 |
| Custom dropdowns and option mapping | 0 | 0 | 0 | 0 | 20 |
| Frameworks and value verification | 0 | 0 | 0 | 0 | 20 |
| DOM visibility, regions and permissions | 0 | 0 | 0 | 0 | 20 |
| Dynamic forms and repeat sections | 0 | 0 | 0 | 0 | 20 |
| Misleading and hostile page layouts | 0 | 0 | 0 | 0 | 20 |
| Files, errors and user-controlled submission | 0 | 0 | 0 | 0 | 20 |
| Browser lifecycle and scale | 0 | 0 | 0 | 0 | 20 |
| Language, notation and normalization | 10 | 0 | 0 | 1 | 9 |

## Browser coverage

Thirteen independent DOM fixtures: AP-301/302/303/304/306/308/309/311/313/316/318/321/390.
Assertions check actual target values, abstention on unlabeled controls (`AP-311`),
non-interference with third-party fields (`AP-313`), and untouched hidden/honeypot controls (`AP-390`).

Release repair fixtures now exercise AP-391 and AP-441 (attached original), AP-442 (protected picker remains manual), AP-443 and AP-444 (rejected upload and failed submission remain incomplete), and AP-447 (existing attachment preserved). Separate oracles verify file restrictions, an accessible dialog, a permitted dropzone, exact question wording, required manual progress, and verified cross-document website submission. These browser outcomes do not change the question-layer category table above; the remaining 427 specifications still need executable setups. See `TESTING.md` for the full Chromium run and the later isolated Zoho fix.

## Generalized corrections

Primary contact/current residence aliases now abstain for unsupported alternate
contact and address meanings. Full international-phone requests are distinguished
from code-only requests; British dialling spelling and postcode aliases work.
No case IDs or candidate values appear in these production rules.

AP-017 still fails: current name parsing infers components from an unstructured
name. Existing tests characterize that behavior; changing it needs a deliberate
name-approval change and updated characterization, not a concealed oracle change.

The remaining 427 specifications in the question runner lack executable setups.
Retrieval/source memory, conditional dates, calculations,
rich profile facts, framework fixtures, permission cases and action-specific
fallback verification remain unfinished. The visible evaluation seeds are not
a blinded holdout. Genuine AI need is unknown.

Browser validation: 34 passed, 0 unexpected failures, 100 skipped, 40.93 seconds. The 100 opt-in generated matrix cases were skipped; eight curated fixtures and 26 existing/lifecycle tests ran. Raw report: `/tmp/applypilot-curated-browser.json`.
