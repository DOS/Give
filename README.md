<div align="center">
  <a href="https://give.vn">
    <img src="docs/assets/banner.jpg" alt="Give.vn — Zero-Custody Crowdfunding for Vietnam" width="100%" />
  </a>
  <br />
  <br />
  <h1>Give</h1>
  <p><strong>Zero-custody, bank-statement-verified crowdfunding for Vietnam (VND) — built by DOS.</strong></p>
  <p>
    <a href="https://give.vn"><img src="https://img.shields.io/badge/Live-give.vn-059669?style=flat-square&logo=vercel&logoColor=white" alt="Live Production give.vn" /></a>
    <a href="https://beta.give.vn"><img src="https://img.shields.io/badge/Beta-beta.give.vn-0f766e?style=flat-square" alt="Beta beta.give.vn" /></a>
    <a href="https://github.com/DOS/Give/actions/workflows/ci.yml"><img src="https://github.com/DOS/Give/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-6-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
    <img src="https://img.shields.io/badge/Supabase-RLS-3ecf8e?style=flat-square&logo=supabase&logoColor=white" alt="Supabase RLS" />
    <img src="https://img.shields.io/badge/Zero--Custody-VND-047857?style=flat-square" alt="Zero-Custody VND" />
    <img src="https://img.shields.io/badge/Decree-93%2F2021-1e3a8a?style=flat-square" alt="Decree 93/2021" />
  </p>
  <p>
    <a href="https://give.vn">Live Site</a> &middot;
    <a href="https://give.vn/kiem-tra-sao-ke">Try Statement Checker</a> &middot;
    <a href="https://give.vn/kiem-tra-ai">AI Trust Check</a> &middot;
    <a href="https://give.vn/minh-bach">Transparency Ledger</a> &middot;
    <a href="CHANGELOG.md">Changelog</a> &middot;
    <a href="DESIGN.md">Design System</a>
  </p>
</div>

---

## Why Give?

Give never touches or holds campaign funds. Every VND contribution transfers
directly from the supporter's banking app into the campaign's dedicated
receiving account via VietQR, while Give reconciles real bank statements into an
append-only public ledger.

- **Zero-Custody Direct VietQR:** Funds settle directly into each campaign's
  verified receiving bank account — zero pooled wallets, zero intermediary risk.
- **0% Platform Fee:** Give takes 0% of contributions; supporters fund causes
  directly in exact whole-VND amounts.
- **Automated 47-Bank `BigInt` Reconciliation:** Parses CSV, XLSX, and PDF
  statements across 47 NAPAS banks using exact `BigInt` VND arithmetic and
  unique `GV...` transfer codes.
- **Decree 93/2021 & Decree 13/2023 Privacy-First Compliance:** Built-in
  Vietnamese charity disclosure dossiers (Articles 17 & 19), SHA-256
  tamper-evident `.zip` archives, and browser-local PII masking.

| Mode              | Focus                      | Funding Model                 | Flow                                                                                                                   |
| ----------------- | -------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Give** (`give`) | Charity & community relief | Flexible funding              | Supporters transfer directly via VietQR (`GV...`); every inflow and disbursement is published against bank statements. |
| **Back** (`back`) | Creative & reward projects | All-or-nothing (pledge-first) | Backers pledge with zero upfront custody; VietQR payment opens only after the project reaches its VND goal.            |

---

