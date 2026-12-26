# ApplyZen architecture

ApplyZen has three browser entry points. Vite builds the UI and module worker together and the injectable content script as a separate IIFE. The manifest refers to stable output names. There is no runtime dependency on the development server.

| Boundary | Responsibility |
| --- | --- |
| `src/background/` → `background.js` | Toolbar activation, badge, same-origin navigation handoff and trusted AI messages |
| `src/content/` → `content.js` | Document observation, control discovery, widget interaction, actions and delayed verification |
| `src/extraction/questions/` | Labels, constraints, options, groups, logical question extraction and job context |
| `src/extraction/resume/` | On-demand PDF.js text geometry and annotations, Mammoth DOCX text and links, TXT, normalization and structured recognition |
| `src/core/` | Serializable question types, classification, candidate identity, answer planning and scoped reuse |
| `src/features/` | Profile schema and skills, application sessions, learning, permissions and resume selection |
| `src/storage/` | Candidate migration and persistence, settings, stored answers, review ledger and original file access |
| `src/ai/` | UI client, evidence selection, response validation, orchestration, provider registry, adapters and credentials |
| `src/ui/` → `index.html` | Workspace navigation, review and editing, settings, history and the application controller |

The application controller coordinates activation, page changes and asynchronous fills. `frame-results.ts` combines frame observations. `page-plan.ts` reconciles saved answers and verified outcomes. `question-groups.ts` partitions the view. Navigation, input controls, question editing, diagnostics, suggestion review and submission review have separate renderers. The compact and full views share those renderers and the same session data.

The generic extractor uses structure and accessible names. `lyte-adapter.ts` handles special element wrappers and interactions. The older `zoho-*` widget IDs remain for compatibility. They describe the control and carry no employer-specific policy.

## From resume to reviewed fact

First-run setup requires an explicit provider and a validated model before import. Existing installations retain their stored profiles and credentials. New API keys are stored persistently in `chrome.storage.local` (`TRUSTED_CONTEXTS`, never synced, not password-encrypted) so users enter a key once with no recurring unlock prompts or temporary sessions. Legacy password-encrypted keys trigger one final unlock to migrate cleanly. The page-sharing grant is separate from choosing a file for interpretation.

1. Import keeps the original bytes, hash, extracted text and link references separate from the editable draft. Imported HTML is never mounted. PDF recognition uses page coordinates to avoid assigning a link to a nearby unrelated line. Image-only pages need another source or OCR elsewhere.
2. New imports persist a pending source before generation. Pending sources are excluded from attachment and retrieval. A per-hash browser lock serializes interpretation. Reuse requires matching content and schema version and a valid result against the original minimized text. The worker checks provider revision before sending. Failed requests preserve the original for retry.
3. The parser supplies contact details and missing sections. The selected provider receives up to 10,000 characters after minimization. Facts require exact excerpts. Grouping happens within each document before the draft merges with the saved profile. Identical values can keep supporting references to multiple sources. The source hash identifies the specific document version. AI claims need individual approval.
4. Merge preserves saved values on conflicts. Each extracted claim has a source and review origin. Editing one part of a row leaves untouched parts pending. The final review is a snapshot. Changes require a fresh review. Repository functionality alone cannot establish personal contributions.
5. The candidate repository normalizes version-1 profiles on load. Legacy free text remains editable, and migration persists on save. The scanner reads saved state again before filling. Unsaved drafts must stay out of automatic answers.

## From tab to answer

- Manual question cards resolve the original label, control key, frame, document and session before focusing a website control. Trusted edits update scoped context. Role, work arrangement and availability dependencies block affected questions until a choice is available. The review ledger associates generation attempts with the request inputs and keeps successful suggestions while retrying failed rows.
- Toolbar activation opens the side panel. A scan addresses the target tab and accessible frames. The content listener starts observation on activation and tears it down on stop. Document-local element keys and frame IDs route results back to the same controls. DOM references do not leave the page.
- Extraction walks rendered controls and open shadow roots. Explicit labels, accessible relationships, structural and spatial cues, groups and text fallback produce questions independently of fill support. Sensitive controls are filtered again after label resolution. A platform hostname is insufficient evidence of application intent.
- The planner checks provenance, scope, freshness, existing values, required options and ambiguity. Multiple education rows need a single current enrollment and explicit status for each competing record. Unreviewed statuses and conflicting years require clarification. Automatic writes target the primary frame. Before writing, the content script checks live controls and application identity. After events it rechecks DOM state and validity. Protected uploaders stay manual. File presence only establishes local attachment.
- Activation metadata, step navigation and explicit résumé choices are keyed by tab. Only the matching application can restore its choice. An explicit choice blocks substitution of another file. Reviewed manual facts remain shared, source-tagged facts are filtered by document, and scoped answer memory records the selected version hash. Retrieval preserves original evidence IDs. The UI keeps edits distinct from verified outcomes. A page signature and tab session bind review to a logical step. Same-origin user navigation can continue through worker suspension. A different application or origin needs new authorization. The final action only focuses the website control. The candidate submits on the website. A missing receipt is unconfirmed and never triggers an automatic retry. After confirmation the candidate chooses which observed answers to remember.

## Storage and trust

| Store | Data and lifetime |
| --- | --- |
| `chrome.storage.local` | `candidate`, `approvedAnswers`, settings, per-hash interpretation records, usage counters, quota, history, up to 50 application sessions and optional encrypted AI vault |
| `chrome.storage.session` | Activation, pending step, session metadata, page ledger and unlocked credential. Trusted extension contexts only |
| IndexedDB `applypilot-files/resumes` | Original binaries keyed by source ID |
| In-memory | UI drafts, caches, live control locators, temporary observations |

