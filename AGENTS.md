# Agent instructions for Give

These rules apply to every coding agent working on Give (Claude Code, Codex,
Qwen Code, Gemini, Antigravity, Cursor and others). `QWEN.md`, `GEMINI.md` and
`.cursor/rules` point here.

## No local Docker, no local Supabase

Local Docker and local Supabase are forbidden for Give work (owner decision
2026-11-21). Do not run `supabase start`, `supabase db start`,
`supabase db reset`, `supabase test db`, `docker run`, `docker build`,
`docker compose up`, or anything else that creates containers or databases on
the developer's machine. Forgotten local test databases filled the machine
before; this rule exists so that never happens again.

- **Database tests (pgTAP) and migration replay run in GitHub CI on the
  DOS/DOS.Me PR.** All `give` schema DDL and its pgTAP suites live in
  DOS/DOS.Me (`supabase/migrations`, `supabase/tests/database/give_*.test.sql`).
  Push the DOS.Me branch, open the PR and read the CI result: the
  `Supabase migration replay (<base>)` check replays every migration in a fresh
  database, and the `Give pgTAP tests (<base>)` check runs the Give suites and
  logs each suite's test count.
- **App checks run without Docker:** `pnpm format:check`, `pnpm lint`,
  `pnpm typecheck`, `pnpm test` (Vitest) and `pnpm build`, the same checks the
  `Lint` and `Build all apps` CI jobs run.
- **If you think you need a local database, ask the Product Owner (PO)
  instead.** Do not work around this rule.

## Modern Web Guidance & UI Standards

- **Mandatory lookup:** Before implementing or updating any web UI, CSS layout
  or animation, or client-side JS logic (dialogs, popovers, tables, forms,
  accessibility, dates/timezones, CWV/performance, HTML sanitization), run
  `pnpx modern-web-guidance@latest search "<query>"` and
  `pnpx modern-web-guidance@latest retrieve "<id>"` first, and follow the
  retrieved guidance.
- **Browser Support Policy:** **Baseline Widely Available** features are safe to
  use without fallbacks. **Newly Available** features are allowed when
  feature-detected with lightweight, dependency-free graceful degradation (no
  heavy polyfill bundles).
- **UI Primitives:** Build reusable UI primitives in
  `apps/web/src/components/ui/` using `shadcn/ui` (Radix primitives + `cva` +
  `cn()` from `@/lib/utils`, configured in `apps/web/components.json`), styled
  exclusively with Give's semantic tokens (`--color-*: initial` in
  `apps/web/src/app/globals.css`; never raw Tailwind palette classes). Follow
  [DESIGN.md](DESIGN.md) for all visual rules.
- **Progressive Disclosure:** Keep forms and screens scannable with zero text
  walls. Move supplemental field rationale, legal/privacy notes, and "why / how
  it works" copy into `<InfoTip>` or `<Field info={...}>` instead of inline
  multi-sentence helper paragraphs, following [DESIGN.md](DESIGN.md) (Rule 4
  and Section 6 `InfoTip`).

## Cross-repo `give.*` migrations in DOS/DOS.Me

Under JOY's 2026-12-20 directive (`DOS/DOS.Me#3084`, `DOS/DOS.Me#3083`,
`DOS/Give#1010`), `DOS/Give` agents use the **Cross-Repo Self-Serve PR
Gatekeeper** workflow for `give.*` schema changes instead of waiting in
`DOS/DOS.Me`'s build queue (`DOS.Me` reserves >=2/5 Antigravity and >=1/3 Claude
Code subagent slots for its own core roadmap):

