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
  Polish (`#331`, PRs `#332` / `#333`, `55f4b60`) + Give v3 (`#334`–`#338`,
  `PR #352`, `d550b5b`, `DOS/DOS.Me#2127`) + Give v4 (`#339`, `#353`,
  `#356`–`#360`, `#94` Step 1, `#167`, `PR #369`, `f806de5`,
  `DOS/DOS.Me#2259`) + Give v5 (`#376`–`#380`, `#372`, `PR #387`, `6b426af`,
  `DOS/DOS.Me#2273`) + Give v6 (`#393`–`#397`, `PR #404`, `2369dc9`, 100%
  App-only) + Give v7 (`#405`–`#409`, `PR #416`, `de95508`, 100% App-only) +
  Give v8 (`#417`–`#421`, `PR #428`, `9301deb`, 100% App-only) + Give v9
  (`#429`–`#433`, `PR #440`, `b696731`, 100% App-only) + Give v10
  (`#441`–`#445`, `PR #452`, `edb258b`, 100% App-only) + Give v11
  (`#453`–`#457`, `PR #464`, `1ed81816`, 100% App-only) + Give v12
  (`#465`–`#469`, `PR #476`, `03a44a11`, 100% App-only) + Give v13
  (`#477`–`#481`, `PR #488`, `30869166`, 100% App-only) + Give v14
  (`#489`–`#491`, `PR #495`, `716c022f`, `DOS/DOS.Me#2415`) + Give v15
  (`#496`–`#498`, `#503`–`#505`, `PR #510`, `6de44d9e`, 100% App-only) + Give
  v16 (`#511`–`#513`, `PR #518`, `d69ec082`, 100% App-only) + Give v17
  (`#519`–`#521`, `PR #526`, `31204d0c`, 100% App-only) + Give v18
  (`#527`–`#529`, `PR #534`, `73782139`, 100% App-only) + Give v19
  (`#535`–`#537`, `PR #542`, `a898229e`, 100% App-only) + Give v20
  (`#543`–`#545`, `PR #550`, `0bb652ab`, 100% App-only) + Give v21
  (`#554`–`#558`, `PR #565`, `a187376b`, 100% App-only) + Give v22 (`#566`,
  `#551`–`#553`, `PR #572`, `081d57d2`, 100% App-only) + Give v23
  (`#573`–`#577`, `PR #584`, `8e582261`, 100% App-only) + Give v24
  (`#585`–`#587`, `PR #592`, `61cccb7c`, 100% App-only) + Give v25
  (`#593`–`#595`, `PR #600`, `fbffd2c3`, 100% App-only) + Give v26
  (`#601`–`#602`, `PR #606`, `19932ffb`, 100% App-only) + Give v27
  (`#607`–`#609`, `PR #614`, `151ec16c`, 100% App-only) + Give v28
  (`#615`–`#617`, `PR #622`, `721d6109`, 100% App-only) + Give v29
  (`#623`–`#625`, `PR #630`, `d9185932`, 100% App-only) + Give v30
  (`#631`–`#633`, `PR #638`, `314c1546`, 100% App-only) + Give v31A
  (`#639`–`#641`, `PR #646`, `b49c656f`, 100% App-only) + Give v31B
  (`#647`–`#649`, `PR #654`, `fd7c0940`, 100% App-only) + Give v31C
  (`#655`–`#657`, `PR #662`, `5b6ab42c`, 100% App-only) + Give v32A
  (`#663`–`#665`, `PR #670`, `6d127a0e`, 100% App-only) + Give v32B (`#671`,
  `PR #674`, `41d9d1ab`, 100% App-only) + Give v33 (`#675`–`#678`, `PR #684`,
  `fe8fd6e8`, 100% App-only) + Give v34 (`#686`–`#689`, `PR #695`, `71b8a53d`,
  100% App-only) + **Give v35 (`#696`–`#699`, `PR #705`, `3a8f3a81`, 100%
  App-only)**.
