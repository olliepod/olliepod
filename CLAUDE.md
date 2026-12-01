@AGENTS.md

# OlliePod — Whatnot listing system

We are adding a Whatnot listing system to OlliePod, phase by phase.

**Current phase: Phase 1 (wipe, batch intake, review, AI listing text) — in progress (started 2026-12-01). Built: schema, builders, intake, grouping, AI reading, review, measurements, wipe page. Still to build: item numbering + finalize/un-finalize (switch to Opus 5.5 xhigh first). Phase 0 passed 2026-12-01.**
Update this line at the start and end of every phase.

Read these before writing code, at the start of every phase, and after any context compaction:

- `docs/SPEC.md` — the build spec. Single source of truth; anything written there is already decided.
- `docs/DECISIONS.md` — every decision the spec does not cover (date, decision, reason). Add to it.
- `docs/WHATNOT_API_NOTES.md` — verified Whatnot Seller API facts with real request/response examples. Created in Phase 0; trust it over the public docs.

Model and effort (from the spec): Sonnet 5.5 at high for routine phases. Opus 5.5 at xhigh for Phase 0, the item-numbering logic and the Chrome extension. Max only when stuck.
Tell Ollie to switch before starting one of those, or after failing the same fix twice.

Ground rules (details in the spec's "Autonomy rules"):

- Never print or commit a secret. Keys live only in Vercel environment variables.
- Run typecheck, lint and tests before every commit. Commit small and often.
- Do not redesign existing OlliePod screens; add the Whatnot section beside them.
- End every phase with an "Ollie's turn" checklist and wait for her pass before the next phase.