## Product Showcase

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://give.vn">
        <img src="docs/assets/home-hero.jpg" alt="Give.vn Homepage and Live Statement Receipt Card" width="100%" />
      </a>
      <br />
      <strong><a href="https://give.vn">Homepage &amp; Live Receipt Card</a></strong> (<code>/</code>)<br />
      Zero-custody value proposition paired with a live bank-statement-verified campaign receipt card.
    </td>
    <td width="50%" valign="top">
      <a href="https://give.vn/chien-dich">
        <img src="docs/assets/campaigns-grid.jpg" alt="Give.vn Campaign Discovery Grid with CSR 1:1 Badges" width="100%" />
      </a>
      <br />
      <strong><a href="https://give.vn/chien-dich">Campaign Discovery &amp; CSR 1:1 Grid</a></strong> (<code>/chien-dich</code>)<br />
      Filterable Give &amp; Back discovery grid with aligned VND progress bars and verified CSR 1:1 matching badges.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="https://give.vn/kiem-tra-sao-ke">
        <img src="docs/assets/statement-checker.jpg" alt="47-Bank Browser-Local Statement Checker" width="100%" />
      </a>
      <br />
      <strong><a href="https://give.vn/kiem-tra-sao-ke">47-Bank Browser-Local Statement Checker</a></strong> (<code>/kiem-tra-sao-ke</code>)<br />
      Verify CSV, XLSX, and PDF bank statements 100% inside the browser with zero server file uploads.
    </td>
    <td width="50%" valign="top">
      <a href="https://give.vn/kiem-tra-ai">
        <img src="docs/assets/ai-trust-checker.jpg" alt="4-Layer AI Vision and DOSafe Trust Checker" width="100%" />
      </a>
      <br />
      <strong><a href="https://give.vn/kiem-tra-ai">4-Layer AI &amp; DOSafe Trust Checker</a></strong> (<code>/kiem-tra-ai</code>)<br />
      Cross-checks charity posts, bank accounts, and images across deterministic rules, DOSafe intelligence, and DOS Claw.
    </td>
  </tr>
</table>

---

## Core Capabilities

### Donors & Backers

- **Direct VietQR & Live Tracking:** Unique `GV...` transfer codes, automatic
  bank-statement reconciliation, printable A4 verification receipts, and
  voluntary monthly giving plans.