- **Beta (`dev` -> https://beta.give.vn):** integration branch targeting the
  shared DOS Supabase Beta project behind Vercel Deployment Protection SSO (each
  PR also gets a Vercel preview). Includes **Give v36 (`#706`–`#709`, PRs
  `#710`–`#713`, 1-Click Decree 93 Audit Dossier `.zip` Archive + SHA-256
  `MANIFEST.txt` & Browser-Local Verifier on `/minh-bach#kiem-chung-ho-so` —
  100% App-only, zero database changes, zero new npm dependencies)** —
  zero-dependency PKZIP `STORE`/`DEFLATE` + Web Crypto SHA-256 `MANIFEST.txt`
  verifier core (`#706` / `PR #711`), zero-PII `BigInt` Decree 93 dossier
  serializers & anonymous statement snapshot helper (`#707` / `PR #710`),
  anonymous CDN-cacheable `GET /chien-dich/[slug]/bao-cao/export` + `proxy.ts`
  OIDC exemption & 1-click download UI (`#708` / `PR #712`), and browser-local
  `DossierIntegrityVerifier` on `/minh-bach#kiem-chung-ho-so` (`#709` /
  `PR #713`). Give v36 is staged on Beta awaiting owner Production promotion
  approval.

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
- **Give v4 (`#339`, `#353`, `#356`–`#360`, on Production via `PR #369`):**
  post-funding backer surveys for `back` projects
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
- **Give v5 (`#376`–`#380`, `#372`, on Production via `PR #387`):**
  Public Transparency Charter & Live Platform Ledger (`/transparency` with live
  anonymous VND KPIs, Give vs Back flows, Decree 93/2021 trust layers,
  independent CSV/PDF verification guide, Trust & Safety FAQ + `FAQPage`
  JSON-LD, and footer/home/sitemap wiring), supporters-only campaign updates
  (`public` vs `backers` visibility enforced via fail-closed PostgreSQL RLS &
  `give.list_campaign_updates_for_viewer`, `DOS/DOS.Me#2271`) with shareable
  `#cap-nhat-<id>` update permalinks, copy button, and notice deep-linking,
  Organizer Action Center & live campaign health on `/me/campaigns` (owner-only
  financial urgencies & pending fulfillment preserving `#264` co-organizer
  isolation, plus live progress bars), donor contribution filters (`type`,
  `status`, Vietnam `UTC+07:00` `year`), personal formula-safe CSV export
  (`/me/contributions/export`) & printable summary on `/me/contributions`, admin
  operations triage strip & role-scoped live pending queue badges across
  `/admin`, and `@types/node` Node 24 LTS Dependabot parity (`#375`).
- **Give v6 (`#393`–`#397`, on Production via `PR #404`, 100% App-only):**
  disbursement breakdown chart & milestone allocation on
  `/campaigns/[slug]/statement` with click-to-filter category/milestone/unexplained
  links and exact `MoneyTotals.disbursed_amount` parity (`#393` / `PR #399`),
  related live campaigns & donor retention discovery on `/campaigns/[slug]`
  strictly suppressed on preview/halted pages (`#394` / `PR #398`), printable A4
  verified reconciliation receipt on `/donations/[code]` unlocked only for
  reconciled VND donations with strict guest privacy, zero raw banking secrets,
  and non-tax-invoice transparency disclaimer (`#395` / `PR #400`), dynamic
  `1200×630` Open Graph preview cards for `/`, `/transparency`, and
  `/u/[handle]` rendered with bundled local `BeVietnamPro` TTFs (zero external
  fetches/SSRF) and exact `proxy.ts` CDN cache exemption (`#396` / `PR #401`),
  smart notifications inbox on `/me/notices` with unread/topic filters,
  watermark-safe topic-scoped bulk mark-read, and bounded `PGRST103`-safe
  pagination (`#397` / `PR #402`), and security/dependency updates (`next`
  `16.5.0`, `nodemailer` `10.6.3`, `jose` `6.2.19`, `eslint` `10.16.0`,
  `@types/node` `24.19.4`, `#388`–`#392`).
- **Give v7 (`#405`–`#409`, on Production via `PR #416`, 100% App-only):**
  public Verified Organizers Directory on `/organizers` with
  kind/activity/search/sort filters, anonymous 300s cached VND transparency
  scorecards, `CollectionPage`/`ItemList` JSON-LD, and sitemap/footer wiring
  (`#405` / `PR #411`), printable A4 verified backer pledge receipt & thank-you
  card on `/me/pledges/[code]` unlocked only for paid whole-VND pledges with
  honest overpayment/refund disclosure, fail-closed anonymity, and zero
  shipping/banking PII (`#406` / `PR #413`), organizer disbursement workbench on
  `/me/campaigns/[id]/disbursements` with Decree 93/2021 health KPIs, smart gap
  filters, and owner-only zero-PII DDE-safe audit CSV export at
  `/me/campaigns/[id]/disbursements/export` (`#407` / `PR #414`), Following Hub
  2.0 on `/me/following` with bounded fail-isolated live updates stream, impact
  & closing-soon badges, and allowlisted status filters (`#408` / `PR #410`),
  and Organizer Analytics 2.0 on `/me/campaigns/[id]?tab=analytics` with
  VND-only goal-pacing forecast, opt-in ambassador impact attribution, and
  owner-only DDE-safe CSV export at `/me/campaigns/[id]/analytics/export`
  (`#409` / `PR #412`).
- **Give v8 (`#417`–`#421`, on Production via `PR #428`, 100% App-only):**
  printable A4 Decree 93/2021 Campaign Transparency & Closing Dossier on
  `/campaigns/[slug]/report` (strictly anonymous `dbAs()`, zero fabricated
  numbers, published-only closing impact report, linked from
  `TransparencySummaryBox`, `#417` / `PR #424`), clickjacking-safe embeddable
  Verified Organizer Transparency Widget on `/embed/u/[handle]` with copyable
  XSS-escaped `<iframe>` disclosure on `/u/[handle]` and scorecard parity
  (`#418` / `PR #423`), Organizer Unmatched Reconciliation Workbench 2.0 on
  `/me/campaigns/[id]/unmatched` with health KPIs, deterministic candidate
  ranking, URL filters, and owner-only zero-PII DDE-safe audit CSV at
  `/me/campaigns/[id]/unmatched/export` (`#419` / `PR #422`), Backer Fulfillment
  Command Center 2.0 on `/me/campaigns/[id]/fulfillment` with campaign-wide KPI
  strip, `?q=` & `?survey=` filters, and private owner-only paid-pledges-only
  batch-capped A4 packing slips at `/me/campaigns/[id]/fulfillment/packing-slips`
  (`#420` / `PR #425`), and Admin Unified Audit Log Explorer on `/admin/audit`
  with strict `admin`-only RBAC, recursive linear ReDoS-safe PII/secret
  redaction, `PGRST103`-safe pagination, and 5,000-row keyset compliance CSV
  export at `/admin/audit/export` (`#421` / `PR #426`).
- **Give v9 (`#429`–`#433`, on Production via `PR #440`, 100% App-only):**
  Public Open Transparency Data Portal & Downloadable Platform
  Ledger on `/transparency`, `GET /transparency/export` (DDE-safe CSV), and
  `GET /transparency/ledger.json` (versioned schema `1.0` JSON snapshot) via
  strictly anonymous `dbAs()`, honest VND-only totals, `isTruncated` disclosure
  at 5,000 campaigns, fail-closed `503` on errors, and exact `proxy.ts` CDN
  cache exemption (`#429` / `PR #435`), Printable A4/A5 Offline Fundraising Poster
  & Ambassador Standee on `/campaigns/[slug]/poster` (`?ref=`, `?size=a4|a5`)
  with dual SSR vector SVG QR codes (donate link with unique `GV...` code +
  public statement Decree 93 proof, zero raw bank accounts or static VietQR,
  fail-closed live-only gate, `#430` / `PR #434`), Organizer Bank Statement
  Import Hub 2.0, Batch Row Inspector & Zero-PII Audit CSV on `/me/statements`,
  `/me/statements/[batchId]`, and `GET /me/statements/[batchId]/export` with
  per-account freshness strip, 50-row `PGRST103`-safe batch inspector, strict
  owner/finance access (`404` otherwise), and SQL-enforced zero-PII 5,000-row
  keyset CSV (`#431` / `PR #438`), Printable A4 Annual Personal Giving & Impact
  Dossier on `/me/contributions/report` (`?year=YYYY`) with confirmed-only
  `received_amount` totals in Vietnam calendar year bounds, zero shipping/guest
  PII, non-tax-invoice disclaimer & gross-received refund caveat (`#432` /
  `PR #436`), and Organizer Campaign Supporters & Pledges Roster + Zero-PII
  Reconciliation CSV on `/me/campaigns/[id]/supporters` and
  `GET /me/campaigns/[id]/supporters/export` enforcing `#264` owner-only
  isolation, boundary anonymous-supporter masking, fail-closed net-refund
  accounting, `imatch` search, and 5,000-row keyset CSV (`#433` / `PR #437`).
- **Give v10 (`#441`–`#445`, on Production via `PR #452`, 100% App-only):**
  Verified Organizer Transparency Portfolio Dossier & Public
  Ledger CSV on `/u/[handle]/report` and `GET /u/[handle]/ledger.csv` via
  strictly anonymous `dbAs()`, canonical handle validation, fail-closed RPCs,
  honest VND-only portfolio scorecard math, Decree 93/2021 disclaimer, and exact
  `proxy.ts` CDN cache exemption (`#441` / `PR #450`), Public Cause & Category
  SEO Hubs on `/categories` and `/categories/[slug]` with live Decree 93/2021
  VND transparency benchmarks (fail-closed when unavailable), pre-launch
  masking, allowlisted filters, `CollectionPage`/`ItemList`/`BreadcrumbList`
  JSON-LD, `sitemap.xml` registration, and footer navigation (`#442` /
  `PR #449`), Peer-to-Peer Ambassador Hub, Growth Kit & Printable A4 Impact
  Certificate on `/me/ambassadors`, `/me/ambassadors/certificate`, and
  `GET /me/ambassadors/export` with inline display name & opt-in leaderboard
  toggle, copyable share links, A4/A5 QR poster links, embed `<iframe>`
  generator, strict matched-impact certificate unlock (VND > 0 and count > 0),
  and private DDE-safe CSV export (`#443` / `PR #446`), Donor Monthly Recurring
  Giving Hub, 30-Day Reminder Schedule & Plan Ledger CSV on `/me/plans` and
  `GET /me/plans/export` with Vietnam-time (`UTC+07:00`) voluntary reminder
  calendar (Decree 93/2021 Art. 4.3 compliant), direct VietQR links for payable
  current-month donations, bounded 5,000-row keyset scan, and private CSV export
  (`#444` / `PR #447`), and Admin Finance Decree 93 Compliance & Financial Risk
  Radar on `/admin/compliance` and `GET /admin/compliance/export` with strict
  `dbAs` + `FINANCE_ROLES` `404` gate, zero `dbService()`, fail-closed chunked
  RPCs, zero PII, VND-only totals with non-VND disclosure, RBAC-gated
  drill-downs, and private DDE-safe CSV export (`#445` / `PR #448`).
- **Give v11 (`#453`–`#457`, on Production via `PR #464`, 100% App-only):**
  Backer Reward Fulfillment Command Center & Backing Portfolio Hub on
  `/me/pledges` and `GET /me/pledges/export` tracking creative-project pledges,
  reward tiers, shipping/fulfillment progress, pending address surveys, VietQR
  deadlines with `payments_stopped_at` suppression, bounded 5,000-row keyset
  scan, and private DDE-safe CSV export (`#453` / `PR #459`), Organizer
  Multi-Bank Receiving Accounts & Lifecycle Verification Workbench on
  `/me/accounts` and `GET /me/accounts/export` with advisory Decree 93
  legal-name parity checklist, active/historical `account_bindings` lifecycle &
  release-readiness tracker, live `account_swap_requests` history, and masked
  private audit CSV export (`#454` / `PR #460`), Admin Central Financial
  Reconciliation & Unmatched Clearing Workbench 2.0 on `/admin/unmatched` and
  `GET /admin/unmatched/export` with strict `FINANCE_ROLES` `404` gate, zero
  `dbService()`, honest VND-only totals with non-VND disclosure, multi-criteria
  filtering, bounded 5,000-row scan, sanitized zero-PII descriptions, and
  private DDE-safe CSV export (`#455` / `PR #462`), Admin Disbursement Evidence
  & Personal Data Protection Moderation Command Center on `/admin/evidence` and
  `GET /admin/evidence/export` with strict `MODERATION_ROLES` `404` gate,
  RLS-aligned `/media/evidence` vs `/media/public/evidence` previews, Decree
  13/2023 PII redaction checklist, partial-index `hidden = true` scan, bounded
  5,000-row cap, and zero-PII compliance CSV export (`#456` / `PR #458`), and
  Public Campaign Journey, Milestone Roadmap & Updates Hub on
  `/campaigns/[slug]/updates` with viewer-scoped supporter-only teaser privacy
  (zero supporter body leakage, expired-JWT anonymous fallback), pre-launch
  masking, honest VND milestone progress, and `BreadcrumbList`/`CollectionPage`
  `safeJsonLd` (`#457` / `PR #461`).
- **Give v12 (`#465`–`#469`, on Production via `PR #476`, 100% App-only):**
  Admin Refund Lifecycle & Unexplained Outgoing Command Center 2.0 on
  `/admin/refunds` and `GET /admin/refunds/export` with strict `FINANCE_ROLES`
  gate under `dbAs(token)` (zero `dbService()`), SLA aging buckets (`overdue_7d`
  / `warning_3d` / `fresh`), status/aging/search/sort filters, and private
  DDE-safe CSV export (`#465` / `PR #470`), Admin Receiving-Account Verification
  & Governance Workbench 2.0 on `/admin/accounts` and `GET /admin/accounts/export`
  with strict `FINANCE_ROLES` gate under `dbAs(token)` (zero `dbService()`),
  status/kind/search/sort filters, binding health cues, and governance CSV export
  omitting `verification_code` (`#466` / `PR #472`), Admin Inbound Bank Feeds &
  Transactional Email Deliverability Health Monitor 2.0 on `/admin/emails`,
  `GET /admin/emails/export`, `/admin/inbound`, and `GET /admin/inbound/export`
  enforcing `admin`-only strict email masking (`maskEmail` / `maskEmailsInText`)
  and `FINANCE_ROLES` `dbAs(token)` inbound error-category/age triage with zero
  raw payloads (`#467` / `PR #474`), Admin Payment Requests & Fraud-Stop
  Governance Workbench 2.0 on `/admin/payment-requests` and
  `GET /admin/payment-requests/export` with strict `MODERATION_ROLES`
  fail-closed `dbAs(token)` gate, collection-ratio and stopped-duration
  telemetry, `active`/`stopped`/`refund_owed` filters, and zero-PII governance
  CSV export (`#468` / `PR #471`), and Supporter Notification Command Center &
  Action Digest 2.0 on `/me/notices` and `GET /me/notices/export` with
  RLS-scoped `dbAs(token)`, fail-closed `stoppedNoticeCampaigns` CTA
  suppression, urgent-action digest strip, per-topic unread counters,
  7d/30d/90d windows, Vietnamese diacritic-folded search, and bounded 1,000-row
  rendered-only CSV export (`#469` / `PR #473`).
- **Give v13 (`#477`–`#481`, on Production via `PR #488`, 100% App-only):**
  Organizer Campaign Portfolio Command Center 2.0 on `/me/campaigns` and
  `GET /me/campaigns/export` with strict `dbAs(token)` (zero `dbService()`),
  `#264` owner-only isolation preserving co-organizer boundaries, portfolio KPI
  strip, status/type/role/search/sort filters with Vietnamese diacritic folding,
  and private DDE-safe portfolio CSV export (`#477` / `PR #486`), Supporter
  Followed Organizers & Campaign Watchlist Command Center 2.0 on `/me/following`
  and `GET /me/following/export` with RLS-scoped `dbAs(token)`, watchlist KPI
  summary, status/type/supported/search/sort filters, pre-launch total masking,
  and safe public-field watchlist CSV export (`#478` / `PR #485`), Admin
  Account-Swap & Own-Transfer Governance Workbench 2.0 on
  `/admin/account-swaps`, `GET /admin/account-swaps/export`,
  `/admin/own-transfers`, and `GET /admin/own-transfers/export` with strict
  `FINANCE_ROLES` `dbAs(token)` gate (zero `dbService()`), ready/blocked swap
  triage, self-owned conflict cues, own-transfer exposure/leg reconciliation,
  and private DDE-safe CSV exports (`#479` / `PR #484`), Admin Trust & Safety
  Campaign Reports Moderation Workbench 2.0 on `/admin/reports` and
  `GET /admin/reports/export` with strict `MODERATION_ROLES` `dbAs(token)` gate
  (zero `dbService()`), strict reporter anonymity (zero reporter IDs or emails),
  48h/24h SLA buckets, triage/reason/search/sort filters, and bounded 200-item
  governance CSV export (`#480` / `PR #483`), and Admin Staff RBAC Directory &
  Role-Audit Governance Workbench 2.0 on `/admin/roles` and
  `GET /admin/roles/export` with strict `["admin"]`-only `dbAs(token)` gate
  (zero `dbService()`), role capability matrix, role/action/search/sort
  Vietnamese-folded filters, and private staff & role-audit CSV export (`#481` /
  `PR #482`).
- **Give v14 (`#489`–`#491`, on Production via `PR #495`, `DOS/DOS.Me#2415`,
  Corporate Sponsor Matching 1:1 MVP):** Corporate Sponsor Matching 1:1 database
  schema (`give.campaign_sponsor_matches`), zero-custody & zero-double-counting
  bank-statement reconciliation RPCs (`give.reconcile_sponsor_match_transfer`,
  `give.list_public_campaign_sponsor_matches`, `give.list_admin_sponsor_matches`,
  `give.admin_upsert_sponsor_match`, `give.admin_set_sponsor_match_status`),
  `inbound_explanations.kind = 'sponsor_match'`, and 75 pgTAP tests in
  `give_sponsor_matching.test.sql` (`#489` / `DOS/DOS.Me#2415`), Public
  Corporate Sponsor Matching 1:1 Card, interactive impact calculator on
  `/campaigns/[slug]`, Decree 93 Section 2.1 disclosure on
  `/campaigns/[slug]/report`, and `'sponsor_match'` statement label in
  `statement.ts` (`#490` / `PR #492`), and Admin Corporate Sponsor Matching &
  Bank Statement Reconciliation Workbench on `/admin/matches` and
  `GET /admin/matches/export` enforcing strict `FINANCE_ROLES` RBAC, four-eyes
  guard, and 6 private/noindex CSV headers (`#491` / `PR #493`).
- **Give v15 (`#496`–`#498`, `#503`–`#505`, on Production via `PR #510`, Modern
  Web Platform & `shadcn/ui` Core Foundation, 100% App-only):** Wave 1 establishes mandatory
  Modern Web Guidance workflow (`/modern-web-guidance`) in `AGENTS.md` and
  Browser Support Policy in `DESIGN.md` (Chromium 120+, Safari 17.4+, Firefox
  128+, iOS Safari 17.4+), `shadcn/ui` core foundation (`radix-ui@1.8.4`, `cva`,
  `tailwind-merge` with custom `extendTailwindMerge` configuring Give typography
  and shadow class groups, `components.json`, `cn()`), Vitest `radix-dom.ts` test
  helper, and ES2023 `.toSorted()`/`.toReversed()` immutable array modernization
  across 24/25 legacy findings (`#496` / `PR #499`), `shadcn/ui` `Dialog`
  primitive and accessible modal overlay migration in `ModalDialog.tsx` and
  `CampaignGallery.tsx` lightbox with responsive touch navigation, keyboard
  shortcuts, and 150ms opacity-only `@starting-style` transitions (`#497` /
  `PR #500`), and `shadcn/ui` core primitives (`Button` with `cva` + Radix
  `Slot` `asChild`, `Badge`, `Callout`, composable `Card`, `Skeleton`), new
  Radix primitives (`Tooltip`, `ClientTabs`), and Modern Web Guidance overlay
  polish on `Dropdown`, `Disclosure`, `CopyButton`, and `ShareButtons`
  preserving no-JS `<details>` fallbacks and `DESIGN.md` invariants (`#498` /
  `PR #501`). Wave 2 adds `shadcn/ui` form & feedback primitives (`Input`,
  `Textarea`, Radix `Label`, `Select`, `Checkbox`, `Separator`, upgraded `Field`
  with post-interaction `:user-invalid` + accessible `role="alert"` error linking)
  and global Radix `Toast` / `Toaster` mounted in `layout.tsx` (mobile safe-area
  clearance above `MobileActionBar`), wired into `CopyButton`, `ShareButtons`,
  and `ActionForm` (`#503` / `PR #508`), `shadcn/ui` data display primitives
  (`Table` with accessible scrollable region & sticky headers adopted in Admin
  `DataTable`, `StatementPreview`, and `DisbursementBreakdownCard`; Radix
  `Progress` in `ProgressBar`; Radix `Accordion` in `CampaignFaqAccordion` with
  `forceMount` + `print:block` preserving SEO and Decree 93 printing) (`#504` /
  `PR #507`), and Home Hero & Campaign/Statement UX + Core Web Vitals polish
  (above-the-fold `priority` / `fetchPriority="high"` on first 3 Home cards,
  secondary CTA & verified-statement clarity on `FeaturedReceipt`, print-safe
  `content-visibility: auto` on off-screen statement/report rows `index >= 6`,
  and 1-tap VND preset chips + flat layout on `SponsorMatchCard`) (`#505` /
  `PR #506`). Shaped by Modern Web Guidance.
- **Give v16 (`#511`–`#513`, on Production via `PR #518`, Growth & First-Traction
  Partner Kit, 100% App-only, zero DB changes):** Zero-DB Partner Pilot Inquiry Engine
  (Zod validation, header-injection stripping, bounded HMAC-SHA256 sliding-window
  IP rate limiting, silent honeypot, HTML-escaped email dispatch to
  `GIVE_CONTACT_EMAIL`) & accessible `PilotInquiryForm` (`#511` / `PR #515`),
  interactive `SponsorMatchCalculator` (CSR 1:1 impact simulator with
  zero-custody disclosure), `OrganizerFeeComparison` (0% platform fee & direct
  VietQR comparator), and `PartnerFaqAccordion` (`#512` / `PR #514`), plus
  `/for-sponsors` and `/for-organizers` Vietnamese landing pages (`safeJsonLd`
  `FAQPage` JSON-LD, canonical/OpenGraph metadata), 4-column `SiteFooter` and
  Home organizer band links, and `sitemap.ts` SEO registration (`#513` /
  `PR #516`).
- **Give v17 (`#519`–`#521`, on Production via `PR #526`, Interactive Showcase
  Demo & Dynamic Social OG Cards, 100% App-only, zero DB changes):** Dynamic
  1200x630 Vietnamese OpenGraph cards for `/for-sponsors`, `/for-organizers`,
  and `/demo` using bundled Be Vietnam Pro TTFs (zero outbound fetches) + exact
  `proxy.ts` CDN exemption (`#519` / `PR #523`), Interactive 60-Second Showcase
  Demo at `/demo` with zero-DB reconciled VND fixture data, CSR 1:1 simulator,
  non-scannable stamped QR illustration, instant diacritic-insensitive
  bank-statement filter, milestone proofs, Decree 93/2021 dossier preview, and
  top/bottom non-payment disclaimers (`#520` / `PR #522`), plus `/demo`
  cross-links across `/for-sponsors`, `/for-organizers`, 4-column `SiteFooter`,
  and `sitemap.ts` (`#521` / `PR #524`).
- **Give v18 (`#527`–`#529`, on Production via `PR #534`, Vietnamese Bank
  Statement Parsers & Privacy-First In-Browser Statement Checker, 100% App-only,
  zero DB changes):** Production server statement parsers for MB Bank
  (`970422`), Vietcombank (`970436`), BIDV (`970418`), and ACB (`970416`)
  registered alongside Techcombank (`970407`) with exact `bigint` VND math,
  running-balance continuity, cross-bank rejection, and `****XXXX` PII scrubbing
  (`#527` / `PR #530`), 100% browser-local zero-upload Statement Reconciliation
  Checker with 5 one-tap bank samples, CSV/TSV + lazy `.xlsx`, VN
  phone/CCCD/account PII masking, and `GV` checksum + running-balance checks
  (`#528` / `PR #531`), plus 1200x630 OG card, exact `proxy.ts` CDN exemption,
  cross-links, and `sitemap.ts` registration (`#529` / `PR #532`).
- **Give v19 (`#535`–`#537`, on Production via `PR #542`, Vietnamese Public URL
  Slugs, Homepage 6-Project Sample Showcase & Horizontal Layout Fix, 100%
  App-only, zero DB changes):** Sticky-safe `overflow-x: clip` horizontal
  viewport & header alignment fix (`#535` / `PR #538`), rich 6-project
  Vietnamese sample showcase 0-DB fallback on `/`, `/chien-dich`, and
  multi-project `/trai-nghiem` with built-in semantic-token SVG covers and
  strict non-transfer safety (`#536` / `PR #539`), and full Vietnamese public
  URL slugs (`/chien-dich`, `/danh-muc`, `/to-chuc`, `/minh-bach`,
  `/tao-chien-dich`, `/doanh-nghiep`, `/don-vi-to-chuc`, `/trai-nghiem`,
  `/kiem-tra-sao-ke`) with 25 HTTP 301 redirects in `next.config.ts`, synced
  `proxy.ts`, and canonical `sitemap.ts` (`#537` / `PR #540`).
- **Give v20 (`#543`–`#545`, on Production via `PR #550`, Canonical Vietnamese
  Trust, Legal & Contact Pages + Interactive Browser-Local Decree 93/2021
  Compliance Tool, 100% App-only, zero DB changes):** Interactive browser-local
  Decree 93/2021 compliance checklist & printable Article 17/19 plain-text
  notice templates at `/nghi-dinh-93` with zero server uploads (`#543` /
  `PR #547`), 4 canonical Vietnamese trust & legal pages (`/gioi-thieu`,
  `/dieu-khoan`, `/bao-mat`, `/lien-he`) aligned with Decree 93/2021 & Decree
  13/2023 (`#544` / `PR #546`), and dynamic 1200×630 PNG OG cards, dual-synced
  `proxy.ts` CDN exemptions, `SiteFooter`, 6 explicit HTTP 301 redirects,
  cross-links & `sitemap.ts` registration (`#545` / `PR #548`).
- **Give v21 (`#554`–`#558`, on Production via `PR #565`, 4-Layer AI Trust &
  Anti-Fraud Screening Engine + DOSafe Ecosystem API Integration, 100% App-only,
  zero DB changes):** Core 4-layer engine (Phone, Bank Account, Organizer,
  Campaign Content) + SSRF-hardened DOSafe API client (`api.dos.ai/v1/dosafe`) +
  Vercel AI SDK structured auditor (`#554` / `PR #559`), Public Community AI &
  DOSafe Trust Checker at `/kiem-tra-ai` (`#555` / `PR #561`), Admin AI
  Screening Workbench at `/admin/ai-screening` + inline triggers (`#556` /
  `PR #562`), Organizer Pre-Submission AI Self-Check in `/me/campaigns/[id]`
  (`#557` / `PR #560`), and OG card, `proxy.ts` exemption, `SiteFooter`,
  cross-links, 3 HTTP 301 redirects & `sitemap.ts` (`#558` / `PR #563`).
- **Give v22 (`#566`, `#551`–`#553`, on Production via `PR #572`, DOS Claw Agent
  API Adapter + Free Pre-Fundraising Organizer & Corporate 1:1 CSR Toolkit, 100%
  App-only, zero DB changes):** RFC 7523 ES256 DOS Claw `/v1/apps` primary AI
  Agent adapter with Vercel AI Gateway fallback (`#566` / `PR #569`),
  browser-local exact `BigInt` VND Transparent Campaign Budget & Milestone
  Planner at `/du-toan` (`#551` / `PR #567`), browser-local in-memory 1-page
  Corporate 1:1 Sponsor Matching Proposal Generator at `/de-xuat-csr` (`#552` /
  `PR #568`), and OG cards, dual-synced `proxy.ts` exemptions, `SiteFooter`,
  cross-links, 4 HTTP 301 redirects (38 total) & `sitemap.ts` (17 static
  entries) (`#553` / `PR #570`).
- **Give v23 (`#573`–`#577`, on Production via `PR #584`, DOS Claw Multi-Turn
  Streaming AI Assistant, 100% App-only, zero DB changes):** Multi-turn DOS Claw
  streaming backend, HMAC-SHA256 stateless session binding, Decree 93/2021
  guided fallback & 4 `/api/assistant/*` routes (`#573` / `PR #578`), reusable
  RAM-only `DosClawChatPanel` streaming widget & Public AI Assistant page at
  `/tro-ly` (`#574` / `PR #579`), Organizer DOS Claw Assistant in
  `/me/campaigns/[id]` preserving `#264` isolation (`#575` / `PR #581`), Admin
  DOS Claw Investigation Assistant tab in `/admin/ai-screening` with Decree 13
  PII scrubbing & reporter anonymity (`#576` / `PR #582`), and `/tro-ly` OG
  card, dual-synced `proxy.ts` exemption, `SiteFooter`, cross-links, 3 HTTP 301
  redirects (41 total) & `sitemap.ts` (18 static entries) (`#577` / `PR #580`).
- **Give v24 (`#585`–`#587`, on Production via `PR #592`, Free Browser-Local
  Transparent VietQR Poster Generator & Zalo/Facebook Caption Kit, 100%
  App-only, zero DB changes):** Pure browser-local EMVCo VietQR encoder, 1080px
  Canvas/SVG poster renderer & Zalo/Facebook/Short caption engine (`#585` /
  `PR #588`), RAM-only Decree 13 interactive VietQR Poster Studio at
  `/tao-poster-qr` (`#586` / `PR #590`), and `/tao-poster-qr` OG card,
  dual-synced `proxy.ts` exemption, `SiteFooter`, cross-links, 3 HTTP 301
  redirects (44 total) & `sitemap.ts` (19 static entries) (`#587` / `PR #589`).
- **Give v25 (`#593`–`#595`, on Production via `PR #600`, Expand Bank Statement
  Parsers & Browser-Local Checker to 9 Major Vietnamese Banks, 100% App-only,
  zero DB changes):** Production CSV/XLSX parsers for VPBank (`970432`), TPBank
  (`970423`), VietinBank (`970415`), and Sacombank (`970403`) registered
  alongside Techcombank, MB Bank, Vietcombank, BIDV, and ACB with exact `BigInt`
  VND math, running-balance continuity, `****XXXX` PII scrubbing & 9×9
  cross-bank refusal matrix (`#593` / `PR #597`), browser-local
  `/kiem-tra-sao-ke` 9-bank auto-detector & 4 synthetic 1-tap bank samples
  (`#594` / `PR #596`), and 9-bank OG card, metadata, FAQ & public copy refresh
  across `/kiem-tra-sao-ke`, `/gioi-thieu`, `/don-vi-to-chuc`, `/lien-he`,
  `/bao-mat`, and `/nghi-dinh-93` (`#595` / `PR #598`).
- **Give v26 (`#601`–`#602`, on Production via `PR #606`, CSS Subgrid Card
  Alignment & Site-Wide `modern-web-guidance` UI/UX Standardization, 100%
  App-only, zero DB changes):** 5-track CSS subgrid
  (`row-span-5 grid-rows-subgrid gap-y-0`) on `CampaignCard` and
  `SampleCampaignCard` across all 7 parent grids locking progress bars, figures,
  and footers onto exact horizontal baselines (`#601` / `PR #603`), plus
  `globals.css` Baseline `scrollbar-gutter: stable`, `overflow-wrap: break-word`,
  `h1..h6 { text-wrap: balance }`, `p, blockquote { text-wrap: pretty }`, and
  CSS subgrid alignment across `/to-chuc`, `/danh-muc`, `/don-vi-to-chuc`,
  `/doanh-nghiep`, `/gioi-thieu`, `/minh-bach`, `/nghi-dinh-93`, and `/tro-ly`
  (`#602` / `PR #604`).
- **Give v27 (`#607`–`#609`, on Production via `PR #614`, Dropzone-First
  `/kiem-tra-sao-ke`, 47-Bank NAPAS Auto-Detection, Opt-In DOS Claw AI Column
  Mapper & Production `universal-vn` 47-Bank Parser, 100% App-only, zero DB
  changes):** dropzone-first `/kiem-tra-sao-ke` UX flip + all 47 NAPAS banks
  auto-detection + deterministic `BigInt` mathematical column inference
  (`#607` / `PR #610`), strictly opt-in Decree 13 double-scrubbed DOS Claw AI
  Column Mapper at `POST /api/statement-checker/ai-map-columns` (`#608` /
  `PR #612`), and production `universal-vn` 47-bank parser + `/me/statements`
  auto-selection with cross-bank banner refusal (`#609` / `PR #611`).
- **Give v28 (`#615`–`#617`, on Production via `PR #622`, `/kiem-tra-ai` Vision
  Screenshot Scanner, 47-Bank DOSafe & DOS Claw Audit & Shareable Decree 13
  Verification Card, 100% App-only, zero DB changes):** ephemeral RAM-only
  Vision API at `POST /api/ai-checker/scan-image` with 47-bank normalization and
  automatic chaining into DOSafe + DOS Claw screening (`#615` / `PR #619`), 3-tab
  `/kiem-tra-ai` paste/dropzone scanner + browser-local Square `1:1` & Story
  `9:16` Decree 13 PII-masked Verification Card modal (`#616` / `PR #620`), and
  OG card, Decree 13 image privacy FAQ, `/kiem-tra-sao-ke` contextual cross-link
  & DOS Claw safety guidance (`#617` / `PR #618`).
- **Give v29 (`#623`–`#625`, on Production via `PR #630`, Browser-Local
  Vietnamese Bank Statement PDF Verification on `/kiem-tra-sao-ke`, 100%
  App-only, zero DB changes):** lazy same-origin Web Worker `pdfjs-dist@6.5.438`
  engine + deterministic geometry table reconstructor across 47 NAPAS banks with
  DoS caps & 0 external network calls (`#623` / `PR #627`), PDF dropzone UX +
  real-time page progress/cancel + scanned/encrypted diagnostics + zero-re-parse
  opt-in AI column mapping (`#624` / `PR #628`), and PDF OG card, 4-question
  Decree 13 FAQ JSON-LD, trust copy refresh & DOS Claw guidance (`#625` /
  `PR #626`).
- **Give v30 (`#631`–`#633`, on Production via `PR #638`, AI Campaign Writing
  Assistant & Decree 93 + DOSafe Pre-Flight on `/tao-chien-dich` &
  `/me/campaigns/[id]`, 100% App-only, zero DB changes):** pure Decree
  93/crowdfunding scorer & authenticated `POST /api/campaigns/ai-preflight`
  combining DOSafe (47 NAPAS banks) + DOS Claw / Vercel AI Gateway under strict
  `dbAs` RLS, `#264` co-organizer isolation & Decree 13 PII scrubbing (`#631` /
  `PR #635`), reusable `CampaignPreflightAssistant` UI on `/tao-chien-dich` &
  `/me/campaigns/[id]` with zero-network local 0–100 meter, opt-in deep check &
  explicit 1-tap Apply/Undo (`#632` / `PR #636`), and `/don-vi-to-chuc` OG card,
  Decree 13 FAQ JSON-LD, cross-links & scoped DOS Claw guidance (`#633` /
  `PR #634`).
- **Give v31A (`#639`–`#641`, on Production via `PR #646`, AI Disbursement
  Receipt Reader, `BigInt` Reconciliation & Browser-Local Decree 13 PII
  Redaction Tool on `/me/campaigns/[id]/disbursements`, 100% App-only, zero DB
  changes):** pure reconciliation + Canvas 2D PII redaction engine & owner-only
  `POST /api/campaigns/disbursement-ai-check` (`#639` / `PR #643`), interactive
  `PiiRedactionModal` + `DisbursementEvidenceAiMasker` UI wired into
  `/me/campaigns/[id]/disbursements` (`#640` / `PR #644`), and `/bao-mat`,
  `/nghi-dinh-93`, `/don-vi-to-chuc` FAQ JSON-LD & DOS Claw guidance (`#641` /
  `PR #642`).
- **Give v31B (`#647`–`#649`, on Production via `PR #654`, Decree 93 Financial
  Transparency Report — Printable A4 & Browser-Local PDF Export with Live Vector
  Verification QR on `/chien-dich/[slug]/bao-cao`, 100% App-only, zero DB
  changes):** pure `BigInt` accounting engine, hardened vector verification QR
  builder & strictly anonymous public loader (`#647` / `PR #650`),
  multi-page-safe A4 printable report upgrade, SSR `VerificationQrCard`,
  browser-local `ReportToolbar`, public-gated entry points & `/trai-nghiem`
  non-payment preview QR (`#648` / `PR #652`), and `/nghi-dinh-93`,
  `/don-vi-to-chuc`, `/bao-mat` privacy copy & scoped DOS Claw guidance (`#649`
  / `PR #651`).
- **Give v31C (`#655`–`#657`, on Production via `PR #662`, Campaign Update AI
  Coach & Pre-Publish Decree 13 PII Guard on `/me/campaigns/[id]`, 100%
  App-only, zero DB changes):** pure browser-local Decree 13 PII
  detector/VND-safe auto-masker, 0–100 transparency scorer &
  `POST /api/campaigns/update-ai-check` (`#655` / `PR #659`),
  `CampaignUpdateAssistant` UI wired into `<Panel id="updates">` preserving all
  `#updates` DOM contracts & `#264` co-organizer isolation (`#656` / `PR #660`),
  and `/bao-mat`, `/nghi-dinh-93`, `/don-vi-to-chuc` & scoped DOS Claw guidance
  (`#657` / `PR #658`).
- **Give v32A (`#663`–`#665`, on Beta / `dev`, Closing Impact Report AI Coach,
  Browser-Local Decree 13 PII Guard & `BigInt` Ledger Reconciliation on
  `/me/campaigns/[id]#impact-report`, 100% App-only, zero DB changes):** pure
  `BigInt` closing reconciliation, Decree 13 PII detector/auto-masker across
  `summary` + `highlights`, 0–100 readiness scorer, shareable thank-you summary
  formatter & `POST /api/campaigns/impact-report-ai-check` (`#663` / `PR #667`),
  `ClosingImpactAssistant` UI wired into `ImpactReportSection` with strict
  `#264` isolation & Vietnamese IME guard (`#664` / `PR #668`), and `/bao-mat`,
  `/nghi-dinh-93`, `/don-vi-to-chuc` & scoped DOS Claw routing (`#665` /
  `PR #666`).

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

| Route                                                                                                                   | Who                  | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                                                                                     | everyone             | Home: hero statement receipt card, trending campaigns, Discovery 2.0 highlight strips (`Sắp đạt mục tiêu`, `Minh bạch sao kê gần đây`), trust charter link (`/transparency`, `#376`), `WebSite`/`SearchAction` JSON-LD (`#334`), and campaign types.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/transparency`                                                                                                         | everyone             | Public Transparency Charter, Live Platform Ledger & Open Transparency Data Portal (`#376`, `#429`): anonymous `dbAs()` live VND platform KPIs (300s cache), live type/category/campaign ledger breakdowns with downloadable CSV/JSON links, Give vs Back flows, Decree 93/2021 4-layer trust mechanisms, independent CSV/PDF verification guide, and 6-item Trust & Safety FAQ with `FAQPage` JSON-LD.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/transparency/export`, `/transparency/ledger.json`                                                                     | everyone             | Downloadable Open Transparency Platform Ledger (`#429`): strictly anonymous `dbAs()` zero-PII public campaign dataset (bounded up to 5,000 public campaigns, VND-only honest totals, fail-closed `503` + `no-store` on DB errors) as UTF-8 BOM RFC-4180 DDE-safe CSV (`/export`) and schema `1.0` JSON snapshot (`/ledger.json`), with `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`, `X-Give-Truncated: true                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | false`, `nosniff`, `noindex, nofollow`, and `proxy.ts`CDN exemption (zero`Set-Cookie`).                                                                                                                                       |
| `/robots.txt`                                                                                                           | everyone             | Dynamic crawler policy allowing `/` and `/media/public/`, disallowing `/admin`, `/me`, `/api`, `/auth`, `/donations`, `/plans`, `/email`, `/invites`, and `/start` (leaving `/embed` crawlable so search engines can read its `noindex` metadata), and advertising `/sitemap.xml` when `NEXT_PUBLIC_SITE_URL` is set (`#334`, `#353`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/sitemap.xml`                                                                                                          | everyone             | Dynamic sitemap built strictly via anonymous `dbAs()` covering `/`, `/campaigns`, `/categories` & active validated `/categories/[slug]` hubs (`#442`), `/organizers` (`#405`), `/transparency` (`#376`), up to 5,000 visible campaigns, public `/campaigns/[slug]/statement` URLs (`isPublicStatus` only), and navigable `/u/[handle]` organizer profiles (`#334`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/categories`, `/categories/[slug]`                                                                                     | everyone             | Public Cause & Category SEO Hubs (`#442`): strictly anonymous `dbAs()` index (`/categories`) and dedicated cause hubs (`/categories/[slug]`) with live Decree 93/2021 VND transparency benchmarks (fail-closed when unavailable), pre-launch masking, allowlisted filters, `CollectionPage`/`ItemList`/`BreadcrumbList` JSON-LD, and footer/sitemap wiring.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/organizers`                                                                                                           | everyone             | Public Verified Organizers Directory (`#405`): anonymous `dbAs()` 300s-cached organizer scorecards (navigable handle + public campaign gating, bounded `<= 5,000` rows), kind/activity/search/sort filters, `"Xem thêm"` pagination, and `CollectionPage`/`ItemList` JSON-LD.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/campaigns`                                                                                                            | everyone             | Discovery: filter by type, category, status (including `prelaunch` `"Sắp ra mắt"`), quick filters (`ending_soon`, `almost_funded`, `recently_audited`), sort, and search.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/campaigns/[slug]`                                                                                                     | everyone             | Public campaign / project page (and preview for organizer, accepted co-organizers, and staff): story, pitch video, multi-photo gallery (`#356`, up to 8 captioned photos), quick-pick VND Donate/Monthly forms with live formatting (`#357`), transparency summary box (linking to `/campaigns/[slug]/report` `#417`), milestone evidence timeline, supporters-only (`backers`) & public campaign updates with `#cap-nhat-<id>` shareable permalinks (`#377`), FAQs, closing impact report, statement preview, ambassador modal & opt-in leaderboard, donor wishes wall (`#tuong-loi-chuc`) with heart reactions & reporting, comments (1-level replies & reporting), public team, follow button, QR poster (linking to `/campaigns/[slug]/poster` `#430`), `"Nhúng vào website / báo chí"` `<iframe>` embed disclosure (`#335`), related live campaigns discovery band (`#394`, suppressed on preview/halted pages), `BreadcrumbList` & `FAQPage` JSON-LD (`#334`), and campaign reporting. |
| `/campaigns/[slug]/updates`                                                                                             | everyone             | Public Campaign Journey, Milestone Roadmap & Updates Hub (`#457`): SEO-friendly public timeline with viewer-scoped supporter-only teaser privacy (zero supporter body leakage, expired-JWT anonymous fallback), pre-launch masking, honest VND milestone progress, visibility filters & pagination, and `BreadcrumbList`/`CollectionPage` JSON-LD via `safeJsonLd`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/campaigns/[slug]/report`                                                                                              | everyone             | Printable A4 Decree 93/2021 Campaign Transparency & Closing Dossier (`#417`): strictly anonymous `dbAs()` (`isPublicStatus` only, zero PII, zero fabricated numbers), verified inflow/disbursement ledger, category/milestone allocation, approved account-change history, published-only closing impact report, and non-audit-certification disclaimer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/campaigns/[slug]/poster`                                                                                              | everyone             | Printable A4/A5 Offline Fundraising Poster & Ambassador Standee (`#430`): strictly anonymous `dbAs()` live-only public gate (`404` if non-live, stopped, expired, or totals unavailable), fail-open `?size=a4                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | a5`& DB-validated`?ref=`, dual SSR vector SVG QR codes (donate URL for unique `GV...`code +`/statement`Decree 93 proof, zero raw bank accounts or static VietQR),`noindex, follow`, and route-scoped `@page` A4/A5 print CSS. |
| `/opengraph-image`, `/transparency/opengraph-image`, `/u/[handle]/opengraph-image`, `/campaigns/[slug]/opengraph-image` | everyone             | Dynamic 1200×630 PNG Open Graph cards rendered with bundled local `BeVietnamPro` TTFs (zero external fetches/SSRF, exact `proxy.ts` CDN cache exemption `#396`; `404` on non-public/suspended campaigns or invalid/unknown handles; `no-store` when live metrics fail to load).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/campaigns/[slug]/statement`                                                                                           | everyone             | Full public bank statement (filterable by all, in, out, unexplained, plus milestone, disbursement category, Vietnam `+07:00` date range, and keyword search `#358`) with disbursement breakdown chart & milestone allocation card (`#393`, click-to-filter category/milestone/unexplained links and exact `MoneyTotals.disbursed_amount` parity), explained disbursements, public evidence photos, filter-aligned `"Tải CSV sao kê"` export link, and print-friendly PDF view (`"In / Lưu PDF"`, `.print-only` summary header, `@media print` styling, `#336`).                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/campaigns/[slug]/statement/export`                                                                                    | everyone             | Formula-safe RFC-4180 CSV download (`UTF-8 BOM`, deterministic keyset pagination `#353` up to 5,000 rows, aligned with statement filter/search params `#358`, `X-Statement-Truncated: true` when truncated, `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, `noindex`) for public campaigns (`isPublicStatus`, `#336`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/campaigns/[slug]/pledge`                                                                                              | signed in            | Back-project pledge creation, tier change (including Early Bird tiers), and cancellation; preserves optional `?tier=` and `?ref=`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/donations/[code]`, `/donations/[code]/track`                                                                          | donor / token holder | VietQR donation transfer instructions, live reconciliation status tracking, printable A4 verified reconciliation receipt (`#395`, unlocked only for reconciled VND donations, strict guest privacy & zero raw banking secrets, non-tax-invoice transparency disclaimer), and shareable thank-you card.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/embed`, `/embed/[slug]`                                                                                               | everyone             | Chrome-free, strictly read-only embeddable campaign widget (`?theme=light`, `dark`, or `auto`, `?compact=1`, sanitized `?ref=`) via anonymous `dbAs()`; `/embed` and deeper paths (`/embed/[slug]/...`) render `EmbedNotFoundCard` (`#335`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/embed/u/[handle]`                                                                                                     | everyone             | Chrome-free, strictly read-only embeddable Verified Organizer Transparency Widget (`?theme=light`, `dark`, or `auto`, `?compact=1`) via anonymous `dbAs()` with zero PII, `noindex, nofollow`, and `computeOrganizerScorecard` parity; `/embed/u` and deeper paths render `EmbedNotFoundCard` (`#418`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/u/[handle]`                                                                                                           | everyone             | Public organizer profile (bio, verification status, Organizer Transparency Scorecard `#359`, links to `/u/[handle]/report` & `/u/[handle]/ledger.csv` `#441`, copyable `"Nhúng vào website / báo chí"` `<iframe>` embed disclosure `#418`, handle-only follow button, `ProfilePage` JSON-LD `#334`, and public/pre-launch campaigns).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/u/[handle]/report`                                                                                                    | everyone             | Printable A4 Verified Organizer Transparency Portfolio Dossier (`#441`): strictly anonymous `dbAs()` (zero `dbService()`, zero PII, excludes non-public/pre-launch/suspended/cancelled campaigns), fail-closed RPCs, honest VND-only portfolio scorecard math (bounded up to 1,000 campaigns with truncation disclosure), `noindex, nofollow`, and Decree 93/2021 disclaimer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/u/[handle]/ledger.csv`                                                                                                | everyone             | Public Verified Organizer Ledger CSV (`#441`): strictly anonymous `dbAs()`, canonical lowercase handle check (`404` + `no-store` otherwise), fail-closed `503` + `no-store` on DB/RPC errors, zero-PII UTF-8 BOM RFC-4180 DDE-safe CSV (bounded up to 1,000 public campaigns with `X-Give-Truncated`), `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`, `nosniff`, `noindex, nofollow`, and `proxy.ts` CDN exemption (zero `Set-Cookie`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/start`                                                                                                                | signed in            | Organizer profile setup and new campaign draft creation with optional quick-start Vietnamese campaign templates (`blank` plus 4 curated presets pre-filling type, suggested category, suggested goal, summary, story, and starter FAQs with funding-model type guards, `#338`, `#353`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/me`                                                                                                                   | signed in            | Organizer public profile editor (`handle` and `bio`, preserving verification status), verification summary, and `"Liên kết đồng hành của tôi"` ambassador links with leaderboard visibility toggle and link to `/me/ambassadors` (`#443`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/me/ambassadors`, `/me/ambassadors/certificate`, `/me/ambassadors/export`                                              | signed in            | Peer-to-Peer Ambassador Hub, Growth Kit, Printable A4 Impact Certificate & Private CSV Export (`#443`): caller-authenticated `dbAs(token)` (`noindex, nofollow`, zero donor PII), inline display name & opt-in leaderboard toggle, copyable share links/templates, A4/A5 QR poster links & embed `<iframe>` generator (`/me/ambassadors`), printable A4 Impact Certificate unlocked strictly when matched VND > 0 and count > 0 with Decree 93/2021 disclaimer (`/certificate`), and UTF-8 BOM DDE-safe CSV with strict private `no-store` headers (`/export`).                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/me/contributions`                                                                                                     | signed in            | Donor donation & pledge history with type/status/Vietnam-year filters, verified-paid-only summary totals, `"Hồ sơ năm YYYY"` annual dossier link (`#432`), `"Tải CSV"` export link & `"In / Lưu PDF"` printable summary (`#379`), pending backer survey banners (`#339`), monthly recurring plans (linking to `/me/plans` `#444`), donor impact summary card (linking to `/me/following`, `#337`), and shareable thank-you cards.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/me/contributions/export`                                                                                              | signed in            | Authenticated personal formula-safe RFC-4180 CSV download of the caller's own contributions via `dbAs(token)` (filter-aligned with `/me/contributions`, Vietnam `UTC+07:00` year bounds, keyset pagination up to 5,000 visible rows with streaming replaced-pledge dedupe, `UTF-8 BOM`, `X-Export-Truncated: true`, `private, no-store`, `Vary: Cookie`, `no-referrer`, `noindex`, `#379`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/me/contributions/report`                                                                                              | signed in            | Printable A4 Annual Personal Giving & Impact Dossier (`?year=YYYY`, `#432`): caller-authenticated `dbAs(token)` (`force-dynamic`, `noindex, nofollow`, zero shipping/guest PII), confirmed-only `received_amount` totals in Vietnam `Asia/Ho_Chi_Minh` year bounds (excluding replaced pledges, capped at 5,000 rows with truncation notice), campaign breakdown, chronological appendix with gated public statement links, non-tax-invoice disclaimer & gross-received refund caveat.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/me/plans`, `/me/plans/export`                                                                                         | signed in            | Donor Monthly Recurring Giving Hub, 30-Day Reminder Schedule & Plan Ledger CSV (`#444`): caller-authenticated `dbAs(token)` (`noindex, nofollow`), Vietnam-time (`UTC+07:00`) 30-day voluntary reminder calendar (no debt/auto-debit language, Decree 93/2021 Art. 4.3 compliant), direct VietQR links for payable current-month donations, bounded 5,000-row keyset scan, and UTF-8 BOM DDE-safe CSV (`/export`) with `X-Give-Truncated` and strict private `no-store` headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/me/following`                                                                                                         | signed in            | Following Hub 2.0 (`#337`, `#408`): followed campaigns and handle-only organizers with allowlisted status filters (`all`, `live`, `prelaunch`, `ended`), pre-launch masking, `"Đã ủng hộ"` / `"Sắp hết hạn"` / published closing impact report badges, unfollow actions, and a bounded fail-isolated live updates stream (`#cap-nhat-<id>` deep links, redacted locked backers-only teasers).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/me/pledges`, `/me/pledges/export`                                                                                     | signed in            | Backer Reward Fulfillment Command Center & Backing Portfolio Hub (`#453`): caller-authenticated `dbAs(token)` (`noindex, nofollow`, zero `dbService()`), tracking creative-project pledges, reward tiers, shipping/fulfillment progress, pending address surveys, VietQR deadlines with `payments_stopped_at` suppression, bounded 5,000-row keyset scan, and UTF-8 BOM DDE-safe CSV (`/export`) with `X-Export-Filtered`, `X-Give-Truncated`, and strict private `no-store` headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/me/pledges/[code]`                                                                                                    | signed in            | Private owner-only (`noindex, nofollow`) backer pledge details, VietQR payment instructions when due, printable A4 verified backer pledge receipt & thank-you card (`#406`, unlocked strictly for paid whole-VND pledges with honest overpayment/refund disclosure, fail-closed anonymity, and zero shipping/banking PII), post-funding `"Khảo sát nhận quà"` survey response form (`#khao-sat`, `#339`), and reward fulfillment status.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/me/notices`, `/me/notices/export`                                                                                     | signed in            | Supporter Notification Command Center & Action Digest 2.0 (`#397`, `#469`): caller-authenticated `dbAs(token)` scoped to `user_id` under RLS (zero `dbService()`), fail-closed `stoppedNoticeCampaigns` payment-CTA suppression, urgent-action digest strip, per-topic unread counters (`donations`, `campaigns`, `following`, `other`), 7d/30d/90d windows, Vietnamese diacritic-folded keyword search, topic-scoped watermark-safe bulk mark-read, bounded `PGRST103`-safe pagination, and UTF-8 BOM DDE-safe rendered-only CSV (`/export`, up to 1,000 rows, `X-Export-Filtered`, `X-Export-Truncated`, `X-Export-Scan-Capped`, and strict private `no-store` headers).                                                                                                                                                                                                                                                                                                                   |
| `/me/accounts`, `/me/accounts/export`                                                                                   | signed in            | Organizer Multi-Bank Receiving Accounts & Lifecycle Verification Workbench (`#454`): declare and verify receiving bank accounts via test transfer, advisory Decree 93 legal-name parity checklist, active/historical `account_bindings` lifecycle & release-readiness tracker, live `account_swap_requests` history, and masked private UTF-8 BOM DDE-safe audit CSV (`/export`) under `dbAs(token)` with `X-Export-Filtered`, `X-Give-Truncated`, and strict private `no-store` headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/me/statements`, `/me/statements/[batchId]`                                                                            | signed in            | Organizer Bank Statement Import Hub 2.0 & Batch Row Inspector (`#431`): CSV/XLSX statement upload, per-account freshness strip (`fresh`/`aging`/`stale`/`never`/`outside_window`) & `?account=`/`?state=` batch filters on `/me/statements`; owner/finance-gated (`404` otherwise, `noindex, nofollow`) batch KPI summary, `?status=`/`?direction=` row inspector with 50-row `PGRST103`-safe pagination, and zero-PII audit CSV link on `/me/statements/[batchId]`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/me/statements/[batchId]/export`                                                                                       | owner / finance      | Authenticated zero-PII formula-safe RFC-4180 statement batch audit CSV via `dbAs(token)` (`#431`): owner or finance/admin staff only (`404` otherwise), SQL-enforced zero-PII columns (omits raw descriptions, counterparty names/masked accounts, provider tx IDs & resolution notes), `row_no` keyset pagination up to 5,000 rows with `X-Give-Truncated: true                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | false`&`X-Export-Filtered`, `UTF-8 BOM`, `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, `noindex, nofollow`.                                                                                                  |
| `/me/campaigns`                                                                                                         | signed in            | Organizer Action Center (owner-only unexplained disbursements, unmatched transfers, refunds owed, and pending fulfillment with strict `#264` co-organizer isolation, plus missing closing impact reports for completed campaigns), live VND progress bars (`#378`), owned campaigns (with draft duplication), and accepted co-organizer (editor) campaigns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/me/campaigns/[id]`                                                                                                    | owner / co-organizer | Campaign editor (pre-submission readiness checklist & live Markdown Write/Preview `#360`, content, cover, multi-photo gallery `#356`, pitch video, milestones, reward tiers / Early Bird, FAQs, monthly plans, pre-launch opt-in, `public`/`backers` updates `#377`, closing impact report); owner-only tabs for `Thống kê` Analytics 2.0 (`?tab=analytics`, `#409`: goal-pacing forecast, opt-in ambassador impact & CSV export link) and `Đội ngũ` co-organizer invites (`?tab=team`), receiving account / swap requests, owner-only links to supporters roster (`#433`) and reconciliation/disbursement/fulfillment workbenches, and lifecycle actions.                                                                                                                                                                                                                                                                                                                                   |
| `/me/campaigns/[id]/supporters`                                                                                         | the owning organizer | Owner-only (`#264` isolation, `noindex, nofollow`) Campaign Supporters & Pledges Roster (`#433`): caller-authenticated `dbAs(token)` with explicit zero-PII columns, boundary anonymous-supporter masking, fail-closed net-refund accounting, URL-driven `status`/`tier`/`q` (`imatch`) filters, 50-row pagination, and reconciliation CSV export link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/me/campaigns/[id]/supporters/export`                                                                                  | the owning organizer | Owner-only zero-PII formula-safe RFC-4180 supporters & pledges reconciliation CSV via `dbAs(token)` (`#433`, `#264` co-organizer isolation, masks anonymous rows, omits guest email/name, shipping address & tokens, fail-closed net-refund accounting, `(created_at DESC, id DESC)` keyset pagination up to 5,000 rows, `UTF-8 BOM`, `X-Give-Truncated: true                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | false`, `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, `noindex, nofollow`).                                                                                                                                  |
| `/me/campaigns/[id]/analytics/export`                                                                                   | the owning organizer | Owner-only formula-safe RFC-4180 CSV download of campaign analytics, goal-pacing summary & opt-in public ambassador attribution via `dbAs(token)` (`?days=` in `[7, 30, 90]`, `#264` co-organizer isolation, `UTF-8 BOM`, `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, `noindex, nofollow`, `#409`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/me/campaigns/[id]/unmatched`                                                                                          | the owning organizer | Organizer Unmatched Reconciliation Workbench 2.0 (`#419`): reconciliation health KPIs, deterministic candidate ranking with confidence levels/reasons (mandatory manual confirmation, preserving `#199`/`#119`/`#148`/`#196` invariants), URL filter/search/sort controls, and audit CSV export link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/me/campaigns/[id]/unmatched/export`                                                                                   | the owning organizer | Owner-only zero-PII formula-safe RFC-4180 unmatched reconciliation audit CSV via `dbAs(token)` (`#264` co-organizer isolation, omits raw bank accounts, counterparty names, masked accounts, raw transfer memos & private return reasons; suggestions emit only opaque `GV...` codes; bounded up to 5,000 rows, `UTF-8 BOM`, `X-Export-Filtered` / `X-Export-Truncated`, `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, `noindex, nofollow`, `#419`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/me/campaigns/[id]/disbursements`                                                                                      | the owning organizer | Organizer disbursement workbench (`#407`): Decree 93/2021 health KPI strip, smart gap filters (category, milestone, missing evidence/milestone, expense/refund), outgoing transaction explanations, evidence uploads, milestone linking, and audit CSV export link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/me/campaigns/[id]/disbursements/export`                                                                               | the owning organizer | Owner-only zero-PII formula-safe RFC-4180 audit CSV download of campaign disbursements via `dbAs(token)` (`#264` co-organizer isolation, omits raw bank accounts, counterparty names, raw transfer memos & donor PII, bounded up to 5,000 rows, `UTF-8 BOM`, `X-Export-Filtered` / `X-Export-Truncated`, `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, `noindex, nofollow`, `#407`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/me/campaigns/[id]/fulfillment`                                                                                        | the owning organizer | Backer Fulfillment Command Center 2.0 (`#339`, `#420`): campaign-wide fulfillment KPI strip, tier/status/`?q=`/`?survey=` filters, survey summary & inline backer answers, and links to Survey Builder, CSV export & printable A4 packing slips.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/me/campaigns/[id]/fulfillment/packing-slips`                                                                          | the owning organizer | Private owner-only (`force-dynamic`, `noindex, nofollow`) printable A4 packing slips & shipping manifest for paid `back` pledges only (`#264` isolation, filter-aligned, capped at 100 slips/batch with pagination & privacy warning, `#420`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/me/campaigns/[id]/fulfillment/survey`                                                                                 | the owning organizer | Owner-only post-funding backer survey builder (up to 15 text/textarea/choice questions, draft/publish/close lifecycle, answered question/option locking, `#339`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/me/campaigns/[id]/fulfillment/export`                                                                                 | the owning organizer | Owner-only formula-safe RFC-4180 CSV download of paid backer fulfillment + published survey responses (`UTF-8 BOM`, keyset pagination up to 10,000 rows, `X-Export-Truncated: true`, `private, no-store`, `no-referrer`, `noindex`, `#339`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/invites/[token]`                                                                                                      | signed in            | Single-use co-organizer invite preview and acceptance (`no-referrer`, `no-store`, `noindex`; guests are prompted to sign in).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/admin`                                                                                                                | moderators, admins   | Operations triage strip & role-scoped live pending queue badges across `/admin` (`#380`), campaign review queue (approve, request changes, pre-launch recovery), and organizer identity verification.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/admin/accounts`, `/admin/accounts/export`                                                                             | finance, admins      | Admin Receiving-Account Verification & Governance Workbench 2.0 (`#466`): strict `dbAs(token)` + `FINANCE_ROLES` (`finance`, `admin`) gate (zero `dbService()`), receiving-account verification, enable/disable controls, status/kind/search/sort filters, binding-readiness cues, and UTF-8 BOM DDE-safe governance CSV (`/export`, omits `verification_code`, `X-Export-Filtered`, strict private `no-store` headers).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/admin/account-swaps`                                                                                                  | finance, admins      | Review queue for mid-campaign receiving-account swap requests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/admin/statements`                                                                                                     | finance, admins      | Statement import review queue, ambiguous row resolution, trust restoration, and daily review thresholds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/admin/unmatched`, `/admin/unmatched/export`                                                                           | finance, admins      | Admin Central Financial Reconciliation & Unmatched Clearing Workbench 2.0 (`#455`): strict `dbAs(token)` + `FINANCE_ROLES` (`finance`, `admin`) `404` gate (zero `dbService()`), unmatched/explained incoming bank transaction clearing (corrections, return-to-unmatched), honest VND-only totals with non-VND disclosure, multi-criteria filtering, bounded 5,000-row scan, sanitized zero-PII descriptions, and UTF-8 BOM DDE-safe CSV (`/export`) with `X-Export-Filtered`, `X-Give-Truncated`, and strict private `no-store` headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/admin/own-transfers`                                                                                                  | finance, admins      | Pairing of own-account transfers between old and new accounts after an approved swap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/admin/inbound`, `/admin/inbound/export`                                                                               | finance, admins      | Admin Inbound Bank Feeds Health Monitor 2.0 (`#467`): strict `dbAs(token)` + `FINANCE_ROLES` (`finance`, `admin`) gate (zero `dbService()`), parked inbound events queue (retry or dismiss with audit note), error-category/channel/age-severity triage, zero raw payloads, and UTF-8 BOM DDE-safe CSV (`/export`, `X-Export-Filtered`, `X-Give-Truncated`, strict private `no-store` headers).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/admin/refunds`, `/admin/refunds/export`, `/admin/refunds/[id]`                                                        | finance, admins      | Admin Refund Lifecycle & Unexplained Outgoing Command Center 2.0 (`#465`): strict `dbAs(token)` + `FINANCE_ROLES` (`finance`, `admin`) gate (zero `dbService()`), SLA aging buckets (`overdue_7d`, `warning_3d`, `fresh`), status/aging/search/sort filters, refund tracking & bank returned-transfer linking (`/admin/refunds/[id]`), and UTF-8 BOM DDE-safe CSV (`/export`, `X-Export-Truncated`, strict private `no-store` headers).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/admin/compliance`, `/admin/compliance/export`                                                                         | finance, admins      | Admin Finance Decree 93/2021 Compliance & Financial Risk Radar (`#445`): strict `dbAs(token)` + `FINANCE_ROLES` (`finance`, `admin`) `404` gate (zero `dbService()`, `noindex, nofollow`), fail-closed chunked RPCs, zero PII, honest VND-only totals with non-VND disclosure, bounded 5,000-campaign scan, RBAC-gated drill-downs, and UTF-8 BOM DDE-safe CSV (`/export`) with `X-Export-Filtered`, `X-Give-Truncated`, and strict private `no-store` headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/admin/payment-requests`, `/admin/payment-requests/export`                                                             | moderators, admins   | Admin Payment Requests & Fraud-Stop Governance Workbench 2.0 (`#468`): strict `dbAs(token)` + `MODERATION_ROLES` (`moderator`, `admin`) fail-closed gate (zero `dbService()`), stop/resume payment requests on succeeded back projects, collection-ratio & stopped-duration telemetry, `active`/`stopped`/`refund_owed` filters, and zero-PII UTF-8 BOM DDE-safe CSV (`/export`, `X-Export-Filtered`, `X-Give-Truncated`, strict private `no-store` headers).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/admin/evidence`, `/admin/evidence/export`                                                                             | moderators, admins   | Admin Disbursement Evidence & Personal Data Protection Moderation Command Center (`#456`): strict `dbAs(token)` + `MODERATION_ROLES` (`moderator`, `admin`) `404` gate (zero `dbService()`), hide/unhide with audit trail, RLS-aligned `/media/evidence` vs `/media/public/evidence` previews, Decree 13/2023 PII redaction checklist, partial-index `hidden = true` scan, bounded 5,000-row cap, and zero-PII compliance CSV (`/export`) with `X-Export-Filtered`, `X-Give-Truncated`, and strict private `no-store` headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/admin/reports`                                                                                                        | moderators, admins   | Campaign report queue: ask the organizer, dismiss reports, suspend campaigns, or stop payment requests; no self-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/admin/reports/comments`                                                                                               | moderators, admins   | Reported campaign comments queue: hide/unhide comments, dismiss reports, and view moderation history; no self-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/admin/reports/wishes`                                                                                                 | moderators, admins   | Reported donor wishes queue: hide/restore wishes and dismiss reports; no self-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/admin/emails`, `/admin/emails/export`                                                                                 | admins               | Admin Transactional Email Deliverability Health Monitor 2.0 (`#467`): strict `admin`-only gate via `isAdminOnlyStrict(dbAs(token))` before `dbService()` outbox reads, throttle/health telemetry, held/retrying/dead queues & manual retries, strict `maskEmail` + `maskEmailsInText` redaction, and UTF-8 BOM DDE-safe CSV (`/export`, `X-Export-Filtered`, `X-Give-Truncated`, strict private `no-store` headers).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/admin/roles`                                                                                                          | admins               | Staff role management (`moderator`, `finance`, `admin`) with audit history.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/admin/audit`                                                                                                          | admins               | Admin Unified Audit Log Explorer (`#421`): strict `admin`-only RBAC via `dbAs(token)`, domain/entity/`entity_id`/actor & Vietnam `+07:00` date filters, recursive linear ReDoS-safe PII/secret redaction, bounded `PGRST103`-safe pagination, and compliance CSV export link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/admin/audit/export`                                                                                                   | admins               | Admin-only formula-safe RFC-4180 compliance audit log CSV via `dbAs(token)` (`401`/`404`/`400` malformed `entity_id` guards, recursive PII/secret redaction, `id DESC` keyset pagination up to 5,000 rows, `UTF-8 BOM`, `X-Export-Truncated`, `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, `noindex, nofollow`, `#421`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/api/analytics/event`                                                                                                  | everyone (`POST`)    | Privacy-safe same-origin campaign view and share-click event ingestion (bot-filtered, referrer-sanitized, rate-limited).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/api/contributions/status`                                                                                             | donor / token holder | Live status polling for donation/pledge transfer tracking.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/api/cron/activate`, `/api/cron/finalize-ended`, `/api/cron/reprocess-inbound`                                         | Vercel Cron          | Scheduled campaign activation, ended-campaign finalization/settlement, and inbound event reprocessing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/api/cron/remind-unexplained`, `/api/cron/lapse-pledges`, `/api/cron/remind-pledges`, `/api/cron/remind-closing`       | Vercel Cron          | Unexplained-outflow reminders, unpaid pledge lapsing, pledge payment reminders, and hourly 48h closing-soon follower reminders (`#337`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/api/cron/send-outbox`, `/api/cron/purge-outbox`                                                                       | Vercel Cron          | Transactional email outbox delivery and expired outbox cleanup.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/api/cron/issue-plan-donations`, `/api/cron/plan-notices`                                                              | Vercel Cron          | Monthly plans: monthly donation issuance, end-of-plan closure, and donor reminders.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/plans/stop`, `/api/plans/stop`                                                                                        | –                    | Stop link of monthly plan reminders: the page asks first (`GET` changes nothing); `POST` or one-click `List-Unsubscribe` (RFC 8058) stops the plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/email/unsubscribe`, `/api/email/unsubscribe`                                                                          | –                    | Email unsubscribe link: `GET` asks first; `POST` or one-click `List-Unsubscribe` (RFC 8058) updates preferences.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/media/public/...`, `/media/private/...`, `/media/public/evidence/...`, `/media/evidence/...`                          | –                    | Cover, campaign gallery (`#356`), and disbursement evidence images from the private `give-media` bucket, served after visibility/access checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/auth/login`, `/auth/callback`, `/auth/logout`                                                                         | –                    | DOS.Me OAuth 2.1 login and local-scope logout flow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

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
  `Content-Security-Policy: frame-ancestors *` without `X-Frame-Options` (`#335`,
  `#418`).
  `proxy.ts` sets the internal `x-give-embed: "1"` header exclusively on
  lowercase `/embed` and `/embed/*` without touching cookies or OIDC refresh
  (`RootLayout` exits before `getSession()` and `unreadNotices()` when
  `x-give-embed === "1"`), neutralizes any spoofed `x-give-embed` header to
  `"0"` everywhere else, and rejects mixed-case `/Embed*` paths with `404`,
  `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`,
  and `X-Robots-Tag: noindex, nofollow`. `proxy.ts` also excludes `/robots.txt`,
  `/sitemap.xml`, `/campaigns/*/statement/export`, `/transparency/export`,
  `/transparency/ledger.json`, `/u/[handle]/ledger.csv`, public Open Graph image
  routes (`/opengraph-image`, `/transparency/opengraph-image`,
  `/u/[handle]/opengraph-image`, `/campaigns/[slug]/opengraph-image`),
  `/api/cron`, `/api/analytics/`, `/auth/`, and `/media/public/` so cached
  public responses never carry rotated `Set-Cookie` headers (`#334`, `#336`,
  `#396`, `#429`, `#441`).
- CSV formula neutralization & JSON-LD escaping: `src/lib/csv.ts` neutralizes
  spreadsheet formula injection across leading `=`, `+`, `-`, `@`, `\t`, `\r`,
  and `\p{Cc}` / `\p{Cf}` / `\s` prefixes on
  `/campaigns/[slug]/statement/export` (`#336`, keyset-paginated `#353`,
  filter-aligned `#358`), public `/transparency/export` (`#429`, anonymous
  `dbAs()`, bounded up to 5,000 public campaigns with `X-Give-Truncated`,
  fail-closed `503`, and CDN `s-maxage=300` without `Set-Cookie`), public
  `/u/[handle]/ledger.csv` (`#441`, anonymous `dbAs()`, canonical handle check,
  zero PII, bounded up to 1,000 public campaigns with `X-Give-Truncated`,
  fail-closed `503`, and CDN `s-maxage=300` without `Set-Cookie`), personal
  `/me/ambassadors/export` (`#443`, strictly under `dbAs(token)`, zero donor
  PII, `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, and
  `noindex, nofollow`), personal `/me/plans/export` (`#444`, strictly under
  `dbAs(token)`, bounded up to 5,000 rows with `X-Give-Truncated`, `private,
no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, and `noindex, nofollow`),
  personal `/me/pledges/export` (`#453`, strictly under `dbAs(token)`, bounded
  up to 5,000 rows with `X-Export-Filtered` & `X-Give-Truncated`, `private,
no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, and `noindex, nofollow`),
  personal `/me/accounts/export` (`#454`, strictly under `dbAs(token)`, masked
  private audit CSV with `X-Export-Filtered` & `X-Give-Truncated`, `private,
no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, and `noindex, nofollow`),
  personal `/me/notices/export` (`#469`, strictly under `dbAs(token)` scoped to
  `user_id`, fail-closed `stoppedNoticeCampaigns` CTA suppression, rendered-only
  fields bounded up to 1,000 rows with `X-Export-Filtered`,
  `X-Export-Truncated`, and `X-Export-Scan-Capped`, `private, no-store`,
  `Vary: Cookie`, `no-referrer`, `nosniff`, and `noindex, nofollow`),
  owner-only
  `/me/campaigns/[id]/fulfillment/export` (`#339`, strictly under `dbAs(token)`
  with `private, no-store`, `no-referrer`, and `noindex`), personal
  `/me/contributions/export` (`#379`, strictly under `dbAs(token)` with
  `private, no-store`, `Vary: Cookie`, `no-referrer`, and `noindex`), owner-only
  `/me/campaigns/[id]/disbursements/export` (`#407`, zero-PII columns, strictly
  under `dbAs(token)` with `private, no-store`, `Vary: Cookie`, `no-referrer`,
  `nosniff`, and `noindex, nofollow`), owner-only
  `/me/campaigns/[id]/analytics/export` (`#409`, strictly under `dbAs(token)`
  with `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, and
  `noindex, nofollow`), owner-only `/me/campaigns/[id]/unmatched/export`
  (`#419`, zero-PII columns emitting only opaque `GV...` codes, strictly under
  `dbAs(token)` with `private, no-store`, `Vary: Cookie`, `no-referrer`,
  `nosniff`, and `noindex, nofollow`), owner/finance-only
  `/me/statements/[batchId]/export` (`#431`, SQL-enforced zero-PII columns,
  `row_no` keyset pagination up to 5,000 rows, strictly under `dbAs(token)` with
  `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, and
  `noindex, nofollow`), owner-only `/me/campaigns/[id]/supporters/export`
  (`#433`, `#264` owner-only isolation, boundary anonymous-supporter masking,
  fail-closed net-refund accounting, keyset pagination up to 5,000 rows,
  strictly under `dbAs(token)` with `private, no-store`, `Vary: Cookie`,
  `no-referrer`, `nosniff`, and `noindex, nofollow`), finance/admin-only
  `/admin/compliance/export` (`#445`, strict `FINANCE_ROLES` `404` gate under
  `dbAs(token)`, zero PII, fail-closed chunked RPCs, bounded up to 5,000
  campaigns with `X-Export-Filtered` & `X-Give-Truncated`, `private, no-store`,
  `Vary: Cookie`, `no-referrer`, `nosniff`, and `noindex, nofollow`),
  finance/admin-only `/admin/unmatched/export` (`#455`, strict `FINANCE_ROLES`
  `404` gate under `dbAs(token)`, zero `dbService()`, sanitized zero-PII
  descriptions, bounded up to 5,000 rows with `X-Export-Filtered` &
  `X-Give-Truncated`, `private, no-store`, `Vary: Cookie`, `no-referrer`,
  `nosniff`, and `noindex, nofollow`), moderation/admin-only
  `/admin/evidence/export` (`#456`, strict `MODERATION_ROLES` `404` gate under
  `dbAs(token)`, zero `dbService()`, zero PII, bounded up to 5,000 rows with
  `X-Export-Filtered` & `X-Give-Truncated`, `private, no-store`, `Vary: Cookie`,
  `no-referrer`, `nosniff`, and `noindex, nofollow`), finance/admin-only
  `/admin/refunds/export` (`#465`, strict `FINANCE_ROLES` `403` gate under
  `dbAs(token)`, zero `dbService()`, SLA aging audit CSV with
  `X-Export-Truncated`, `private, no-store`, `Vary: Cookie`, `no-referrer`,
  `nosniff`, and `noindex, nofollow`), finance/admin-only
  `/admin/accounts/export` (`#466`, strict `FINANCE_ROLES` `403` gate under
  `dbAs(token)`, zero `dbService()`, governance CSV omitting
  `verification_code` with `X-Export-Filtered`, `private, no-store`,
  `Vary: Cookie`, `no-referrer`, `nosniff`, and `noindex, nofollow`),
  finance/admin-only `/admin/inbound/export` (`#467`, strict `FINANCE_ROLES`
  `403` gate under `dbAs(token)`, zero `dbService()`, zero raw payloads with
  `X-Export-Filtered` & `X-Give-Truncated`, `private, no-store`, `Vary: Cookie`,
  `no-referrer`, `nosniff`, and `noindex, nofollow`), admin-only
  `/admin/emails/export` (`#467`, strict `admin`-only `403` gate via
  `dbAs(token)` before `dbService()` outbox read, strict email masking via
  `maskEmail` & `maskEmailsInText`, `X-Export-Filtered` & `X-Give-Truncated`,
  `private, no-store`, `Vary: Cookie`, `no-referrer`, `nosniff`, and
  `noindex, nofollow`), moderation/admin-only `/admin/payment-requests/export`
  (`#468`, strict `MODERATION_ROLES` `403` gate under `dbAs(token)`, zero
  `dbService()`, zero internal audit reasons or user PII with
  `X-Export-Filtered` & `X-Give-Truncated`, `private, no-store`, `Vary: Cookie`,
  `no-referrer`, `nosniff`, and `noindex, nofollow`), and
  admin-only
  `/admin/audit/export` (`#421`, strict `admin`-only RBAC under `dbAs(token)`,
  recursive PII/secret redaction with linear ReDoS-safe email and Vietnam phone
  regexes, `id DESC` keyset pagination up to 5,000 rows, `private, no-store`,
  `Vary: Cookie`, `no-referrer`, `nosniff`, and `noindex, nofollow`), while
  `safeJsonLd` (`src/lib/jsonld.ts`) escapes `<`, `\u2028`, and `\u2029` inside
  inline `<script type="application/ld+json">` tags (`#334`, `#376`, `#405`,
  `#442`, `#457`).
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
