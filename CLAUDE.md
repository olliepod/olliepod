@AGENTS.md

# OlliePod — Whatnot listing system

We are adding a Whatnot listing system to OlliePod, phase by phase.

**Current phase: Phase 1 (wipe, batch intake, review, AI listing text) — built 2026-12-01, waiting for Ollie's pass (checklist in the Phase 1 hand-off). Do not start Phase 2 until she reports a pass. Phase 0 passed 2026-12-01.**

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

## Merging finished work (Ollie's standing rule)

The default branch is `claude/olliepod-web-app-continue-82dxlu`. Vercel deploys production from it.

Never leave finished work on a session branch. At the end of each phase (once Ollie reports a pass), and after every tested set of changes Ollie approves, merge into the default branch without waiting to be asked:

1. On the session branch: typecheck, lint and tests pass (and `npm run test:db` if a local Postgres is available). Everything is committed.
2. `git fetch origin claude/olliepod-web-app-continue-82dxlu`, merge it into the session branch if it moved, then update the default branch: fast-forward when possible, otherwise a normal merge commit. Push. Never force-push or rewrite the default branch's history.
3. Confirm the production build: `gh api repos/olliepod/olliepod/commits/<merged sha>/status` must reach `success` from Vercel (poll every minute or so; a build takes a few minutes). If it fails, find the cause, fix it on the session branch and merge again.
4. Tell Ollie: what was merged, the commit, and that production built (or exactly what failed).

Work Ollie has not approved yet stays on the session branch; say so plainly at the end of the reply.
