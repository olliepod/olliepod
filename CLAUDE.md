@AGENTS.md

# OlliePod — Whatnot listing system

We are adding a Whatnot listing system to OlliePod, phase by phase.

**Current phase: Phase 3 (push to Whatnot, shows, evergreen items) — built 2026-12-04, Whatnot test pending (`docs/PENDING_TESTS.md`, Phase 3 tests 1-11; do test 1, the Setup page's Whatnot checks, before the first real push). Needs `CRON_SECRET` in Vercel for the nightly backup. Next: Phase 4 (live mode and the pin extension; switch to Opus 5.5 at xhigh first). Phase 6 passed 2026-12-04 (GPT Image 2 low, Regenerate at medium, 10 approved covers). Phase 2 built 2026-12-02, hardware test pending. Phase 1 passed 2026-12-02. Phase 0 passed 2026-12-01.**

Update this line at the start and end of every phase.

**Build order** (revised 2026-12-02, spec section "Revised build order"; it replaces the order of the phase headings, phase numbers stay):

1. Phase 2, labels
2. Phase 6, AI catalog cover images (items are pushed in Phase 3 only after their cover is approved)
3. Phase 3, push to Whatnot, shows, evergreen items
4. Phase 4, live mode and the pin extension
5. Phase 5, sales sync
6. Hardware and live test pass: run every deferred test in `docs/PENDING_TESTS.md`, then fix what turns up

Read these before writing code, at the start of every phase, and after any context compaction:

- `docs/SPEC.md` — the build spec. Single source of truth; anything written there is already decided.
- `docs/DECISIONS.md` — every decision the spec does not cover (date, decision, reason). Add to it.
- `docs/WHATNOT_API_NOTES.md` — verified Whatnot Seller API facts with real request/response examples. Created in Phase 0; trust it over the public docs.
- `docs/PENDING_TESTS.md` — Ollie's deferred hardware tests (printer, scanner, her Whatnot screen), each with exact clicks and the expected result.

Model and effort (from the spec): Sonnet 5.5 at high for routine phases. Opus 5.5 at xhigh for Phase 0, the item-numbering logic and the Chrome extension. Max only when stuck.
Tell Ollie to switch before starting one of those, or after failing the same fix twice.

Ground rules (details in the spec's "Autonomy rules"):

- Never print or commit a secret. Keys live only in Vercel environment variables.
- Run typecheck, lint and tests before every commit. Commit small and often.
- Do not redesign existing OlliePod screens; add the Whatnot section beside them.
- End every phase with an "Ollie's turn" checklist and wait for her pass before the next phase, except for hardware tests:
  tests that need her printer, scanner or Whatnot screen no longer block. Mark the phase "built, hardware test pending" in the
  phase line above, list each pending test with exact clicks in `docs/PENDING_TESTS.md`, and move on. Steps that need an action
  in her Whatnot account (dividers, test shows, rehearsal) still block only the steps that depend on them.

## Merging finished work (Ollie's standing rule)

The default branch is `claude/olliepod-web-app-continue-82dxlu`. Vercel deploys production from it.

Never leave finished work on a session branch. At the end of each phase (once Ollie reports a pass, or once it is marked "built, hardware test pending" with everything testable without hardware passing), and after every tested set of changes Ollie approves, merge into the default branch without waiting to be asked:

1. On the session branch: typecheck, lint and tests pass (and `npm run test:db` if a local Postgres is available). Everything is committed.
2. `git fetch origin claude/olliepod-web-app-continue-82dxlu`, merge it into the session branch if it moved, then update the default branch: fast-forward when possible, otherwise a normal merge commit. Push. Never force-push or rewrite the default branch's history.
3. Confirm the production build: `gh api repos/olliepod/olliepod/commits/<merged sha>/status` must reach `success` from Vercel (poll every minute or so; a build takes a few minutes). If it fails, find the cause, fix it on the session branch and merge again.
4. Tell Ollie: what was merged, the commit, and that production built (or exactly what failed).

Work Ollie has not approved yet stays on the session branch; say so plainly at the end of the reply.
