# ApplyPilot architecture

ApplyPilot has three browser entry points. Vite builds the UI and module worker together and the injectable content script as a separate IIFE. The manifest refers to stable output names. There is no runtime dependency on the development server.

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

1. Import keeps the original bytes, hash, extracted text and link references separate from the editable draft. Imported HTML is never mounted. PDF recognition uses page coordinates to avoid assigning a link to a nearby unrelated line. Image-only pages need another source or OCR elsewhere.
2. Merge preserves saved values on conflicts. Each extracted claim has a source and review origin. Editing one part of a row leaves untouched parts pending. The final review is a snapshot. Changes require a fresh review. Repository functionality alone cannot establish personal contributions.
3. The candidate repository normalizes version-1 profiles on load. Legacy free text remains editable, and migration persists on save. The scanner reads saved state again before filling. Unsaved drafts must stay out of automatic answers.

## From tab to answer

- Toolbar activation opens the side panel. A scan addresses the target tab and accessible frames. The content listener starts observation on activation and tears it down on stop. Document-local element keys and frame IDs route results back to the same controls. DOM references do not leave the page.
- Extraction walks rendered controls and open shadow roots. Explicit labels, accessible relationships, structural and spatial cues, groups and text fallback produce questions independently of fill support. Sensitive controls are filtered again after label resolution. A platform hostname is insufficient evidence of application intent.
- The planner checks provenance, scope, freshness, existing values, required options and ambiguity. Automatic writes target the primary frame. Before writing, the content script checks live controls and application identity. After events it rechecks DOM state and validity. Protected uploaders stay manual. File presence only establishes local attachment.
- The UI keeps edits distinct from verified outcomes. A page signature and tab session bind review to a logical step. Same-origin user navigation can continue through worker suspension. A different application or origin needs new authorization. A final action requires confirmation. A missing receipt is unconfirmed and never triggers an automatic retry. After confirmation the candidate chooses which observed answers to remember.

## Storage and trust

| Store | Data and lifetime |
| --- | --- |
| `chrome.storage.local` | `candidate`, `approvedAnswers`, settings, metrics, quota, history, up to 50 application sessions and optional encrypted AI vault |
| `chrome.storage.session` | Activation, pending step, session metadata, page ledger and unlocked credential. Trusted extension contexts only |
| IndexedDB `applypilot-files/resumes` | Original binaries keyed by source ID |
| In-memory | UI drafts, caches, live control locators, temporary observations |

Only the extension UI may invoke worker AI messages. The worker uses the selected Gemini, OpenAI or OpenRouter adapter. Model listing and validation use the provider origin. No automatic provider failover occurs. Persistent storage uses Web Crypto PBKDF2 and AES-GCM with a separate user secret. Unlocked credentials are accessible to trusted extension contexts. Never log payloads, keys or imported text.

Optional page sharing requires AI enablement and separate consent. After deterministic and approved-answer reuse, one generation batch per eligible logical page version includes at most 30 questions, 30 choices each, five evidence entries and two prior answers per question. The session ledger retains 20 pages. Generation failures require explicit retry. Validation checks structure, options, limits, citations and unsupported claims before human review. It cannot prove semantic truth. Resume interpretation is a separate explicit request.

The earlier `server/` prototype and its policy tests remain isolated from extension bundles. Location data and its redistribution terms are described in [Third-party notices](THIRD_PARTY.md).
