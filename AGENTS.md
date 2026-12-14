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

## Other rules

- This repository never changes the database schema; DDL goes through a
  DOS/DOS.Me PR and follows DOS.Me's `AGENTS.md`.
- How the PO runs this repository (board, branches, gates, required checks) is
  in [docs/product-owner-config.md](docs/product-owner-config.md); the product
  and money design is in
  [docs/Give-Technical-Design.md](docs/Give-Technical-Design.md).