- **Self-serve `give.*` migration PRs (targeting `DOS/DOS.Me` `dev`):** Author
  and open product-scoped `give.*` migration PRs directly on a same-repo branch
  in `DOS/DOS.Me` (never a fork; `task-claim-admission` rejects fork PRs) in an
  isolated worktree off `origin/dev`:
  1. Claim an open `DOS/DOS.Me` tracking issue labelled `line:platform` with a
     winning `claim:` comment naming the PR branch, and put `Refs #<n>` on its
     own line in the PR body (never `Closes`, `Fixes`, or `Resolves` on `dev`).
  2. Pick a strictly monotonic 14-digit migration slot greater than `origin/dev`
     max (`ls supabase/migrations/ | tail`) and any open `DOS/DOS.Me` migration
     PRs/claims (do not rely on wall-clock `supabase migration new` timestamps;
     `origin/dev` uses synthetic monotonic versions ahead of wall-clock time),
     and record the reserved version prefix on the issue/PR.
  3. Write additive, idempotent DDL (`IF NOT EXISTS`, guarded `DO` blocks, named
     `DROP POLICY IF EXISTS`; never drop live tables or schemas), strictly
     scoped to `give.*` (never touch `public.*`, `auth.*`, `vault.*`,
     `storage.*`, `cron.*`, `extensions.*`, `supabase/config.toml`,
     `supabase/functions/**`, CI/deploy workflows, or `DOS/DOS.Me` governance
     docs), with RLS on exposed tables and `SET search_path = ''` plus explicit
     `REVOKE ... FROM PUBLIC` on every `SECURITY DEFINER` RPC.
  4. Run the D-041 pre-PR critical review concurrently in parallel before
     opening the PR
     (`codex review -c model_reasoning_effort=high --base origin/dev` +
     `claude-review --critical --base origin/dev` + fresh-context subagent pass;
     on Codex quota exhaustion, disclose once in the PR and fall back to
     `claude-review --critical` + dual fresh-context subagent reviews).
  5. Confirm all `Protect dev` required CI checks pass (`task-claim-admission`,
     `Supabase migration replay (dev)`, `Give pgTAP tests (dev)`, etc.) and
     automated review is complete (`dos[bot]` `APPROVED` on the final head SHA,
     or an `AGENTS.md`-compliant completed review / documented replacement
     review when bots are unavailable) with 0 unfixed P0/P1 findings and 0
     unresolved review threads.
- **Zero shared workflow edits (`DOS/DOS.Me#3083`):** Never edit
  `.github/workflows/supabase-migration-replay.yml`,
  `.github/workflows/give-pgtap.yml`, or `scripts/ci/replay-legacy-manifest.json`
  when adding database tests:
  - `supabase/tests/database/give_*.test.sql` suites are auto-discovered and run
    by `.github/workflows/give-pgtap.yml` (`Give pgTAP tests (<base>)`).
  - Non-`give_` pgTAP suites (`supabase/tests/database/<name>.test.sql`) are
    auto-discovered by `scripts/ci/replay-autodiscovery.mjs` under
    `.github/workflows/supabase-migration-replay.yml`. Add the leading SQL
    comment header `-- replay-migration: <filename>.sql` (within the top 80
    lines) so `scripts/ci/replay-autodiscovery.mjs` automatically double-applies
    `supabase/migrations/<filename>.sql` for idempotency verification and
    re-runs the suite without touching shared workflows. (Because
    `replay-autodiscovery.mjs` skips `give_*.test.sql` owned by
    `give-pgtap.yml`, place `-- replay-migration: <filename>.sql` in a
    non-`give_` `supabase/tests/database/<name>.test.sql` suite—or add a custom
    script under `scripts/migration/replay/*.{sh,mjs}` per `DOS/DOS.Me`
    `supabase/tests/README.md`—when automated double-apply replay verification
    is needed in `supabase-migration-replay.yml`.)
- **Mandatory Gatekeeper merge boundary (`DOS/DOS.Me#3084`):** External
  self-serve authors (including `DOS/Give` agents and `DOS/Give` POs) **must
  never** run `gh pr merge` or enable `--auto` on `DOS/DOS.Me` PRs.
  `DOS.Me Product Owner` is the sole DB & Security Gatekeeper and sole merger,
  posting `PO acceptance` bound to the exact 40-character final head SHA (void
  for any other SHA; any subsequent push requires fresh acceptance) and merging
  via `gh pr merge <n> --squash --match-head-commit <accepted-40-hex-sha>`.
  Production promotions (`dev -> main`) on `DOS/DOS.Me` stay exclusively with
  `DOS.Me Product Owner`.

## Other rules

- This repository never changes the database schema; `give.*` DDL goes through a
  self-serve `DOS/DOS.Me` `dev` PR under the Cross-Repo Self-Serve PR Gatekeeper
  workflow above and follows `DOS/DOS.Me`'s `AGENTS.md` and
  `docs/Release-Workflow.md`.
- How the PO runs this repository (board, branches, gates, required checks) is
  in [docs/product-owner-config.md](docs/product-owner-config.md); the product
  and money design is in
  [docs/Give-Technical-Design.md](docs/Give-Technical-Design.md).
