# Give

DOS's crowdfunding platform, Vietnam first, in VND:

- **Give** (`give`): charity campaigns with flexible funding, like GoFundMe.
- **Back** (`back`): reward projects, all-or-nothing; backers pledge first and
  pay only after the goal is reached, like Kickstarter.

The platform never holds money: contributions go straight to each campaign's
receiving account, and Give records, reconciles and publishes them. The design
is in [docs/Give-Technical-Design.md](docs/Give-Technical-Design.md).

## Status

- **Production (`main` -> https://give.vn):** live on Vercel (`metados/give`),
  serving Give v1 + Wave 1/2 + Give v2 (`#313`–`#320`, `PR #330`) + Give v2.1
  Polish (`#331`, PRs `#332` / `#333`, `55f4b60`) + **Give v3 (`#334`–`#338`,
  `PR #352`, `d550b5b`, `DOS/DOS.Me#2127`)**.
- **Beta (`dev` -> https://beta.give.vn):** integration branch targeting the
  shared DOS Supabase Beta project behind Vercel Deployment Protection SSO (each
  PR also gets a Vercel preview). Includes **Give v4 (`#339`, `#353`,
  `#356`–`#360`, `#94` Step 1, PRs `#354`–`#355`, `#361`–`#367` +
  `DOS/DOS.Me#2252`, `#2255`)** — post-funding backer surveys & owner-only
  fulfillment+survey CSV export, multi-photo campaign gallery (up to 8
  captioned photos), quick-pick VND donation amounts & live Vietnamese
  formatting, public statement filter & search aligned with keyset CSV export,
  Organizer Transparency Scorecard on `/u/[handle]`, pre-submission readiness
  checklist & live Markdown Write/Preview editor, Give v3 review follow-ups,
  and the Give tombstone deletion DB trigger. Give v4 is ready for Production
  promotion.

Shipped capabilities:

- **Core platform (M0, M1, M3 & [DESIGN.md](DESIGN.md)):** DOS.Me OAuth 2.1
  login, organizer profiles & verification, campaign drafts and moderation
  review, discovery and campaign pages, `give` VietQR donations, bank statement
  import & reconciliation, public statements, disbursement explanations &
  evidence, receiving-account swaps, refunds & returned transfers, `back`
  pledges, reward tiers and fulfillment.
- **Wave 1 & Wave 2:** public organizer profiles (`/u/[handle]`), pitch videos,
  milestone unlock notes, co-organizer editor invites (`/invites/[token]`),
  privacy-safe campaign analytics, comments with 1-level replies & moderation
  (`/admin/reports/comments`), monthly recurring donation plans
  (`/plans/stop`), and the transactional email outbox & unsubscribe flow
  (`/admin/emails`, `/email/unsubscribe`).
- **Give v2 (`#313`–`#320`) & Give v2.1 (`#331`):** viral sharing (dynamic
  Open Graph cards, downloadable QR posters, shareable thank-you cards),
  transparency moat (3-second transparency summary box, milestone-linked
  disbursement evidence, closing impact reports), campaign & organizer follows
  with pre-launch `"Sắp ra mắt"` notify-me teasers and donor impact summary,
  structured campaign FAQs & draft duplication, Early Bird time-limited &
  slot-capped reward tiers, Discovery 2.0 quick filters & verified statement
  freshness, peer-to-peer campaign ambassadors (`?ref=` links, opt-in
  leaderboard, `/me` links summary & leaderboard visibility toggle), moderated
  donor wishes wall with heart reactions & staff queue (`/admin/reports/wishes`),
  and Sprint 5 P3 polish (`#331`).
- **Give v3 (`#334`–`#338`, on Production via `PR #352`):** dynamic SEO growth
  engine (`robots.txt`, `sitemap.xml`, `WebSite`/`FAQPage`/`ProfilePage`
  JSON-LD), clickjacking-safe `/embed/[slug]` campaign widget & copyable
  `<iframe>` snippet, formula-safe statement CSV export
  (`/campaigns/[slug]/statement/export`) & print-friendly PDF view, quick-start
  Vietnamese campaign templates on `/start`, and followed campaigns &
  organizers hub (`/me/following`) with automated 48h closing-soon in-app
  reminders (`/api/cron/remind-closing`).
- **Give v4 (`#339`, `#353`, `#356`–`#360`, on Beta / `dev`, ready for
  Production):** post-funding backer surveys for `back` projects
  (`/me/campaigns/[id]/fulfillment/survey`, `/me/pledges/[code]#khao-sat`,
  `'survey_ready'` notices, pending-survey banners, and owner-only keyset CSV
  export at `/me/campaigns/[id]/fulfillment/export`), multi-photo campaign
  gallery (up to 8 captioned photos via `give.campaign_media`), quick-pick VND
  donation amounts & live Vietnamese formatting on Donate/Monthly forms with
  `min_contribution` filtering, public statement filter & search (milestone,
  category, Vietnam `+07:00` date range, keyword search) aligned with keyset
  CSV export, Organizer Transparency Scorecard on `/u/[handle]`, pre-submission
  readiness checklist & live Markdown Write/Preview toggle in the campaign
  editor, Give v3 review follow-ups (`#353`), and Give tombstone deletion DB
  trigger (`#94` Step 1, `DOS/DOS.Me#2255`).

Full release history and Production promotions are tracked in
[CHANGELOG.md](CHANGELOG.md).

## Stack

- `apps/web`: Next.js 16 (App Router, `src/proxy.ts`), React 19, Tailwind 4,
  Vitest.
- pnpm 10 workspaces + Turborepo, Node 24.
- Data: the shared DOS Supabase project, schema `give`. **All DDL lives in
  DOS-Me** (`supabase/migrations/*give*`); this repository never changes the
  schema.
- Login: DOS.Me through the shared Supabase OAuth 2.1 server (authorization
  code + PKCE, nonce-checked `id_token`, httpOnly `__Host-` cookies).

## Getting started

```sh
nvm use            # Node 24 (see .nvmrc)
corepack enable    # pnpm from packageManager
pnpm install
cp apps/web/.env.example apps/web/.env.local   # then fill in the values below
pnpm dev           # http://localhost:3000
```

Checks (the same ones CI runs):

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

`pnpm build` and `pnpm test` need no secrets; CI builds with placeholder
values.

## Environment

Set these in `apps/web/.env.local` locally and in the Vercel project for
deployed environments. Never commit real values. `NEXT_PUBLIC_*` values are
inlined at build time, so changing one needs a rebuild.

| Variable                        | Where       | What                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | public      | The DOS Supabase project URL.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public      | The project's anon (publishable) key. Every user query runs under RLS with the user's own token.                                                                                                                                                                                                                                                                                                                                                           |
| `NEXT_PUBLIC_SITE_URL`          | public      | The canonical origin, e.g. `http://localhost:3000`. Login always runs here and the OAuth `redirect_uri` is built from it, never from the Host header. Leave it unset on Vercel previews to use each preview's own origin.                                                                                                                                                                                                                                  |
| `SUPABASE_SERVICE_ROLE_KEY`     | server only | Server-side writes and reads that RLS does not allow the user (media uploads after an ownership check, money RPCs, cron routes). Never expose it.                                                                                                                                                                                                                                                                                                          |
| `OIDC_ISSUER`                   | server only | `https://<project-ref>.supabase.co/auth/v1`, the Supabase OAuth 2.1 server.                                                                                                                                                                                                                                                                                                                                                                                |
| `OIDC_CLIENT_ID`                | server only | The OAuth client registered for Give.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `OIDC_CLIENT_SECRET`            | server only | That client's secret (confidential client, `client_secret_basic`).                                                                                                                                                                                                                                                                                                                                                                                         |
| `GIVE_RATE_LIMIT_SECRET`        | server only | Required in Production, at least 32 random characters. HMAC secret for the guest donation rate-limit keys (keyed hashes of the visitor's address and IPv6 /48; addresses are never stored). Previews fall back to `SUPABASE_SERVICE_ROLE_KEY`. Keys are sent only on Vercel production and preview deployments, whose proxy sets the address headers; elsewhere, or without the secret, guests share one bucket per campaign and Production logs an error. |
| `CRON_SECRET`                   | server only | At least 16 random characters. Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`.                                                                                                                                                                                                                                                                                                                                                              |

The OAuth client needs the redirect URI `<origin>/auth/callback` for every
origin that signs in (localhost, previews, Production); with
`NEXT_PUBLIC_SITE_URL` set, that is `${NEXT_PUBLIC_SITE_URL}/auth/callback`. Without the OIDC
values the site still renders, and "Đăng nhập" reports that login is not
configured.

### Staff

Staff are rows in `give.admins` (`role` = `moderator`, `finance`, or `admin`).
Bootstrap the first `admin` through a reviewed DOS-Me migration or the Supabase
SQL editor; admins can then grant, change, or revoke roles with full audit
logging at `/admin/roles` (the last admin cannot be removed). Staff open
`/admin`; everyone else gets a 404 there. Staff never review their own
campaigns or money actions, and the database enforces that too.

### Cron

`apps/web/vercel.json` schedules eleven Vercel Cron routes (all require
`Authorization: Bearer $CRON_SECRET` of at least 16 characters and refuse
everything when it is unset; Vercel's Hobby plan runs crons at most daily, so
use Pro for sub-daily schedules):

- `GET /api/cron/activate` (`*/5 * * * *`): runs
  `give.activate_scheduled_campaigns()` so approved campaigns go live at their
  start time (a campaign approved after its start time goes live immediately).
- `GET /api/cron/finalize-ended` (`*/5 * * * *`): runs
  `give.finalize_ended_campaigns()` to close live give campaigns and settle
  back projects past their end time.
- `GET /api/cron/reprocess-inbound` (`*/5 * * * *`): retries pending inbound
  events (webhooks, statement imports) through their channel processor in
  `src/server/inbound` and records outcomes via `give.complete_inbound_event()`.
- `GET /api/cron/remind-unexplained` (`0 2 * * *`): reminds organizers about
  unexplained outgoing transactions.
- `GET /api/cron/lapse-pledges` (`0 * * * *`): lapses unpaid pledges past their
  payment window on succeeded back projects.
- `GET /api/cron/remind-pledges` (`30 * * * *`): sends payment reminders for
  open due pledges on succeeded back projects.
- `GET /api/cron/remind-closing` (`20 * * * *`): runs
  `give.remind_closing_campaigns()` in bounded batches (`MAX_BATCHES = 5`,
  `LIMIT 10000` per batch) to insert deduplicated in-app
  `campaign_closing_soon` notices only (never `give.outbox` emails) for
  un-supporting followers (net of refunds, excluding organizers, active/paid
  pledges, and active monthly plans) of live campaigns ending within 48 hours
  (`payments_stopped_at IS NULL`, ordered `ends_at ASC, c.id ASC, u.id ASC`,
  `#337`).
- `GET /api/cron/send-outbox` (`* * * * *`): dispatches queued transactional
  emails from `give.outbox` with retry/backoff and hold handling.
- `GET /api/cron/purge-outbox` (`15 3 * * *`): clears addresses/payloads on
  settled (>30 days) and deleted-account outbox records (retaining idempotency
  rows) and deletes expired guest tracking tokens.
- `GET /api/cron/issue-plan-donations` (`10 * * * *`) &
  `GET /api/cron/plan-notices` (`*/10 * * * *`): monthly plans
  (DOS/Give#276). Each database function handles one plan per call; the route
  sweeps with `p_after` until no rows remain or 45 seconds pass, so overlapping
  or retried runs stay idempotent. Reminder stop links are signed with
  `GIVE_RATE_LIMIT_SECRET` under a dedicated label (required in Production, at
  least 32 characters; previews and local runs fall back to the service-role
  key), and the database keeps only the token hash. To rotate the secret
  without breaking links already sent (60 days), set the old value as
  `GIVE_RATE_LIMIT_SECRET_PREVIOUS` until they expire.

## Routes

| Route                                                                                                             | Who                  | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                                                                               | everyone             | Home: hero statement receipt card, trending campaigns, Discovery 2.0 highlight strips (`Sắp đạt mục tiêu`, `Minh bạch sao kê gần đây`), `WebSite`/`SearchAction` JSON-LD (`#334`), and campaign types.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/robots.txt`                                                                                                     | everyone             | Dynamic crawler policy allowing `/` and `/media/public/`, disallowing `/admin`, `/me`, `/api`, `/auth`, `/donations`, `/plans`, `/email`, `/invites`, and `/start` (leaving `/embed` crawlable so search engines can read its `noindex` metadata), and advertising `/sitemap.xml` when `NEXT_PUBLIC_SITE_URL` is set (`#334`, `#353`).                                                                                                                                                                                                                                                                                                                                                          |
| `/sitemap.xml`                                                                                                    | everyone             | Dynamic sitemap built strictly via anonymous `dbAs()` covering `/`, `/campaigns`, up to 5,000 visible campaigns, public `/campaigns/[slug]/statement` URLs (`isPublicStatus` only), and navigable `/u/[handle]` organizer profiles (`#334`).                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/campaigns`                                                                                                      | everyone             | Discovery: filter by type, category, status (including `prelaunch` `"Sắp ra mắt"`), quick filters (`ending_soon`, `almost_funded`, `recently_audited`), sort, and search.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/campaigns/[slug]`                                                                                               | everyone             | Public campaign / project page (and preview for organizer, accepted co-organizers, and staff): story, pitch video, multi-photo gallery (`#356`, up to 8 captioned photos), quick-pick VND Donate/Monthly forms with live formatting (`#357`), transparency summary box, milestone evidence timeline, FAQs, closing impact report, statement preview, ambassador modal & opt-in leaderboard, donor wishes wall (`#tuong-loi-chuc`) with heart reactions & reporting, comments (1-level replies & reporting), public team, follow button, QR poster, `"Nhúng vào website / báo chí"` `<iframe>` embed disclosure (`#335`), `BreadcrumbList` & `FAQPage` JSON-LD (`#334`), and campaign reporting. |
| `/campaigns/[slug]/opengraph-image`                                                                               | everyone             | Dynamic 1200×630 PNG Open Graph card rendered with local bundled Be Vietnam Pro fonts (404 on non-public/suspended campaigns; `no-store` when totals lookup fails).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/campaigns/[slug]/statement`                                                                                     | everyone             | Full public bank statement (filterable by all, in, out, unexplained, plus milestone, disbursement category, Vietnam `+07:00` date range, and keyword search `#358`) with explained disbursements, public evidence photos, filter-aligned `"Tải CSV sao kê"` export link, and print-friendly PDF view (`"In / Lưu PDF"`, `.print-only` summary header, `@media print` styling, `#336`).                                                                                                                                                                                                                                                                                                          |
| `/campaigns/[slug]/statement/export`                                                                              | everyone             | Formula-safe RFC-4180 CSV download (`UTF-8 BOM`, deterministic keyset pagination `#353` up to 5,000 rows, aligned with statement filter/search params `#358`, `X-Statement-Truncated: true` when truncated, `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, `noindex`) for public campaigns (`isPublicStatus`, `#336`).                                                                                                                                                                                                                                                                                                                                                       |
| `/campaigns/[slug]/pledge`                                                                                        | signed in            | Back-project pledge creation, tier change (including Early Bird tiers), and cancellation; preserves optional `?tier=` and `?ref=`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/donations/[code]`, `/donations/[code]/track`                                                                    | donor / token holder | VietQR donation transfer instructions, live reconciliation status tracking, and shareable thank-you card.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/embed`, `/embed/[slug]`                                                                                         | everyone             | Chrome-free, strictly read-only embeddable campaign widget (`?theme=light`, `dark`, or `auto`, `?compact=1`, sanitized `?ref=`) via anonymous `dbAs()`; `/embed` and deeper paths (`/embed/[slug]/...`) render `EmbedNotFoundCard` (`#335`).                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/u/[handle]`                                                                                                     | everyone             | Public organizer profile (bio, verification status, Organizer Transparency Scorecard `#359`, handle-only follow button, `ProfilePage` JSON-LD `#334`, and public/pre-launch campaigns).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/start`                                                                                                          | signed in            | Organizer profile setup and new campaign draft creation with optional quick-start Vietnamese campaign templates (`blank` plus 4 curated presets pre-filling type, suggested category, suggested goal, summary, story, and starter FAQs with funding-model type guards, `#338`, `#353`).                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/me`                                                                                                             | signed in            | Organizer public profile editor (`handle` and `bio`, preserving verification status), verification summary, and `"Liên kết đồng hành của tôi"` ambassador links with leaderboard visibility toggle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/me/contributions`                                                                                               | signed in            | Donor donation & pledge history, pending backer survey banners (`#339`), monthly recurring plans, donor impact summary card (linking to `/me/following`, `#337`), and shareable thank-you cards.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/me/following`                                                                                                   | signed in            | Followed campaigns and handle-only organizers hub with pre-launch masking, `"Đã ủng hộ"` badges, and unfollow actions (`#337`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/me/pledges/[code]`                                                                                              | signed in            | Backer's individual pledge details, VietQR payment instructions when due, post-funding `"Khảo sát nhận quà"` survey response form (`#khao-sat`, `#339`), and reward fulfillment status.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/me/notices`                                                                                                     | signed in            | In-app notification inbox (review decisions, launches, updates, pledges, `'survey_ready'` backer survey notices `#339`, `campaign_closing_soon` 48h reminders `#337`, moderation inquiries).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/me/accounts`                                                                                                    | signed in            | Organizer receiving bank accounts: declare, verify via test transfer, and manage bindings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/me/statements`, `/me/statements/[batchId]`                                                                      | signed in            | Organizer bank statement file upload (CSV/XLSX) and import batch status.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/me/campaigns`                                                                                                   | signed in            | Organizer's owned campaigns (with draft duplication) and accepted co-organizer (editor) campaigns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/me/campaigns/[id]`                                                                                              | owner / co-organizer | Campaign editor (pre-submission readiness checklist & live Markdown Write/Preview `#360`, content, cover, multi-photo gallery `#356`, pitch video, milestones, reward tiers / Early Bird, FAQs, monthly plans, pre-launch opt-in, updates, closing impact report); owner-only tabs for `Thống kê` analytics (`?tab=analytics`) and `Đội ngũ` co-organizer invites (`?tab=team`), receiving account / swap requests, and lifecycle actions.                                                                                                                                                                                                                                                      |
| `/me/campaigns/[id]/unmatched`                                                                                    | the owning organizer | Manual matching of unmatched incoming bank transactions for a campaign.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/me/campaigns/[id]/disbursements`                                                                                | the owning organizer | Outgoing transaction explanations, evidence uploads, and milestone linking.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/me/campaigns/[id]/fulfillment`                                                                                  | the owning organizer | Reward fulfillment tracking for succeeded back projects, survey summary & inline backer answers, and links to Survey Builder & CSV export (`#339`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/me/campaigns/[id]/fulfillment/survey`                                                                           | the owning organizer | Owner-only post-funding backer survey builder (up to 15 text/textarea/choice questions, draft/publish/close lifecycle, answered question/option locking, `#339`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/me/campaigns/[id]/fulfillment/export`                                                                           | the owning organizer | Owner-only formula-safe RFC-4180 CSV download of paid backer fulfillment + published survey responses (`UTF-8 BOM`, keyset pagination up to 10,000 rows, `X-Export-Truncated: true`, `private, no-store`, `no-referrer`, `noindex`, `#339`).                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/invites/[token]`                                                                                                | signed in            | Single-use co-organizer invite preview and acceptance (`no-referrer`, `no-store`, `noindex`; guests are prompted to sign in).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/admin`                                                                                                          | moderators, admins   | Campaign review queue (approve, request changes, pre-launch recovery) and organizer identity verification.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/admin/accounts`                                                                                                 | finance, admins      | Receiving-account verification and enable/disable controls.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/admin/account-swaps`                                                                                            | finance, admins      | Review queue for mid-campaign receiving-account swap requests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/admin/statements`                                                                                               | finance, admins      | Statement import review queue, ambiguous row resolution, trust restoration, and daily review thresholds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/admin/unmatched`                                                                                                | finance, admins      | Unmatched/explained incoming bank transaction queue (corrections, return-to-unmatched).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/admin/own-transfers`                                                                                            | finance, admins      | Pairing of own-account transfers between old and new accounts after an approved swap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/admin/inbound`                                                                                                  | finance, admins      | Parked inbound events queue (retry or dismiss with audit note).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/refunds`, `/admin/refunds/[id]`                                                                           | finance, admins      | Refund tracking and bank returned-transfer linking.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/admin/payment-requests`                                                                                         | moderators, admins   | Stop/resume payment requests on succeeded back projects.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/admin/evidence`                                                                                                 | moderators, admins   | Disbursement evidence moderation (hide/unhide with audit trail).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/admin/reports`                                                                                                  | moderators, admins   | Campaign report queue: ask the organizer, dismiss reports, suspend campaigns, or stop payment requests; no self-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/admin/reports/comments`                                                                                         | moderators, admins   | Reported campaign comments queue: hide/unhide comments, dismiss reports, and view moderation history; no self-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/admin/reports/wishes`                                                                                           | moderators, admins   | Reported donor wishes queue: hide/restore wishes and dismiss reports; no self-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/admin/emails`                                                                                                   | admins               | Transactional email outbox status, held/retrying/dead queues, and manual retries.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/admin/roles`                                                                                                    | admins               | Staff role management (`moderator`, `finance`, `admin`) with audit history.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/api/analytics/event`                                                                                            | everyone (`POST`)    | Privacy-safe same-origin campaign view and share-click event ingestion (bot-filtered, referrer-sanitized, rate-limited).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/api/contributions/status`                                                                                       | donor / token holder | Live status polling for donation/pledge transfer tracking.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/api/cron/activate`, `/api/cron/finalize-ended`, `/api/cron/reprocess-inbound`                                   | Vercel Cron          | Scheduled campaign activation, ended-campaign finalization/settlement, and inbound event reprocessing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/api/cron/remind-unexplained`, `/api/cron/lapse-pledges`, `/api/cron/remind-pledges`, `/api/cron/remind-closing` | Vercel Cron          | Unexplained-outflow reminders, unpaid pledge lapsing, pledge payment reminders, and hourly 48h closing-soon follower reminders (`#337`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/api/cron/send-outbox`, `/api/cron/purge-outbox`                                                                 | Vercel Cron          | Transactional email outbox delivery and expired outbox cleanup.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/api/cron/issue-plan-donations`, `/api/cron/plan-notices`                                                        | Vercel Cron          | Monthly plans: monthly donation issuance, end-of-plan closure, and donor reminders.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/plans/stop`, `/api/plans/stop`                                                                                  | –                    | Stop link of monthly plan reminders: the page asks first (`GET` changes nothing); `POST` or one-click `List-Unsubscribe` (RFC 8058) stops the plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/email/unsubscribe`, `/api/email/unsubscribe`                                                                    | –                    | Email unsubscribe link: `GET` asks first; `POST` or one-click `List-Unsubscribe` (RFC 8058) updates preferences.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/media/public/...`, `/media/private/...`, `/media/public/evidence/...`, `/media/evidence/...`                    | –                    | Cover, campaign gallery (`#356`), and disbursement evidence images from the private `give-media` bucket, served after visibility/access checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/auth/login`, `/auth/callback`, `/auth/logout`                                                                   | –                    | DOS.Me OAuth 2.1 login and local-scope logout flow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Security model

- Pages and server actions talk to Supabase as the signed-in user (`dbAs(token)`
  in `src/lib/supabase.ts`); PostgREST verifies the token and RLS decides what
  each person can read and write. Status changes go only through
  `give.transition_campaign()`.
- Clients may select every `give.campaigns` column except `organizer_id` and
  `review_note`; the organizer and staff read full rows through the
  `give.managed_campaigns()` RPC (`src/lib/campaigns.ts`).
- The service role (`dbService()`) is used only for server-side operations RLS
  intentionally does not grant to clients: storing cover/evidence media after
  verifying ownership under RLS, serving verified cover/evidence objects,
  invoking privileged money RPCs after verifying the caller's JWT with `dbAs()`,
  reading/sending the email outbox, and running cron routes.
- Uploaded files are checked by their bytes (JPEG, PNG, WebP; at most 4 MB),
  not by name or browser-sent type, then re-encoded to WebP with `sharp`, which
  drops EXIF metadata such as GPS position before the image is public.
- The `give-media` bucket is private. Active covers and campaign gallery photos
  (`sort_order >= 1`, `#356`) are served by `/media/public/...` (only when an
  anonymous visitor could see the campaign, enforced at app level in
  `src/lib/cover-route.ts`; cacheable, and the only image URLs the optimizer
  accepts) and `/media/private/...` (the organizer, accepted co-organizers, and
  staff, from their session, never cached), see `src/lib/cover-urls.ts`. A
  draft's cover or gallery photo is not reachable by URL before review.
- Campaign stories are Markdown rendered without raw HTML or images.
- Framing & proxy isolation (`apps/web/next.config.ts`, `apps/web/src/proxy.ts`,
  `apps/web/src/app/layout.tsx`): `next.config.ts` sets `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, and
  `Referrer-Policy: strict-origin-when-cross-origin` across all non-embed routes
  (`"/((?!embed(?:/|$)).*)"`), while `/embed/:path*` sets
  `Content-Security-Policy: frame-ancestors *` without `X-Frame-Options` (`#335`).
  `proxy.ts` sets the internal `x-give-embed: "1"` header exclusively on
  lowercase `/embed` and `/embed/*` without touching cookies or OIDC refresh
  (`RootLayout` exits before `getSession()` and `unreadNotices()` when
  `x-give-embed === "1"`), neutralizes any spoofed `x-give-embed` header to
  `"0"` everywhere else, and rejects mixed-case `/Embed*` paths with `404`,
  `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`,
  and `X-Robots-Tag: noindex, nofollow`. `proxy.ts` also excludes `/robots.txt`,
  `/sitemap.xml`, `/campaigns/*/statement/export`, `/api/cron`,
  `/api/analytics/`, `/auth/`, and `/media/public/` so cached public responses
  never carry rotated `Set-Cookie` headers (`#334`, `#336`).
- CSV formula neutralization & JSON-LD escaping: `src/lib/csv.ts` neutralizes
  spreadsheet formula injection across leading `=`, `+`, `-`, `@`, `\t`, `\r`,
  and `\p{Cc}` / `\p{Cf}` / `\s` prefixes on both
  `/campaigns/[slug]/statement/export` (`#336`, keyset-paginated `#353`,
  filter-aligned `#358`) and owner-only `/me/campaigns/[id]/fulfillment/export`
  (`#339`, strictly under `dbAs(token)` with `private, no-store`,
  `no-referrer`, and `noindex`), while `safeJsonLd` (`src/lib/jsonld.ts`)
  escapes `<`, `\u2028`, and `\u2029` inside inline
  `<script type="application/ld+json">` tags (`#334`).
- Logout (`POST /auth/logout`, same-origin only) ends the session at the
  issuer before it clears Give's cookies, so a copied refresh token stops
  working. The Supabase OAuth server publishes no RFC 7009
  `revocation_endpoint`, so Give calls Supabase Auth's
  `POST <OIDC_ISSUER>/logout?scope=local` with the session's access token
  (refreshed first if it has expired or is about to) and the anon key. That
  deletes only this login's session and its refresh tokens; the user stays
  signed in to other DOS apps. A token without a `session_id` claim is never
  sent, because Supabase would then sign the user out everywhere. Both calls
  share a 5-second deadline and never follow redirects. If revocation fails,
  the cookies are still cleared and the failure is logged as
  `auth.logout.revoke_failed` with a reason, never a token
  (`src/lib/auth/logout.ts`). A refresh token the issuer reports as already
  dead counts as nothing to revoke.

## Repository

```
apps/web/          Next.js app
  src/app/         routes (pages, server actions, route handlers)
  src/components/  shared UI
  src/lib/         auth, data layer (campaigns.ts), helpers and their tests
DESIGN.md          design system tokens, typography, spacing and component rules
docs/              technical design, roadmap, product-owner config and research
  Give-Technical-Design.md
  Platform-Roadmap.md
  product-owner-config.md
  research/
```

Work is tracked on the [Give Project board](https://github.com/orgs/DOS/projects/10);
PRs target `dev`, and `main` is Production.
