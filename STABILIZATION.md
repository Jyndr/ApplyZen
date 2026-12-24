# Workflow stabilization · 24 Dec 2026

Started clean at 6851ca8. Existing BYOK, logical question and Phase 5 browser tests passed 21/21 (22.8 s) before edits. Initial sandbox launch blocked Chromium and localhost.

- Profile review now tracks corrections and re-plans after saving. Generic save still leaves unchanged imports pending.
- Native and ARIA groups share option cleanup and auxiliary ownership. Custom controls carry group-level limits and use exact delayed verification.
- Session work targets background suspension, tab binding and stable page restoration.
- Session and encrypted credentials survive worker suspension. Separate automatic sharing consent, one page batch, selected approval and manual attachment fallback are in place.
- Initial full run had five failures. Corrected PDF-only inference, ambiguous bulk button name and comparison of reordered session-storage objects. Focused rerun passed 24/24. Combined fixtures passed three times (12/12) including service worker stops. Unit tests passed 110/110.
- Full opt-in Playwright suite passed. The process output was interrupted, but the final Playwright status was passed with no failed IDs. Inventory was 179 tests, including 100 generated scenarios with result directories. Brave was present. The previously intermittent submission and modal workflows passed five repetitions each (10/10 in 28.1 s).

## Observed causes and results

| Area | Previous behavior and cause | Verified behavior |
|---|---|---|
| Contact and education | Generic save preserved pending claims, correction of one row field could approve siblings, and saving did not schedule filling | Explicit review prompts once for pending imports. Corrected college fills without also approving the year. Confirmed facts fill again after reload. |
| Grouping | Missing input type, nested Other controls and ARIA groups escaped native ownership rules. The first checkbox supplied the group label and limits were lost. Delayed checks looked at the first option. | Four questions then nine, including one year, one three-choice skills group and one ranking. Both Other controls belong to their groups. |
| Navigation | Next relied on form ancestry and exact button text. Pending navigation and unlocked credentials lived in worker memory. Re-injection could retarget a different tab. | Same-origin steps, history navigation, dynamic forms, panel reload and worker stop tested. Active sessions resume on reopening the panel. |
| Credentials | Blank and short secrets shared the general decryption failure. The original user's exact input and ciphertext were unavailable. | Synthetic encrypted round-trip, explicit wrong-secret rejection, session mode, revision matching and worker restart passed. No evidence of serialization mismatch. |
| AI | Missing provider or unlock returned silently. Changes did not restart eligibility. DOM-specific IDs and storage property order prevented review restoration. Generation POSTs could retry on provider errors. | Visible gates, separate consent and one validated batch. No silent retry on HTTP 500. Zero generation requests on page one and one for four questions on page two. Three suggestions, one ranking clarification. |
| Review | Multi-select used a scalar value. Approved answers could disappear from progress before fill. | Selected skills and edited narrative were applied together. The unchecked recommendation remained empty until approved individually. Rejection was also tested. |
| Resume | Last document chosen regardless of accepted types. Missing originals skipped silently. Protected controls could bury the download in a closed section. | Byte-identical local PDF selection on the native page and a download on the protected page. No server-side upload claim. |
| Navigation layout | A single non-wrapping row hid sections at narrow widths. | Wrapped navigation, separate Settings, collapsed completions and review inspected at 360–380 pixels. |

## Limits

The fixtures use synthetic profiles, localhost applications and mocked provider responses. Model advice still requires human verification. No public ATS, paid API call or real application submission was tested. Active assistance requires an open extension UI. Cross-origin navigation needs fresh access. A panel closed during an in-flight generation may require explicit retry. The current batch is bounded to 30 questions and 30 options per question. The page ledger retains the latest 20 entries. Native attachment checks establish local acceptance only.