- **47-Bank Browser-Local Statement Checker ([`/kiem-tra-sao-ke`](https://give.vn/kiem-tra-sao-ke)):**
  Inspect CSV, XLSX, and PDF statements entirely in the browser with zero server
  upload, plus exportable audit summaries.
- **SHA-256 Decree 93 Dossier Verifier ([`/minh-bach`](https://give.vn/minh-bach)):**
  One-click Decree 93 `.zip` transparency archives (`MANIFEST.txt` + Web Crypto
  SHA-256 verification) alongside the live open platform ledger.
- **4-Layer AI & DOSafe Trust Checker ([`/kiem-tra-ai`](https://give.vn/kiem-tra-ai)):**
  Screens charity calls, bank accounts, and photos against deterministic rules,
  DOSafe entity intelligence, and DOS Claw analysis.

### Organizers & NGOs

- **Guided Studio & Planning Tools:** Structured campaign studio
  ([`/tao-chien-dich`](https://give.vn/tao-chien-dich)), budget & milestone
  planner ([`/du-toan`](https://give.vn/du-toan)), and browser-local VietQR
  poster studio ([`/tao-poster-qr`](https://give.vn/tao-poster-qr)).
- **Decree 93/2021 & Decree 13/2023 Compliance:** Interactive compliance
  checklists, Art. 17/19 public report templates
  ([`/nghi-dinh-93`](https://give.vn/nghi-dinh-93)), and browser-local PII
  detection & masking before publishing updates or evidence.
- **DOS Claw AI Coaches:** Campaign writing coach, disbursement evidence
  assistant, update coach, and closing impact report coach backed by
  deterministic local fallbacks.

### Corporate Sponsors (CSR 1:1)

- **Verified 1:1 Matching Pledges ([`/doanh-nghiep`](https://give.vn/doanh-nghiep)):**
  Corporate sponsors match public donations 1:1 with transparent progress badges
  and zero double counting on bank-statement reconciliation.
- **CSR Proposal Generator ([`/de-xuat-csr`](https://give.vn/de-xuat-csr)):**
  Interactive VND matching calculator and downloadable proposal deck for CSR
  teams and NGO partners.

### Trust, Security & AI Protection

- **Durable Rate Limiting & Edge WAF:** Cross-instance PostgreSQL daily/window
  rate limiting paired with Vercel Edge WAF 429 protection on public and AI
  endpoints.
- **Strict RLS & Co-Organizer Isolation:** Every user query runs through
  caller-authenticated `dbAs(token)` under Supabase RLS; `#264` strictly
  isolates financial workbenches and exports from co-organizer editors.
- **Zero Vercel AI Gateway Spend:** 100% routed through first-party **DOS Claw**
  (ES256 app assertions) and deterministic local fallbacks.

---

## Architecture & Zero-Custody Money Flow

```mermaid
flowchart LR
  D["Donor / Backer"] -->|"Direct VietQR (GV... code)"| B["Campaign Receiving Bank Account"]
  B -->|"CSV / XLSX / PDF (47 NAPAS banks)"| R["Give Reconciliation Engine<br/>(BigInt VND · Next.js 16)"]
  R -->|"Atomic RPCs (SECURITY DEFINER)"| DB[("Shared DOS Supabase<br/>give schema + RLS")]
  DB -->|"Anonymous dbAs() + CDN"| P["Public Ledger & SHA-256<br/>Decree 93 Dossier (/minh-bach)"]
```

- **Bank statement as source of truth:** Contributions are marked received only
  when matched against real bank transactions in `give.bank_transactions` and
  recorded in the append-only `give.ledger_entries` ledger.
- **Database DDL boundary (`DOS/DOS.Me`):** All `give` schema migrations and
  pgTAP database suites live exclusively in `DOS/DOS.Me`
  (`supabase/migrations/*give*`, `supabase/tests/database/give_*.test.sql`).
  This repository never modifies database DDL and never uses local Docker or
  local Supabase — migration replay and pgTAP suites run in GitHub CI on the
  `DOS/DOS.Me` PR.

---

## Tech Stack & Repository Structure

| Layer              | Technology                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| Web App            | Next.js 16 (App Router, `src/proxy.ts`), React 19, TypeScript 6                                        |
| Styling & UI       | Tailwind CSS 4, Radix UI primitives, `cva`, Give semantic tokens ([`DESIGN.md`](DESIGN.md))            |
| Data & Auth        | Shared DOS Supabase (`give` schema, strict RLS), DOS.Me OAuth 2.1 (PKCE + `__Host-` cookies)           |
| Statements & Media | `pdfjs-dist`, `read-excel-file`, `uqr` (VietQR), `sharp` (WebP EXIF stripping), zero-dep PKZIP/SHA-256 |
| AI & Anti-Fraud    | DOS Claw (ES256 app auth), DOSafe entity risk API, deterministic browser-local fallbacks               |
| Tooling & Hosting  | pnpm 10 workspaces, Turborepo, Node 24, Vitest, ESLint, Prettier, Vercel (`sin1` Singapore)            |

```text
.
├── apps/web/              Next.js 16 web application (@give/web)
│   ├── src/app/           App Router pages, server actions, route handlers & crons
│   ├── src/components/    Shared UI primitives (ui/) and domain feature components
│   ├── src/lib/           Auth, Supabase RLS helpers (dbAs), BigInt math, parsers & tests
│   └── src/server/        Server-only money, inbound, DOS Claw, DOSafe & rate-limit logic
├── docs/                  Technical design, roadmap, PO config, research & README assets
│   ├── assets/            Hero banner and live give.vn product screenshots
│   ├── Give-Technical-Design.md
│   ├── Platform-Roadmap.md
│   └── product-owner-config.md
├── AGENTS.md              Repository-wide agent rules (no local Docker/Supabase, UI standards)
├── CHANGELOG.md           Complete release history for give.vn and beta.give.vn
└── DESIGN.md              Design system tokens, typography, spacing & component rules
```

---

## Quick Start & Local Development

Prerequisites: **Node 24** (`.nvmrc`) and **pnpm 10** (`corepack`). No local
Docker or local Supabase container is needed.

```sh
nvm use                                        # Node 24 (see .nvmrc)
corepack enable                                # pnpm 10 from packageManager
pnpm install
cp apps/web/.env.example apps/web/.env.local   # fill in environment variables
pnpm dev                                       # http://localhost:3000
```

Verification suite (identical to GitHub Actions CI `Lint` + `Build all apps`):

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

`pnpm build` and `pnpm test` require no live secrets; CI builds cleanly with
placeholder values.

---

## Configuration & Operations

<details>
<summary><strong>Environment Variables Reference</strong></summary>

Set these in `apps/web/.env.local` locally and in the Vercel project for
deployed environments (never commit real secrets). `NEXT_PUBLIC_*` variables are
inlined at build time. Give runs on **DOS Claw** and deterministic fallbacks
with zero Vercel AI Gateway dependency.

| Variable                                                           | Scope       | Description                                                                                                                                                                |
| ------------------------------------------------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                         | public      | Shared DOS Supabase project URL.                                                                                                                                           |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                                    | public      | Supabase publishable/anon key; all user queries run under RLS via `dbAs()`.                                                                                                |
| `NEXT_PUBLIC_SITE_URL`                                             | public      | Canonical origin (e.g. `http://localhost:3000` or `https://give.vn`). Leave unset on Vercel previews to use each preview origin.                                           |
| `SUPABASE_SERVICE_ROLE_KEY`                                        | server only | Privileged server operations RLS intentionally denies to clients (media upload after ownership check, money RPCs, outbox, crons).                                          |
| `OIDC_ISSUER`                                                      | server only | `https://<project-ref>.supabase.co/auth/v1` (DOS.Me Supabase OAuth 2.1 server).                                                                                            |
| `OIDC_CLIENT_ID`                                                   | server only | Confidential OAuth client ID registered with `<origin>/auth/callback` redirect URIs.                                                                                       |
| `OIDC_CLIENT_SECRET`                                               | server only | Confidential OAuth client secret (`client_secret_basic`).                                                                                                                  |
| `GIVE_RATE_LIMIT_SECRET`                                           | server only | Required in Production (32+ random chars). HMAC key for guest donation, partner inquiry, AI rate-limit buckets, and signed monthly plan stop links.                        |
| `GIVE_RATE_LIMIT_SECRET_PREVIOUS`                                  | server only | Optional previous HMAC secret during 60-day zero-downtime key rotation for signed monthly plan stop links.                                                                 |
| `GIVE_ASSISTANT_SESSION_SECRET`                                    | server only | HMAC secret signing DOS Claw assistant session tokens (12h TTL; falls back to `DOSCLAW_SESSION_SECRET` or ephemeral CSPRNG if unset).                                      |
| `CRON_SECRET`                                                      | server only | 16+ random chars verified as `Authorization: Bearer <CRON_SECRET>` by all 11 Vercel Cron routes.                                                                           |
| `EMAIL_DELIVERY`, `EMAIL_ALLOWLIST`                                | server only | `smtp` (Production default) or `log` (non-prod default). Non-prod `smtp` delivers only to `EMAIL_ALLOWLIST` recipients.                                                    |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`   | server only | AWS SES SMTP credentials and sender header (e.g. `Give <no-reply@give.vn>`).                                                                                               |
| `EMAIL_LINK_ORIGIN`, `GIVE_CONTACT_EMAIL`                          | server only | Origin for email links (defaults to `NEXT_PUBLIC_SITE_URL`) and partner inquiry destination (defaults to `hi@give.vn`).                                                    |
| `DOSCLAW_AGENT_API_KEY`, `DOSCLAW_AGENT_ID`                        | server only | Recommended self-service DOS Claw Direct Agent API Key (`dos_ag_<16-hex>_<48-hex>`) and agent UUID for `/v1/agent/:agent_id/...` (takes precedence over `/v1/apps` OAuth). |
| `DOSCLAW_API_BASE_URL`                                             | server only | Optional DOS Claw API base URL (defaults to `https://api.dos.ai`; strictly validated to `https://*.dos.ai`).                                                               |
| `DOSCLAW_APP_ID`, `DOSCLAW_KEY_ID`, `DOSCLAW_PRIVATE_KEY_PEM`      | server only | Legacy DOS Claw `/v1/apps` ES256 app assertion credentials (used when `DOSCLAW_AGENT_API_KEY` is unset).                                                                   |
| `DOSCLAW_GRANT_ID`, `DOSCLAW_SUB_ORG`, `DOSCLAW_MEMBER_MODE`       | server only | Legacy DOS Claw `/v1/apps` grant binding, optional sub-org scope, and member-hash mode toggle.                                                                             |
| `DOSAFE_API_BASE_URL`, `DOSAFE_INTERNAL_API_KEY`, `DOSAFE_API_KEY` | server only | DOSafe entity-risk lookup endpoint (defaults to `https://api.dos.ai/v1/dosafe`) and optional bearer/API key auth.                                                          |
| `GIVE_AI_DAILY_CAP_*`                                              | server only | Optional per-feature daily quota overrides for durable PostgreSQL AI rate limits (screening, image scan, chat, coaches, column map).                                       |

</details>

<details>
<summary><strong>Scheduled Jobs &amp; Security Model</strong></summary>

- **Vercel Singapore (`sin1`) & Crons (`apps/web/vercel.json`):** Vercel
  Functions are pinned to Singapore (`sin1`, co-located with Supabase in
  `ap-southeast-1`), and 11 idempotent cron endpoints handle
  campaign activation, ended-campaign finalization, inbound bank-event
  reprocessing, unexplained-outflow reminders, unpaid pledge lapsing and
  reminders, 48h closing-soon notices, monthly plan issuance/notices, and
  transactional email outbox delivery/purging.
- **RLS-First Access & Staff RBAC:** Pages and actions query Supabase as the
  caller (`dbAs(token)`). Staff roles (`moderator`, `finance`, `admin`) live in
  `give.admins` with strict self-review bans enforced in Postgres; non-staff
  receive `404` on `/admin`.
- **Media, Framing & Export Hardening:** Uploads are magic-byte verified
  (JPEG/PNG/WebP, max 4 MB) and re-encoded via `sharp` to strip EXIF metadata.
  Public CDN exports and OG routes are exempt from OIDC refresh in
  `src/proxy.ts` (zero `Set-Cookie`), CSV exports neutralize spreadsheet
  formulas, and `POST /auth/logout` revokes only the local session
  (`scope=local`).

</details>

---

## Documentation

| Document                                                         | Purpose                                                                                                                                                  |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`CHANGELOG.md`](CHANGELOG.md)                                   | Complete version-by-version release history for `give.vn` and `beta.give.vn`, including Production promotions.                                           |
| [`docs/Give-Technical-Design.md`](docs/Give-Technical-Design.md) | Living product, zero-custody money model, state machines, and `give` schema specification.                                                               |
| [`DESIGN.md`](DESIGN.md)                                         | Visual design system, semantic CSS tokens, typography, and component accessibility rules.                                                                |
| [`AGENTS.md`](AGENTS.md)                                         | Engineering guardrails (no local Docker/Supabase, Modern Web Guidance lookup, `shadcn/ui` tokens).                                                       |
| [`docs/Platform-Roadmap.md`](docs/Platform-Roadmap.md)           | Long-term platform milestones and product roadmap.                                                                                                       |
| [`docs/product-owner-config.md`](docs/product-owner-config.md)   | Repository governance, branch workflow (`dev` integration, `main` Production), and [Give Project board](https://github.com/orgs/DOS/projects/10) config. |
