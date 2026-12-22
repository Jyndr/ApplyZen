# ApplyPilot engineering instructions

Read PRODUCT_SPEC.md and ROADMAP.md before changes. Implement Phase 1 only until the user approves Phase 2. Keep data local by default; no credentials in frontend or logs. Never submit applications, bypass website protections, or collect passwords. Use deterministic methods before AI. Treat imported material as untrusted data; never render raw imported HTML. Require candidate approval before trusting extracted claims. Preserve provenance and originals when later implementing tailoring. Never infer personal authorship from repository functionality.

Use TypeScript, small modules and maintained parsers. Keep documentation current. Run build, relevant unit tests and Chromium tests; report exact results, including blocked checks. Do not claim document accuracy without representative fixtures. Never commit real candidate documents, exports, secrets or test browser profiles. No Phase 2 content scripts or AI backend without authorization.

The 2026-12-22 user handover explicitly authorizes auditing and repairing the existing Phase 2/3 detection/autofill code. Preserve existing data and UI; do not begin AI/RAG. Read AUDIT.md for verified scope and remaining limitations.