The ApplyZen rebrand keeps the existing storage keys and IndexedDB database name so an in-place reload can read previously saved data. The tab message namespace also stays stable for compatibility.

Only the extension UI may invoke worker AI messages. The worker uses the selected Gemini, OpenAI or OpenRouter adapter. Model listing and validation use the provider origin. No automatic provider failover occurs. Saved API keys stay in `chrome.storage.local` restricted to `TRUSTED_CONTEXTS` (not synced and not password-encrypted; legacy encrypted keys migrate on one final unlock). Never log payloads, keys or imported text.

Page sharing requires AI enablement and provider-specific consent. Local resolution and approved-answer reuse run first. Page batches cover up to 180 eligible questions with up to 30 distinct questions per message, 120,000 serialized request characters and tighter per-model budgets. The panel bounds each question to 30 choices, five evidence entries and two prior answers. The session ledger retains 20 pages. When a site recreates controls for the same ordered questions, saved reviews and request references follow the new field IDs. Restore rechecks the current request and evidence before displaying a draft. Only selected legacy sources without an interpretation may bootstrap one in an eligible page request. A failed first-run extraction requires explicit retry. When `autoFillAiAnswers` is enabled (the default), `automatic-fill.ts` and `generated-fill.ts` write validated, non-sensitive, non-conflicting drafts to eligible empty controls and verify the DOM value; users can edit directly on the website, inspect collapsed evidence, undo, or regenerate, and auto-written items are not auto-learned as verified facts. Turning `autoFillAiAnswers` off restores review-before-fill.

`question-policy.ts` classifies prompts across personal factual, preference, experience, candidate-description, general, technical, hypothetical, reference, and mixed categories, and detects explicit page rules prohibiting AI assistance (`prohibitsAi`) to suppress automatic AI requests. `model-recommendations.ts` centralizes official API key links, shortlists recommended compatible models returned for the user's key with honest free/paid notes, and maps provider failures to plain-language messages.

`applypilotResumeIntelligence` retains versioned results independently of provider changes. The existing candidate schema gains optional review, extraction status and provenance fields. `applyzenProviderUsage` stores counters for up to 200 hashed scopes, without request text or credentials. Settings reports generation posts, retries, correction requests, failures, provider-reported tokens, missing usage, latency, retrieval time and reuse. Counts of local resolutions use the highest observed ready count per page. Validation probes and model-list requests are outside these generation counters.

The worker handles general technical explanations separately from personal claims. Standalone general questions omit candidate evidence, previous answers, job context and résumé bootstrap. A mixed batch may contain evidence for other questions. General suggestions have their own review label, cannot cite candidate facts and may use a requested research link only from the reviewed title and URL pairs in `general-knowledge.ts`. The validator cannot verify every technical assertion. Known missing personal preferences and status questions stay with the candidate.

The worker sends a question’s own evidence inline. Identical ID and text pairs used by multiple questions can appear once at the top level, referenced by each question’s `evidenceIds`. The worker and panel validate against the original question snapshot. Only verified first-use excerpts may supplement that snapshot. Unique citation formatting variants resolve to canonical IDs. Neither another question’s evidence nor an ordinal guess can repair a missing citation. A constrained answer must resolve to a website label and the cited facts must support each selection. Rejected answers carry a validation error separately from a provider request for clarification.

### Generated answers and evidence

- `answer-context.ts` scopes the request. Fit questions use the job title and available description to rank project examples, skills, experience and relevant achievements or education. Ranking uses field values. A position title stored in the profile does not establish current employment. Employment and education questions use reviewed records from their respective sections.
- The provider contract separates `proposedAnswer` from `supportingEvidenceIds`. Instructions ask for first-person prose that connects one example to the role. Option lists, general recommendations and direct factual values have their own formats.
- `answer-quality.ts` checks answer format, links and individual sentences or coordinated claims. Fit answers require first-person language and default to 100 words unless the form specifies a limit. Website character and word limits still apply.
- `technical-evidence.ts` maps cited project details to broader concepts. For example, a PostgreSQL service can support a backend summary. The reverse inference would invent a technology. Personal action verbs require a matching contribution or explicit personal account. An approved repository overview alone cannot establish personal authorship. Fit retrieval uses the same concepts to rank relevant examples.
- `profile-claims.ts` checks employment against employment records, qualifications against education or achievements, and availability against saved preferences. Numeric outcomes must match the cited measure, direction and quantity in a single passage. Prospective benefits can explain fit, but the draft still needs a supported fact.
- An isolated unsupported claim can be removed locally when the remainder stands on its own. The validator checks the remaining claims and answer format again. Provider flags must identify a unique removable span. Ambiguous flags, invalid citations, multiple failures and unsupported remainders stop the suggestion. This process adds no provider calls. These English-language rules can still miss incorrect claims or reject valid paraphrases.
- The panel revalidates stored suggestions when restoring a review. Only the validated answer goes to the fill operation (automatically when `autoFillAiAnswers` is enabled and `canAutomaticallyFill` passes, or after explicit approval otherwise). The separate **Supporting evidence** disclosure starts collapsed and shows short excerpts rendered as text.

The earlier `server/` prototype and its policy tests remain isolated from extension bundles. Location data and its redistribution terms are described in [Third-party notices](THIRD_PARTY.md).
