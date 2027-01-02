# Changelog

What changed on `dev`, newest first. Each line names the issue and the PR
as `#issue / #PR`, or only the PR when it had no separate issue. Merging into
`main` deploys Production at https://give.vn via Vercel (see
`docs/product-owner-config.md`, #224 / #225, #238); promotions to `main` and
the database changes that reached Production are listed under "On Production".

The schema for these changes lives in DOS/DOS.Me `supabase/migrations`.
Migrations merged into DOS.Me `dev` run on the Beta Supabase branch only;
they reach Production with a separate, approved promotion of DOS.Me `main`.

## Unreleased (dev)

> **Status (2027-01-02): Active Development (Give v141 LIVE -> Give v142 on
> `dev`).** **Give v141** is LIVE on Production (`https://give.vn`, `PR #1845`,
> `dev` `c64dac43e93d98604a1efd226bda6c90f9163b51` -> `main`
> `fba728dd49f547a2b0359460f481a31ce400ed65`, merged `2027-01-02T07:41:50Z`,
> Vercel `dpl_DSLPS4QGs78NUS2ZTJhJ5aNSZqdS`, Node `24.x`, `15/15` smoke PASS +
> browser dogfood PASS; closed `#1834`–`#1838`; `0` DB migrations, `0` env var
> changes, `0 đồng` AI Gateway spend, `0` public `Set-Cookie`). Rollback
> baseline: **Give v140** (`PR #1833`, `main`
> `776a429a2e05370a6f80350eab6c2337a0cfbed5`, Vercel
> `dpl_FDBPuyTrLjuaActZBgqf3vTPZiQA`, Node `24.x`). Next release **Give v142**
> on `dev` follows hotfix `PR #1847` (`1b94fa92`) and starts with `Give v142A`
> (`#1848`: post-v141 precision polish & Give v141 LIVE docs sync). Cross-repo
> DB Phase 1 PRs: `DOS/DOS.Me#3774` (`#1778`, Late Pledges / InDemand,
> `2f3622d1`) and `DOS/DOS.Me#3778` (`#1780`, Fulfillment automation: bulk
> tracking, auto-emails & digital rewards, `b40b08af`) are **MERGED** on
> `DOS/DOS.Me` `dev`; `DOS/DOS.Me#3775` (`#1779`, Organization Hubs & P2P Team
> Fundraisers) and `DOS/DOS.Me#3780` (`#1781`, Outbound webhooks & instant
> Telegram/Zalo OA alert queue) remain **open**; `DOS/DOS.Me#3669` (`bcaccf87`)
> & `#3670` (`c2519e28`) remain merged on `DOS/DOS.Me` `dev`, awaiting
> `DOS.Me PO` `dev -> main` before Phase 2 web PRs `#1639`/`#1640` hit
> Production.

- Give v142A: Post-v141 precision polish & Give v141 LIVE docs sync (clarified
  in `public-guides.ts` that All-or-Nothing crowdfunding campaigns finalize at
  campaign deadline before opening the VietQR payment collection window; added
  unedited 1-tap reward tier preset placeholder guard in `reward-tier-presets.ts`,
  `reward-actions.ts`, and `RewardTierPresets.tsx`; updated `GUIDES_RSS_TITLE`
  in `rss-feed.ts` and `GUIDES_JSON_FEED_TITLE` to cover both Crowdfunding and
  transparent charity; removed U+2014 em-dashes from rendered demo campaign and
  tier titles in `demo-campaign.ts`, `demo-campaign-cards.ts`, and
  `PublicLaunchStepPreview.tsx`; synced verified Give v141 LIVE metadata in
  `docs/Platform-Roadmap.md` and `CHANGELOG.md`) (`#1848`).
- Give v141.1 hotfix: Avoided false Sacombank attribution and cleared stale
  paste results in `/kiem-tra-sao-ke` (`#1847`, `1b94fa92`).

### Give v141 (2027-01-02)

Promoted to Production via `PR #1845` (`dev`
`c64dac43e93d98604a1efd226bda6c90f9163b51` -> `main`
`fba728dd49f547a2b0359460f481a31ce400ed65`, merged `2027-01-02T07:41:50Z`,
Vercel `dpl_DSLPS4QGs78NUS2ZTJhJ5aNSZqdS`, Node `24.x`). Verified `15/15` smoke
PASS + browser dogfood PASS on `https://give.vn`. Closed `#1834` (`PR #1840`,
`fdb07d8f` + cross-PR hotfix `PR #1844`, `c64dac43`), `#1835` (`PR #1839`,
`5ff40f98`), `#1836` (`PR #1841`, `c9434ff5`), `#1837` (`PR #1843`,
`87a82315`), and `#1838` (`PR #1842`, `0bf712aa`) `Done` (`0` DB migrations,
`0` env var changes, `0 đồng` AI Gateway spend, `0` public `Set-Cookie`).
Rollback baseline: Give v140 (`PR #1833`, `main`
`776a429a2e05370a6f80350eab6c2337a0cfbed5`, Vercel
`dpl_FDBPuyTrLjuaActZBgqf3vTPZiQA`, Node `24.x`).

- Give v141A: Post-v140 precision polish, `/nha-sang-tao` & `/du-toan-goi-von`
  `speculation-rules.ts` / `llms-txt.ts` sync (`PUBLIC_GUIDES.length` = `9` via
  `#1844`), & Give v139–v140 LIVE docs sync (`#1834` / `#1840`, `fdb07d8f`;
  `#1844`, `c64dac43`).
- Give v141D: 5-milestone Vietnamese crowdfunding social launch kit
  (Pre-Launch VIP -> 48h Last Call) in `CampaignLaunchKitPanel.tsx` with Decree
  13 zero-PII and canonical HTTPS allowlist (`#1837` / `#1843`, `87a82315`).
- Give v141E: Crowdfunding-First discovery quick filters (`Dự án sáng tạo`,
  `Sắp mở quỹ`, `Từ thiện minh bạch`, `Tất cả`) + Creator Acquisition Strip
  (`/nha-sang-tao`, `/du-toan-goi-von`) on `/chien-dich` (`#1838` / `#1842`,
  `0bf712aa`).
- Give v141C: 1-tap crowdfunding reward tier presets for 3 Vietnam creator
  verticals (Board Game/Books, Indie Game/Software, Craft/Hardware/OCOP) inside
  editable `back` tier editor with overwrite confirmation (`#1836` / `#1841`,
  `c9434ff5`).
- Give v141B: Vietnamese Crowdfunding Creator 30-Day Playbook
  (`/huong-dan/goi-von-cong-dong`) featured first on `/huong-dan` with
  `HowTo`/`FAQPage`/`BreadcrumbList` JSON-LD, `opengraph-image` `proxy.ts`
  bypass, and `/sitemap.xml` inclusion (`37` static URLs) (`#1835` / `#1839`,
  `5ff40f98`).

### Give v140 (2027-01-02)

Promoted to Production via `PR #1833` (`dev`
`34fe511e662a618b0baa4d88048dfd618d37f9a5` -> `main`
`776a429a2e05370a6f80350eab6c2337a0cfbed5`, merged `2027-01-02T05:11:07Z`,
Vercel `dpl_FDBPuyTrLjuaActZBgqf3vTPZiQA`, Node `24.x`). Verified `12/12` smoke
PASS + browser dogfood PASS on `https://give.vn`. Closed `#1826` (`PR #1831`,
`cfb5e368`), `#1827` (`PR #1830`, `850095df`), and `#1828` (`PR #1832`,
`34fe511e`) `Done` (`0` DB migrations, `0` env var changes, `0 đồng` AI Gateway
spend, `0` public `Set-Cookie`). Rollback baseline: Give v139 (`PR #1825`,
`main` `a486c33ba32f53713a9089c1f3dc8e53a5dd4cc7`, Vercel
`dpl_4PrEM441hhWiey7W38uGGXPL1vmK`, Node `24.x`).

- Give v140E: Owner-only 3-step Conversion Funnel card (`#conversion-funnel`) on
  `/quan-ly/chien-dich/[id]` using zero-PII `dbAs()` aggregate counts,
  preserving `#264` co-organizer isolation and honest `live`/`failed` `back`
  states (`#1828` / `#1832`, `34fe511e`).
- Give v140C: Creator Launch Readiness Simulator (`0.5%`–`5.0%`, deterministic
  `BigInt` math), `30–40 ngày` duration guidance, neutral `#1208` disclaimer,
  CSV snapshot rows, and KPI `whitespace-nowrap` polish on `/du-toan-goi-von`
  (`#1826` / `#1831`, `cfb5e368`).
- Give v140D: Give Founding Creators Program landing page (`/nha-sang-tao`)
  targeting Indie Game & Board Game, Sách, truyện tranh & xuất bản độc lập, and
  Nghệ thuật & sản phẩm sáng tạo giới hạn, with
  `WebPage`/`FAQPage`/`BreadcrumbList` JSON-LD, `sitemap.ts` entry (`36` static
  URLs), and `loading.tsx`/`error.tsx` (`#1827` / `#1830`, `850095df`).

### Give v139 (incl. v138) (2027-01-02)

Promoted to Production via `PR #1825` (`dev`
`3eb6a45bbc1265af41b5e931ea8944543bbb50a0` incl. hotfix `PR #1829` -> `main`
`a486c33ba32f53713a9089c1f3dc8e53a5dd4cc7`, merged `2027-01-02T04:21:35Z`,
Vercel `dpl_4PrEM441hhWiey7W38uGGXPL1vmK`, Node `24.x`). Verified `28/28` smoke
PASS + `3/3` browser dogfood PASS on `https://give.vn`. Closed `#1803`–`#1812`
`Done` + hotfix `PR #1829` (`3eb6a45b`) (`0` DB migrations, `0` env var
changes, `0 đồng` AI Gateway spend, `0` public `Set-Cookie`). Rollback baseline:
Give v137 (`PR #1801`, `main` `99a880a365efe69c9b0263f653a86377150957b9`, Vercel
`dpl_G2dNNza8pT8hBKwAinbMsByQooAd`, Node `24.x`).

- Post-v139 hotfix: Clarified carrier CSV manual mapping, fixed `Số` prefix,
  tightened draft stage guard, and added `Speculation-Rules` exclusions on
  per-campaign update feeds (`#1829`, `3eb6a45b`).
- Give v139D: 1-click Vietnam carrier bulk CSV export (`GHTK`, `GHN`, `Viettel
Post`) with formula-injection neutralization, readiness chips, and province
  breakdown on `/quan-ly/chien-dich/[id]/giao-qua` (`#1811` / `#1823`,
  `872d8f08`).
- Give v138D: Telegram, Threads, and LinkedIn share targets with HTTPS-only
  sanitization and GA4 allowlist (`#1806` / `#1824`, `e0b6ddfa`).
- Give v139E: Pre-launch Early Bird VIP waitlist panel (`approved` `back`
  campaigns) and Group-Buy share booster (`#1812` / `#1822`, `df7801b2`).
- Give v138A: Per-campaign updates RSS 2.0 (`feed.xml`) & JSON Feed 1.1
  (`feed.json`), `proxy.ts` bypass, and `<link rel="alternate">` discovery
  (`#1803` / `#1821`, `767ce469`).
- Give v139A: Crowdfunding-First homepage repositioning and 5 authentic
  Vietnamese starter templates (`#1808` / `#1819`, `2f81df86`).
- Give v139B: True HTTP `200` `/trai-nghiem` demo hub, flagship `ky-su-dai-viet`
  demo, and Crowdfunding Pro campaign page (Production Timeline, Reward Tier
  Comparison Matrix, Transparent Production Trust block) (`#1809` / `#1820`,
  `710b9d0b`).
- Give v139C: Browser-local Creator Crowdfunding Budget, Shipping & Break-Even
  Calculator (`/du-toan-goi-von`, CSV export, CWE-598-safe `sessionStorage`
  launch handoff) (`#1810` / `#1818`, `73994d8e`).
- Give v138B: `/kiem-tra-sao-ke` direct paste-from-Excel/Sheets/Zalo (TSV/CSV,
  100% browser-local) (`#1804` / `#1816`, `b455b67c`).
- Give v138E: Dynamic SVG transparency badge (`/embed/[slug]/badge.svg`,
  CSP-locked, zero-PII) and copyable Markdown/HTML snippets (`#1807` / `#1817`,
  `fc771010`).
- Give v138C: Enriched `buildCampaignJsonLd()` with `DonateAction`
  (`potentialAction` on `give` campaigns, canonical HTTPS `EntryPoint`,
  `startTime`/`endTime`, `priceCurrency: "VND"`), public `startDate`/`endDate`,
  explicitly labelled `funding` (`MonetaryGrant` `"Mục tiêu gây quỹ"` in
  `VND`), Decree-13 & `GV…` scrubbing; added `/trai-nghiem` entry to
  `sitemap.ts`; synced verified Give v137 LIVE metadata in `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` (`#1805` / `#1815`, `13f8ec2a`).

### Give v137 (2027-01-02)

Promoted to Production via `PR #1801` (`dev`
`5a4c6fe64e7daf4eb9ce478146f09435716a345a` -> `main`
`99a880a365efe69c9b0263f653a86377150957b9`, merged `2027-01-02T00:52:51Z`,
Vercel `dpl_G2dNNza8pT8hBKwAinbMsByQooAd`, Node `24.x`). Verified `20/20` PASS
on `https://give.vn` and `0/22` `/kiem-tra` initial chunks with `canvas-cards`.
Closed `#1795` (`PR #1798`, `d900743a`), `#1796` (`PR #1799`, `ba068ef2`), and
`#1797` (`PR #1800`, `af614f51` + `PR #1802` CWE-598 `sessionStorage` hotfix,
`5a4c6fe6`) `Done` (`0` DB migrations, `0 đồng` AI Gateway spend). Rollback
baseline: Give v136 (`PR #1794`, `0d888539ff027d1a645c0c341b35a29953c97ebc`,
Vercel `dpl_DJQYz3VrAroPqtFppTCD16EAyfZz`).

- Give v137C: `/kiem-tra` 1-tap Decree-13-safe organizer handoff CTA to
  `/tao-chien-dich` (added pure `scrubTaoChienDichHandoffTitle`,
  `buildTaoChienDichHandoffHref`, and `stageTaoChienDichHandoffDraft` in
  `checker-shared.ts`; mounted secondary `"Tạo chiến dịch minh bạch trên Give"`
  `ButtonLink` with `prefetch={false}` inside `AiCheckerClient.tsx`, hidden for
  `danger`, `high`, `critical`, and forgery-`REJECT` verdicts; CWE-598 hotfix
  removed `?title=` and `?kind=charity` from the URL completely so free-form
  titles pass strictly via same-tab `sessionStorage` without overwriting
  existing in-progress drafts) (`#1797` / `#1800`, `af614f51` + CWE-598 hotfix).
- Give v137B: Post-v136 P3 polish and Give v136 LIVE docs sync (stripped
  `INVISIBLE_CHARS_RE` inside `normalizeStatementSearch()` in `statement.ts` so
  invisible-only `?q=%E2%80%8B` clears cleanly on `/chien-dich/[slug]/sao-ke`;
  switched `unmatched-workbench.ts` and `notices-workbench.ts` query length
  caps to surrogate-safe `Array.from(...).slice(0, MAX).join("").trim()`
  matching `supporters-roster.ts`; added a separate `numberFolded` candidate
  (`[\p{Nd}\p{No}]`) alongside the `\p{Nd}`-only `widthFolded` in
  `live-overlay.ts` so superscript/subscript/circled digits combined with
  `™`/`º` fold cleanly before PII checks without fusing adjacent `\p{No}`
  digits onto grouped full-width phones; synced verified Give v136 LIVE
  metadata, Node `24.x` Vercel alignment, and `DOS/DOS.Me` Phase 1 PR states
  in `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1796` / `#1799`,
  `ba068ef2`).
- Give v137A: Lazy-loaded `@/lib/canvas-cards` on `/kiem-tra` (extracted
  Canvas 2D PNG rendering from `verification-card.ts` into client-safe
  `verification-card-canvas.ts`, registered it in `client-boundary.test.ts`,
  switched `VerificationCardModal.tsx` to cached dynamic `import()` with
  hover/focus/touch preload, double-click guard, SVG fallback, and retry on
  chunk failure; verified zero static reachability via AST guard test)
  (`#1795` / `#1798`, `d900743a`).

### Give v136 (2027-01-01)

Promoted to Production via `PR #1794` (`main`
`0d888539ff027d1a645c0c341b35a29953c97ebc`, `dev`
`d8b3954bfa798649ca8b60a2d82aff454532979b`, merged `2027-01-01T15:57:58Z`,
Vercel `dpl_DJQYz3VrAroPqtFppTCD16EAyfZz`, **Node `24.x` fully aligned** incl.
Vercel project setting `nodeVersion: "24.x"`). Verified `20/20` PASS on
`https://give.vn`. Closed `#1791` (`PR #1792`, `ce17ea73`) and `#1772`
(`PR #1793`, `d8b3954b`) `Done` (`0` DB migrations, `0 đồng` AI Gateway spend).
Rollback baseline: Give v135 (`PR #1790`,
`57d0a58c8c8e9880e4f0f1fc62a1c6f37d983cdd`, Vercel
`dpl_2ZithMQeWRzttCRFMEi66LMEEEiV`).

- Pinned `apps/web` `engines.node` to `24.x` with guard test (`#1772` /
  `#1793`, `d8b3954b`).
- Give v136A: Post-v135 OBS overlay NFKC/edge hardening, invisible-query
  normalization, bare `CMT`/`số chứng minh` 6-digit PII labels, and Give v135
  LIVE docs sync (applied `.normalize("NFKC")` inside
  `sanitizePublicDonorName()` before `GV_REFERENCE_CODE_RE` &
  `detectTextPiiKinds()` and tightened `isValidLiveOverlayPayload` to
  `record.asset === "VND"` in `live-overlay.ts`; fixed the 10s timeout abort
  race in `LiveOverlayClient.tsx` so polling always reschedules cleanly; gated
  the OBS overlay generator on VND campaigns in `CampaignLaunchKitPanel.tsx`;
  added generic `"Tìm kiếm"` chip fallback for invisible-only `?q=%E2%80%8B` on
  `/chien-dich/[slug]/sao-ke`; normalized invisible-only `?q=\u200b\u200c\uFEFF`
  to empty search before filtering/counting in `unmatched-workbench.ts`,
  `supporters-roster.ts`, and `notices-workbench.ts` plus defensive empty-state
  fallback on `/quan-ly/thong-bao`; added `CMT`, `số chứng minh`, and
  `so chung minh` to 6-digit `BOUNDED_PII_LABEL_RE` in `print-query-mask.ts`;
  synced verified Give v135 LIVE metadata in `CHANGELOG.md` and
  `docs/Platform-Roadmap.md`) (`#1791` / `#1792`, `ce17ea73`).

### Give v135 (2027-01-01)

Promoted to Production via `PR #1790` (`main`
`57d0a58c8c8e9880e4f0f1fc62a1c6f37d983cdd`, `dev`
`6a201fce61229facc3e647ad81948b5b62733085`, merged `2027-01-01T14:54:09Z`,
Vercel `dpl_2ZithMQeWRzttCRFMEi66LMEEEiV`). Verified `20/20` PASS on
`https://give.vn`. Closed `#1777` (`PR #1785`, `d0ccc32a`) and `#1788`
(`PR #1789`, `6a201fce`) `Done` (`0` DB migrations, `0 đồng` AI Gateway spend).
Rollback baseline: Give v134 (`PR #1786`,
`6ee263bb0a5338682007b3ae658ab7f12955505b`, Vercel
`dpl_GqLmxnnTNw79Scm9wToTnVbc5Eey`).

- Give v135A: Post-v134 print/PII hardening and Give v134 LIVE docs sync
  (routed `q` through `maskPrintableCampaignQuery()` before building
  `printFilterParts` / `PrintVerificationHeader` `contextNote` on
  `/chien-dich/[slug]/sao-ke`; moved `PHONE` into
  `UNBOUNDED_LEFT_PII_LABEL_RE`, allowed optional `[^\p{L}\p{Nd}]*`
  inter-syllable separators for Vietnamese written-out labels, and added
  `chứng minh nhân dân` / `chung minh nhan dan` in `print-query-mask.ts`;
  guarded filter chips and empty states on `maskedQuery` across 6 `/quan-ly`
  callers against invisible-only `?q=%E2%80%8B`; added shared
  `printWithoutQueryParam()` (`@/lib/print-without-query`) on
  `/admin/{accounts,reports,refunds,unmatched}`, `/chien-dich/[slug]/sao-ke`,
  and `/quan-ly` (`chien-dich`, `chua-khop`, `nguoi-ung-ho`, `giao-qua`,
  `giao-qua/phieu-dong-goi`) print buttons to strip `?q=` during
  `window.print()` and restore on `afterprint`, plus `print:hidden` defense-in-depth on
  `/admin/{accounts,reports,unmatched,inbound,account-swaps}` filter
  containers; synced verified Give v134 LIVE metadata in `CHANGELOG.md` and
  `docs/Platform-Roadmap.md`) (`#1788` / `#1789`, `6a201fce`).
- Added OBS livestream donation ticker overlay (`/embed/[slug]/live`)
  (`#1777` / `#1785`, `d0ccc32a`).

### Give v134 (2027-01-01)

Promoted to Production via `PR #1786` (`main`
`6ee263bb0a5338682007b3ae658ab7f12955505b`, `dev`
`191c47e22c60f9dc56015ad58f4eadce89f3c419`, merged `2027-01-01T14:07:14Z`,
Vercel `dpl_GqLmxnnTNw79Scm9wToTnVbc5Eey`). Verified `19/19` live checks PASS
and `20/20` JS chunk lazy PASS on `https://give.vn`. Closed `#1762` (`PR #1784`,
`44b8cef0`), `#1763` (`PR #1775`, `e8e1f7ee`), `#1764` (`PR #1776`,
`9383088a`), `#1765` (`PR #1774`, `54d80e13`), `#1766` (`PR #1782`,
`56a10872`), and `#1773` (`PR #1783`, `3bebef36` + CWE-359 hotfix `PR #1787`,
`191c47e2`) `Done` (`0` DB migrations, `0 đồng` AI Gateway spend). Rollback
baseline: Give v133 (`PR #1770`, `6f7594f62712305075382f7886f922adb41032b8`,
Vercel `dpl_YU5vAoygjX8NpTmUvJZgNgPKCyBG`).

- Redacted glued-left and Vietnamese full-word PII labels in print query masker
  (`#1773` / `#1787`, `191c47e2`).
- Replaced print query regex matcher with fail-closed rule (`#1773` / `#1783`,
  `3bebef36`).
- Give v134A: Post-v133 hardening, `plain-language-guard.test.ts`
  registrations, non-masker deferred review follow-ups, `giao-qua` chip mask &
  Give v133 LIVE docs sync (registered
  `app/admin/accounts/PrintAccountsButton.tsx` and
  `app/admin/reports/PrintReportsButton.tsx` in
  `plain-language-guard.test.ts`; restored default rejection on
  `fetchSpy.mockReset()` in `campaign-alerts.test.ts` lines 1281, 1324, 1469;
  aligned `Tải CSV` and `Nhật ký kiểm toán` heights (`min-h-11`) beside print
  buttons on `/admin/refunds` and `/admin/unmatched`; used
  `printFilterParts.length` directly on `/admin/unmatched` and removed unused
  `countActiveAdminUnmatchedFilters` import; masked `effectiveFilters.q` via
  `maskPrintableCampaignQuery()` in `/quan-ly/chien-dich/[id]/giao-qua` screen
  chip and `aria-label`; fixed `Give v133D` label and synced Give v133 LIVE
  metadata, `#1753` (`v133E`), `#1725`, and `PR #1768` in `CHANGELOG.md` and
  `docs/Platform-Roadmap.md`) (`#1762` / `#1784`, `44b8cef0`).
- Lazy-loaded canvas export modules on `/tao-poster-qr` (`#1766` / `#1782`,
  `56a10872`).
- Give v134B: Added `/admin/accounts` A4 `'In / Lưu PDF'` button and PII-safe
  print summary (`#1763` / `#1775`, `e8e1f7ee`).
- Give v134C: Added `/admin/reports` A4 `'In / Lưu PDF'` button and PII-safe
  active-filters summary (`#1764` / `#1776`, `9383088a`).
- Give v134D: Masked raw `filters.q` in `/quan-ly` chips and empty states
  (`#1765` / `#1774`, `54d80e13`).

### Give v133 (2027-01-01)

Promoted to Production via `PR #1770` (`main`
`6f7594f62712305075382f7886f922adb41032b8`, `dev`
`24da61a192b9e694646019e697aa37124de63f50`, merged `2027-01-01T12:43:49Z`,
Vercel `dpl_YU5vAoygjX8NpTmUvJZgNgPKCyBG` /
`https://give-8h55bqb11-metados.vercel.app`, `● Ready`, build `1m31s`, aliased
to `https://give.vn`). Verified `17/17` live checks PASS on `https://give.vn`
(`0 Set-Cookie`, `err=False`, `/lien-he` Radix Accordion + distinct
`CopyButton`, `/du-toan` & `/de-xuat-csr` distinct `CopyButton`, true `404`
invariant). Closed `#1749` (`PR #1769` + CWE-359/200 hotfix `PR #1771`),
`#1750` (`PR #1759`), `#1751` (`PR #1761`), `#1752` (`PR #1760`), and `#1753`
(`PR #1767`) `Done`, plus dependency upgrades `#1725` (`radix-ui 1.8.4 ->
1.10.1`) and `PR #1768` (`undici 7.30.5 -> 8.14.1` compat patching 13 CVEs,
supersedes closed `#1722`) (`0` DB migrations, `0 đồng` AI Gateway spend).
Rollback baseline: Give v132 (`PR #1757`,
`f4d2bad996d36c63826795689e32e4e102fa3398`, Vercel
`dpl_54s9fQ69PR5LnuthLz5uN9HpuiRc`).

- Give v133A: Post-v132 hardening, legacy & v133 print-button guard
  registrations, deferred v132 P2/P3 fixes & Give v132 LIVE docs sync
  (registered the 7 legacy `Print*Button.tsx` files plus
  `app/admin/unmatched/PrintUnmatchedAdminButton.tsx` and
  `app/admin/refunds/PrintRefundsAdminButton.tsx` in
  `plain-language-guard.test.ts`; updated `print-query-mask.ts` to drop a
  false 12-digit CCCD match when an overlapping phone match ends after it
  (`0101 0912 34 56 78` -> `0101 09****678`) and to allow 2-digit-year
  `DD.MM.YY`/`DD-MM-YY` dates to be overridden when a phone match starting
  earlier fully contains them while keeping 4-digit-year and standalone
  2-digit-year dates strictly protected; passed normalized `filters` into
  `hasActiveSupportersFilters(...)` on `/quan-ly/chien-dich/[id]/nguoi-ung-ho`;
  aligned `Tải CSV` button height (`min-h-11`) beside print buttons on
  `/admin/audit` and `/admin/compliance`; synced Give v132 LIVE metadata
  including `v132A`–`v132E`, Dependabot `#1726`/`#1723`/`#1724`/`#1725`, and
  early v133 merges `#1759`–`#1761` in `CHANGELOG.md` and
  `docs/Platform-Roadmap.md`) (`#1749` / `#1769`, `310676fa` + CWE-359/200
  hotfix `#1771`, `24da61a1`).
- Give v133E: Disambiguated duplicate `CopyButton` accessible names (`#1753` /
  `#1767`, `c42f1b88`).
- Dependency upgrade: Bumped `undici` from `7.30.5` to `8.14.1` with HTTP/1.1
  `undici.fetch` compat (patches 13 CVEs; supersedes closed `#1722`)
  (`#1768`, `7b16e274`).
- Give v133C: Added A4 `'In / Lưu PDF'` print button and print active-filters
  summary to `/admin/unmatched` (`#1751` / `#1761`, `ee8c615a`).
- Give v133B: Masked search query on printable A4 packing slips
  (`/quan-ly/chien-dich/[id]/giao-qua/phieu-dong-goi`) (`#1750` / `#1759`,
  `3e68b2e4`).
- Give v133D: Added A4 `'In / Lưu PDF'` print button and PII-masked print
  summary to `/admin/refunds` (`#1752` / `#1760`, `7eec76a2`).
- Dependency upgrade: Bumped `radix-ui` from `1.8.4` to `1.10.1` (`#1725`,
  `9ffaf095`).

### Give v132 (2027-01-01)

Promoted to Production via `PR #1757` (`main`
`f4d2bad996d36c63826795689e32e4e102fa3398`, `dev`
`cacb3e9d1aa7b27fde06182bc8e0a6fab6b1d400`, merged `2027-01-01T11:02:44Z`,
Vercel `dpl_54s9fQ69PR5LnuthLz5uN9HpuiRc` /
`https://give-pkbkphta4-metados.vercel.app`, `● Ready`, build `1m34s`, aliased
to `https://give.vn`). Verified `15/15` live checks PASS on `https://give.vn`
(`0 Set-Cookie`, `/lien-he` distinct `CopyButton` accessible names,
`/doanh-nghiep` `max-sm:w-full`, `/don-vi-to-chuc` `In / Lưu PDF`, true `404`
invariant). Closed `#1738` (`PR #1756` + CWE-201 hotfix `PR #1758`), `#1739`
(`PR #1748`), `#1740` (`PR #1754`), `#1741` (`PR #1747`), and `#1742`
(`PR #1755`, SWAT acc3) `Done`, plus Dependabot `#1726` (`prettier 3.10.3`),
`#1723` (`sharp 0.35.6`), and `#1724` (`turbo 2.11.18`) (`0` DB migrations,
`0 đồng` AI Gateway spend). Rollback baseline: Give v131 (`PR #1746`,
`09d4aefa8ae70c20d90f85d6557d5b7cc618a4f6`, Vercel
`dpl_7sXNgG4BS1vhRPsLYsdrSKJG28vN`).

- Give v132A: Post-v131 hardening, `/lien-he` `CopyButton` accessible-name
  disambiguation, print-button guard registrations, `print-query-mask.ts` PII
  edge-case fixes & Give v131 LIVE docs sync (differentiated the two
  `CopyButton` `name` props on `/lien-he` as `"email liên hệ chính thức"` and
  `"email báo cáo vi phạm"` with distinct accessible-name assertions in
  `page.test.ts`; registered `app/doanh-nghiep/PrintSponsorsButton.tsx`,
  `app/admin/audit/PrintAuditButton.tsx`, and
  `app/admin/compliance/PrintComplianceButton.tsx` in
  `plain-language-guard.test.ts`; added `max-sm:w-full` on
  `<PrintSponsorsButton />` for mobile width parity with `/don-vi-to-chuc`;
  trimmed `filters.q` on `/quan-ly/chien-dich/[id]/nguoi-ung-ho` so
  whitespace-only queries never print empty quotes; extended
  `maskPrintableCampaignQuery()` without Safari `< 16.4` lookbehinds to cover
  mixed domestic separators (`0912 345.678`), digit-ending valid `GV` codes
  glued to phones, parenthesized domestic phones (`(024)` / `(0912)`),
  `(+84) 0912345678` prefix (`(+84) 09****678`), and unlabelled glued
  (`lan079095001234`) or separator-split (`079 095 001 234`) 12-digit CCCDs;
  tightened the `giao-qua` email loop test to assert
  `not.toContain(email.split("@")[0])`; synced Give v131 LIVE metadata including
  `v131A`–`v131E` and Dependabot patches `#1726`/`#1723`/`#1724` in
  `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1738` / `#1756`,
  `372bcb89` + CWE-201 hotfix `#1758`, `cacb3e9d`).
- Give v132B: Added `/admin/audit` A4 print button and non-PII active filters
  summary (`#1739` / `#1748`, `b855809f`).
- Give v132C: Added `/admin/compliance` A4 `'In / Lưu PDF'` button and print
  active-filters summary (`#1740` / `#1754`, `c9ac04dc`).
- Give v132D: Reused `maskPrintableCampaignQuery()` on `chua-khop` print
  summary (`#1741` / `#1747`, `d8380538`).
- Give v132E: Guarded `VndAmountField` IME events with `isImeEvent` (SWAT acc3)
  (`#1742` / `#1755`, `d5b0c56b`).

### Give v131 (2027-01-01)

Promoted to Production via `PR #1746` (`main`
`09d4aefa8ae70c20d90f85d6557d5b7cc618a4f6`, `dev`
`7aa86bc3f0710a1a91ae59a2d2394283cf539b32`, merged `2027-01-01T09:15:40Z`,
Vercel `dpl_7sXNgG4BS1vhRPsLYsdrSKJG28vN` /
`https://give-j98g61qxd-metados.vercel.app`, `● Ready`, build `1m31s`, aliased
to `https://give.vn`). Verified `16/16` live checks PASS on `https://give.vn`
(`12/12` standard routes + `/don-vi-to-chuc`, `/doanh-nghiep`,
`/kiem-tra-sao-ke`, `/nghi-dinh-93` `200`, `0 Set-Cookie`, `In / Lưu PDF` on
`/don-vi-to-chuc` & `/doanh-nghiep`). Closed `#1727` (`PR #1744`), `#1728`
(`PR #1737`), `#1729` (`PR #1736`), `#1730` (`PR #1735`), and `#1731`
(`PR #1743` + P1 hotfix `PR #1745`) `Done` (`0` DB migrations, `0 đồng` AI
Gateway spend). Rollback baseline: Give v130 (`PR #1734`,
`76e6fea745da907dabbc5de17e0dfb065c2e6fae`, Vercel
`dpl_FXF85dEZHCq6gUGJEvTQmeJfVE6R`).

- Give v131A: Post-v130 hardening, 4 `isImeEvent` guards, shared
  `maskPrintableCampaignQuery()` helper, Dependabot triage & Give v130 LIVE
  docs sync (adopted `isImeEvent(event.nativeEvent)` from
  `@/lib/keyboard-shortcuts` in `AiCheckerClient.tsx`,
  `OrganizerProfileForm.tsx`, `CampaignPreflightAssistant.tsx`, and
  `DosClawChatPanel.tsx` with `isComposing` and Safari `keyCode === 229` tests;
  extracted `maskPrintableCampaignQuery()` to `apps/web/src/lib/print-query-mask.ts`,
  registered it in `client-boundary.test.ts`, ran email redaction before phone
  masking so `0912345678@example.vn` collapses to `[email đã ẩn]`, hardened
  trailing-letter, separator-glued, bare `84`, `+84`, and exact-`GV`-prefixed
  glued phone forms while keeping valid `GV` reference codes intact, and reused
  it on `/quan-ly/chien-dich/[id]/nguoi-ung-ho`; registered
  `app/dieu-khoan/PrintTermsButton.tsx`, `app/bao-mat/PrintPrivacyButton.tsx`,
  and `app/don-vi-to-chuc/PrintOrganizersButton.tsx` in
  `plain-language-guard.test.ts`; triaged open Dependabot PRs `#1722`–`#1726`
  for separate merge review; synced Give v130 LIVE metadata including
  `v130A`–`v130E` in `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1727` /
  `#1744`, `b751e0d5`).
- Give v131B: Added A4 `'In / Lưu PDF'` print button on `/don-vi-to-chuc`
  (`PrintOrganizersButton.tsx`) (`#1728` / `#1737`, `ebbab8b3`).
- Give v131C: Added A4 `'In / Lưu PDF'` print button on `/doanh-nghiep`
  (`PrintSponsorsButton.tsx`) (`#1729` / `#1736`, `9a2d7dd3`).
- Give v131D: Lazy-loaded PNG card renderers on `/kiem-tra-sao-ke` and
  `/nghi-dinh-93` (`#1730` / `#1735`, `541101d2`).
- Give v131E: Added print active-filters summary on
  `/quan-ly/chien-dich/[id]/giao-qua` and switched query masking onto
  `maskPrintableCampaignQuery()` (`#1731` / `#1743`, `d6837623` + P1 hotfix
  `#1745`, `7aa86bc3`).

### Give v130 (2027-01-01)

Promoted to Production via `PR #1734` (`main`
`76e6fea745da907dabbc5de17e0dfb065c2e6fae`, `dev`
`84414fcf351bbad41c438269d6132a35edf620ce`, merged `2027-01-01T07:52:12Z`,
Vercel `dpl_FXF85dEZHCq6gUGJEvTQmeJfVE6R` /
`https://give-kulookb22-metados.vercel.app`, `● Ready`, build `1m26s`, aliased
to `https://give.vn`). Verified `15/15` live checks PASS on `https://give.vn`
(`12/12` standard routes + `/lien-he`, `/dieu-khoan`, `/bao-mat` `200`,
`0 Set-Cookie`, `404 cache-control: no-store` on missing feeds, true `404` on
invalid campaign slugs, `In / Lưu PDF` on all 3, `CopyButton` on `/lien-he`).
Closed `#1710` (`PR #1733`), `#1711` (`PR #1719`), `#1712` (`PR #1720`),
`#1713` (`PR #1721`), and `#1714` (`PR #1732`) `Done` (`0` DB migrations,
`0 đồng` AI Gateway spend). Rollback baseline: Give v129 (`PR #1718`,
`4bef969b7997a7aecea306a95d7fba630134f2e4`, Vercel
`dpl_5ZkmUekqerh3ik9jqHRAB7VSQxVs`).

- Give v130A: Post-v129 hardening, `doanh-nghiep` & print-button guard
  registrations, `OrganizerCampaignsFilter` `@/lib/keyboard-shortcuts` adoption,
  and Give v129 LIVE docs sync (registered `app/doanh-nghiep/page.tsx`, the 4
  v129 print buttons `PrintGuideButton.tsx`, `PrintMyCampaignsButton.tsx`,
  `PrintUnmatchedButton.tsx`, `PrintBackerPledgesButton.tsx`, and the 3 v130
  Wave 1 print buttons `PrintSupportersButton.tsx`, `PrintFulfillmentButton.tsx`,
  `PrintContactButton.tsx` in `plain-language-guard.test.ts`; migrated
  `OrganizerCampaignsFilter.tsx` onto `@/lib/keyboard-shortcuts` with `/` search
  focus shortcut, IME/editable/modal guards, shortcut hint, and unit tests;
  added `hidden print:block` `data-print-active-filters` disclosure with
  `maskStatementDescription`-masked `q` before `CampaignPortfolioList` on
  `/quan-ly/chien-dich`; tightened the unavailable-`window.print` error listener
  in `PrintMyCampaignsButton.test.ts`; updated all 4 `#1706` lazy PNG preload
  smoke tests to dispatch bubbling `pointerover` and assert dynamic import
  invocation; guarded `EMAIL_RE` in `monthly-plan-ics.ts` when no `.` follows
  `@`; synced Give v129 LIVE metadata including `v129A`–`v129E` and `#1706` in
  `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1710` / `#1733`,
  `84414fcf`).
- Give v130B: Added A4 `'In / Lưu PDF'` print button on
  `/quan-ly/chien-dich/[id]/nguoi-ung-ho` (`PrintSupportersButton.tsx`) (`#1711`
  / `#1719`, `35a48ea3`).
- Give v130C: Added A4 `'In / Lưu PDF'` print button on
  `/quan-ly/chien-dich/[id]/giao-qua` (`PrintFulfillmentButton.tsx`) (`#1712` /
  `#1720`, `5116229e`).
- Give v130D: Added `CopyButton` and `PrintContactButton` on `/lien-he` (`#1713`
  / `#1721`, `ae2115d4`).
- Give v130E: Added A4 `'In / Lưu PDF'` print buttons on `/dieu-khoan` and
  `/bao-mat` (`PrintTermsButton.tsx`, `PrintPrivacyButton.tsx`) (`#1714` /
  `#1732`, `e834e776`).

### Give v129 (2027-01-01)

Promoted to Production via `PR #1718` (`main`
`4bef969b7997a7aecea306a95d7fba630134f2e4`, `dev`
`5ed182ca5ffa524d34d7bdd982dc6551108bad7b`, merged `2027-01-01T06:34:52Z`,
Vercel `dpl_5ZkmUekqerh3ik9jqHRAB7VSQxVs` /
`https://give-g2lije5ry-metados.vercel.app`, `● Ready`, build `1m31s`, aliased
to `https://give.vn`). Verified `13/13` live checks PASS on `https://give.vn`
(`12/12` standard routes + `/huong-dan/gay-quy-nghi-dinh-93` `200`,
`0 Set-Cookie`, `404 cache-control: no-store` on missing feeds, true `404` on
invalid campaign slugs, `data_guide_share=True`, `print_label=True`). Closed
`#1698` (`PR #1717`), `#1699` (`PR #1707`), `#1700` (`PR #1708`), `#1701`
(`PR #1715`), `#1702` (`PR #1709`), and `#1706` (`PR #1716`) `Done` (`0` DB
migrations, `0 đồng` AI Gateway spend). Rollback baseline: Give v128
(`PR #1705`, `9d40be8598a1a47fc3d01a3939ec11ab331e9970`, Vercel
`dpl_5KkE3Hiyoe3AktabM866Y6GtquHZ`).

- Give v129A: Post-v128 hardening, shared `keyboard-shortcuts` adoption, guard
  registrations & Give v128 LIVE docs sync (registered `lib/keyboard-shortcuts.ts`
  in `client-boundary.test.ts` and `NoticeSearchInput.tsx`,
  `PrintDisbursementsButton.tsx`, and `PrintAccountsButton.tsx` in
  `plain-language-guard.test.ts`; refactored `FollowingSearchEnhancer.tsx` and
  `NoticeSearchInput.tsx` onto `@/lib/keyboard-shortcuts`; added print-only
  active-filters summary with `filtered/total` count and closed-`<details>`
  print notes on `/quan-ly/tai-khoan`; tightened `monthly-plan-ics.ts`
  letter-glued `GV` exemption for case-insensitive trailing words after year or
  1-3 digit counts and noun-guarded `YYYY - count` forms; added explicit
  `width={16} height={16}` on `PrintAccountsButton.tsx`'s `<PrinterIcon />`;
  guarded `data-print-active-filters` on `/quan-ly/chien-dich/[id]/giai-ngan`
  against stale/unknown `?milestone=` filters; tightened the unavailable
  `window.print` test in `PrintStatementsButton.test.ts` using a window `error`
  listener; added a date+hour tail exemption for `Tết2026 20/12/2026 18h30`
  in `canvas-glued-pii.ts`; synced Give v128 LIVE details including
  `v128A`–`v128E` in `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1698` /
  `#1717`, `5ed182ca`).
- Give v129B: Added A4 `'In / Lưu PDF'` print button on `/huong-dan/[slug]`
  (`PrintGuideButton.tsx`) (`#1699` / `#1707`, `70345f0c`).
- Give v129C: Added A4 `'In / Lưu PDF'` portfolio print button on
  `/quan-ly/chien-dich` (`PrintMyCampaignsButton.tsx`) (`#1700` / `#1708`,
  `366da955`).
- Give v129D: Added A4 `'In / Lưu PDF'` print button on `/quan-ly/ung-ho`
  (`PrintBackerPledgesButton.tsx`) (`#1701` / `#1715`, `f285dbc1`).
- Give v129E: Added A4 `'In / Lưu PDF'` print button on
  `/quan-ly/chien-dich/[id]/chua-khop` (`PrintUnmatchedButton.tsx`) (`#1702` /
  `#1709`, `8ca71362`).
- Perf: Lazy-loaded PNG card renderers on preload/click across 4 public export
  buttons (`GuideChecklistCardExportButton.tsx`, `CsrCardExportButton.tsx`,
  `BudgetCardExportButton.tsx`, `OrganizerPitchCardExportButton.tsx`) (`#1706` /
  `#1716`, `b22149da`).

### Give v128 (2027-01-01)

Promoted to Production via `PR #1705` (`main`
`9d40be8598a1a47fc3d01a3939ec11ab331e9970`, `dev`
`8baf561635c92c2fe824cccd8276e3db4c600dbd`, merged `2027-01-01T05:24:17Z`,
Vercel `dpl_5KkE3Hiyoe3AktabM866Y6GtquHZ` /
`https://give-lx7fs6xlv-metados.vercel.app`, `● Ready`, build `1m34s`, aliased
to `https://give.vn`). Verified `12/12` live checks PASS on `https://give.vn`
(`0 Set-Cookie`, `404 cache-control: no-store` on missing `feed.xml`/`feed.json`,
true `404` on invalid campaign slugs). Closed `#1688` (`PR #1704`), `#1689`
(`PR #1696`), `#1690` (`PR #1703`, Claude SWAT), `#1691` (`PR #1697`), `#1692`
(`PR #1695`) `Done` (`0` DB migrations, `0 đồng` AI Gateway spend). Rollback
baseline: Give v127 (`PR #1694`, `63937563ff53f16efb951a38fa4e3b296605df9a`,
Vercel `dpl_7iwiwJwosW84CU3vEYpKtY6ak9PV`).

- Give v128A: Post-v127 hardening, guard registrations & Give v127 LIVE docs
  sync (registered `lib/campaign-calendar-ics.ts` in `client-boundary.test.ts`
  and `plain-language-guard.test.ts` plus
  `CampaignCalendarReminderButton.tsx`, `PrintUpdatesButton.tsx`,
  `PrintStatementsButton.tsx`, and `FollowingSearchEnhancer.tsx` in
  `plain-language-guard.test.ts`; hardened `canvas-glued-pii.ts` so the 3+
  group allowlist preserves legitimate dotted/space-grouped VND amounts, dotted
  VND ranges, 1-2 digit label unsuffixed dotted amounts, VND-prefixed dotted
  amounts/ranges, and date/range clusters (such as `Tết2026 - 50.000.000đ`,
  `Covid19 50.000.000 - 100.000.000đ`, `Covid19 50 000 000 đ`,
  `Tết2026 20/12/2026`, `K65 50.000.000`, and `VND500.000.000 - 900.000.000đ`),
  allowed 6-digit counts after glued years only when followed by a count noun
  such as `suất`/`phần`/`cây`, accepted standalone `20XX ` without dash before
  currency-suffixed ranges, and switched `containsGluedTwoGroupAccount` to
  `GLUED_MULTI_GROUP_STRIP_RE` (up to 16 digits per group) so 7-digit+ tails
  such as `VCB190 3456 7890123` and `VCB1903 45678 901234567` are caught;
  matched `PrintStatementsButton.tsx` to `PrintUpdatesButton.tsx` with
  `[&_svg]:shrink-0`, explicit icon dimensions, and descriptive `aria-label`;
  tightened `monthly-plan-ics.ts` scrubbing with linear-time
  `GV_GLUED_CANDIDATE_RE` and `GV_GLUED_SPACED_CANDIDATE_RE` for letter-glued
  `GV` codes such as `abcGV123456` and `donorGV 7K2M9Q5`; synced Give v127 LIVE
  details in `CHANGELOG.md` and `docs/Platform-Roadmap.md`; pre-existing 79
  Safari `< 16.4` lookbehinds in legacy files and `pii-guard` import split
  remain out of scope) (`#1688` / `#1704`, `8baf5616`).
- Give v128B: Added `/` shortcut, IME-safe `Escape` and hydration-safe clear
  control to `/quan-ly/thong-bao` search (`NoticeSearchInput.tsx`,
  `NoticeFilterBar.tsx`) (`#1689` / `#1696`, `9d1651f2`).
- Give v128C: Added A4 `'In / Lưu PDF'` print button on `/quan-ly/tai-khoan`
  (`PrintAccountsButton.tsx`, Claude SWAT) (`#1690` / `#1703`, `0daeb705`).
- Give v128D: Added A4 `'In / Lưu PDF'` print button on
  `/quan-ly/chien-dich/[id]/giai-ngan` (`PrintDisbursementsButton.tsx`)
  (`#1691` / `#1697`, `4a9a3b80`).
- Give v128E: Extracted shared client-safe `lib/keyboard-shortcuts.ts` helper
  and fixed `/to-chuc` dropdown guard (`#1692` / `#1695`, `2b316580`).

### Give v127 (2027-01-01)

Promoted to Production via `PR #1694` (`main`
`63937563ff53f16efb951a38fa4e3b296605df9a`, `dev`
`6bf6fc9e527633e8e44d09a701bb83324d6c659e`, merged `2027-01-01T03:11:03Z`,
Vercel `dpl_7iwiwJwosW84CU3vEYpKtY6ak9PV` /
`https://give-89lrm74l8-metados.vercel.app`, `● Ready`, build `1m30s`, aliased
to `https://give.vn`). Verified `12/12` live checks PASS on `https://give.vn`
(`0 Set-Cookie`, `cache-control: no-store` on missing `feed.xml`/`feed.json`,
true `404` on invalid campaign slugs). Closed `#1676` (`PR #1693`), `#1677`
(`PR #1685`), `#1678` (`PR #1684`), `#1679` (`PR #1687`, Claude SWAT), `#1680`
(`PR #1686`) `Done` (`0` DB migrations, `0 đồng` AI Gateway spend). Rollback
baseline: Give v126 (`PR #1683`, `3714bcc27f8529fb683f5fe3d865ad25971e98f4`,
Vercel `dpl_CdfvH5dw8SMnwAFoS5vp8zDuoGPD`).

- Give v127A: Post-v126 hardening, shared glued-PII scanner extraction, guard
  registrations & Give v126 LIVE docs sync (extracted client-safe
  `apps/web/src/lib/canvas-glued-pii.ts` shared by
  `ambassador-certificate-card-canvas.ts` and `pledge-receipt-card-canvas.ts`;
  skipped mid-amount phone matches in dotted VND ranges such as
  `Gói 1.050.000 - 2.000.000đ`; allowed suffix-less dotted VND after a
  complete safe dotted amount or standalone `20XX - `; added two-group
  letter-glued bank account matcher `containsGluedTwoGroupAccount` across
  canvas cards (`VCB19034567 890123`, `VCB190345 678901`); registered
  `lib/canvas-glued-pii.ts` and `lib/monthly-plan-ics.ts` in
  `client-boundary.test.ts` and added `lib/monthly-plan-ics.ts`,
  `MonthlyPlanIcsButton.tsx`, `OrganizerPortfolioSearchInput.tsx`,
  `CampaignFilterBar.tsx`, and `StartCampaignForm.tsx` to
  `plain-language-guard.test.ts`; synced Give v126 LIVE details in
  `CHANGELOG.md` and `docs/Platform-Roadmap.md`; pre-existing 79 Safari
  `< 16.4` lookbehinds in legacy files and non-`K`/`T` glued class prefixes
  remain documented as separate follow-ups) (`#1676` / `#1693`, `6bf6fc9e`).
- Give v127B: Single-event launch & deadline `.ics` calendar reminder on
  `/chien-dich/[slug]` (`campaign-calendar-ics.ts`,
  `CampaignCalendarReminderButton.tsx`) (`#1677` / `#1685`, `91047449`).
- Give v127C: 1-tap A4 `'In / Lưu PDF'` print button on
  `/chien-dich/[slug]/cap-nhat` (`PrintUpdatesButton.tsx`) (`#1678` / `#1684`,
  `01002411`).
- Give v127D: `/` shortcut and IME-safe `Escape` clear on `/quan-ly/theo-doi`
  search (`FollowingSearchEnhancer.tsx`, `FollowingFilterBar.tsx`, Claude SWAT)
  (`#1679` / `#1687`, `9a8398d2`).
- Give v127E: A4 `'In / Lưu PDF'` reconciliation buttons on `/quan-ly/sao-ke`
  and `/quan-ly/sao-ke/[batchId]` (`PrintStatementsButton.tsx`) (`#1680` /
  `#1686`, `7fb80ca6`).

### Give v126 (2027-01-01)

Promoted to Production via `PR #1683` (`main`
`3714bcc27f8529fb683f5fe3d865ad25971e98f4`, `dev`
`5172d80ba3dd53eb06a75563937cc4583c09463c`, merged `2027-01-01T01:13:08Z`,
Vercel `dpl_CdfvH5dw8SMnwAFoS5vp8zDuoGPD` /
`https://give-2ic89boc6-metados.vercel.app`, `● Ready`, build `1m27s`, aliased
to `https://give.vn`). Verified `12/12` live checks PASS on `https://give.vn`
(`0 Set-Cookie`, `cache-control: no-store` on missing `feed.xml`/`feed.json`,
true `404` on invalid campaign slugs). Closed `#1666` (`PR #1682`), `#1667`
(`PR #1675`), `#1668` (`PR #1673`), `#1669` (`PR #1674`), `#1670` (`PR #1681`)
`Done` (`0` DB migrations, `0 đồng` AI Gateway spend). Rollback baseline: Give
v125 (`PR #1672`, `232202644403902a90d77e2dcca58b65ca0916bb`, Vercel
`dpl_DXTDAweyqvXpdV5zrYXpK6rXGxDZ`).

- Give v126A: Post-v125 hardening, guard registrations & Give v125 LIVE docs
  sync (`pledge-receipt-card-canvas.ts`: allow optional trailing digits `\d*`
  after compact Vietnamese money units such as `2tr5`, `1tr2`, `1triệu5`, `1k5`
  in `REWARD_TIER_MONEY_RE`, and port glued letter-adjacent phone/account PII
  regexes with cohort-safe guards; `ambassador-certificate-card-canvas.ts`:
  port glued letter-adjacent phone/account PII regexes with cohort-safe guards;
  `StatementSearchBar.tsx`: deduplicate active chip highlighting on Jan 7 /
  Jan 30 GMT+7 when `ytd` equals `7d`/`30d`;
  `AmbassadorCertificateCardExportButton.tsx` &
  `PledgeReceiptCardExportButton.tsx`: bump secondary modal copy from `text-xs`
  to `text-sm` for `data-ambassador-cert-card-disclaimer` and
  `data-pledge-receipt-hide-amount-note`; register
  `ambassador-certificate-card-canvas.ts`,
  `AmbassadorCertificateCardExportButton.tsx`, `pledge-receipt-card-canvas.ts`,
  `PledgeReceiptCardExportButton.tsx`, and `StatementSearchBar.tsx` in
  `client-boundary.test.ts` / `plain-language-guard.test.ts`; sync Give v125
  LIVE details in `CHANGELOG.md` and `docs/Platform-Roadmap.md`; pre-existing
  79 Safari `< 16.4` lookbehinds across legacy modules and non-`K`/`T` class
  prefixes remain documented as separate follow-ups) (`#1666` / `#1682`,
  `5172d80b`).
- Give v126B: Monthly `.ics` calendar reminder and PDF print button on
  `/quan-ly/dinh-ky` (`monthly-plan-ics.ts`, `MonthlyPlanIcsButton.tsx`)
  (`#1667` / `#1675`, `21cb9860`).
- Give v126C: Decluttered `/quan-ly/chien-dich` filters with `/` shortcut and
  IME-safe `Escape` (`CampaignFilterBar.tsx`,
  `OrganizerPortfolioSearchInput.tsx`) (`#1668` / `#1673`, `2129c5ca`).
- Give v126D: `/` shortcut, IME-safe `Escape`, and topic chips on `/huong-dan`
  (`GuidesDirectoryFilter.tsx`) (`#1669` / `#1674`, `31e3695d`).
- Give v126E: `/tao-chien-dich` `beforeunload` draft guard and live title
  counter (`StartCampaignForm.tsx`) (`#1670` / `#1681`, `f85f889e`).

### Give v125 (2026-12-31)

Promoted to Production via `PR #1672` (`main`
`232202644403902a90d77e2dcca58b65ca0916bb`, `dev`
`6f73336aceb09ab78638a474bc35ffee2407da9b`, merged `2026-12-31T23:54:57Z`,
Vercel `dpl_DXTDAweyqvXpdV5zrYXpK6rXGxDZ` /
`https://give-95lwu96iu-metados.vercel.app`, `● Ready`, build `1m35s`, aliased
to `https://give.vn`). Verified `12/12` live checks PASS on `https://give.vn`
(`0 Set-Cookie`, `cache-control: no-store` on missing `feed.xml`/`feed.json`,
true `404` on invalid campaign slugs). Closed `#1657` (`PR #1671`), `#1658`
(`PR #1665`), `#1659` (`PR #1664`), `#1660` (`PR #1663`) `Done` (`0` DB
migrations, `0 đồng` AI Gateway spend). Rollback baseline: Give v124
(`PR #1662`, `7f137b889cb0b9c9194060cffb59d9fe24ae4c07`, Vercel
`dpl_3au1i1atbdYngMsrGPLnwmmnwN19`).

- Give v125A: Post-v124 hardening, guard registrations & Give v124 LIVE docs
  sync (`annual-giving-card-canvas.ts`: port glued phone/account PII regexes
  into `containsAnnualCardPii`; `ambassador-share-card.ts`: add calendar date
  range validation in `isSafeDateOrRangeCluster` and reject `đồng hành` in
  `isExemptCurrencySuffix` / `UNFORMATTED_VND_SUFFIX_RE`;
  `ReceiptCardExportButton.tsx`: bump opt-in reference-code warning from
  `text-xs` to `text-sm`; register `annual-giving-card-canvas.ts`,
  `AnnualGivingCardExportButton.tsx`, `receipt-card-canvas.ts`, and
  `ReceiptCardExportButton.tsx` in `client-boundary.test.ts` /
  `plain-language-guard.test.ts`; sync Give v124 LIVE details in
  `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1657` / `#1671`,
  `6f73336a`).
- Give v125B: 1-tap `1080x1080` PNG verified pledge receipt export card on
  `/quan-ly/ung-ho/[code]` (`pledge-receipt-card-canvas.ts`,
  `PledgeReceiptCardExportButton.tsx`) (`#1658` / `#1665`, `9d0035ed`).
- Give v125C: `/` keyboard shortcut, IME-safe `Escape` clear, and deterministic
  GMT+7 time-range chips (`7 ngày`, `30 ngày`, `Năm nay`) on
  `/chien-dich/[slug]/sao-ke` (`StatementSearchBar.tsx`) (`#1659` / `#1664`,
  `cdaa05f9`).
- Give v125D: 1-tap `1080x1080` PNG ambassador certificate card on
  `/quan-ly/dai-su/chung-nhan` (`ambassador-certificate-card-canvas.ts`,
  `AmbassadorCertificateCardExportButton.tsx`) (`#1660` / `#1663`,
  `54899a1e`).

### Give v124 (2026-12-31)

Promoted to Production via `PR #1662` (`main`
`7f137b889cb0b9c9194060cffb59d9fe24ae4c07`, `dev`
`6aa72f658aa5937e1b348ec1173ed8112e930d4e`, merged `2026-12-31T19:07:42Z`,
Vercel `dpl_3au1i1atbdYngMsrGPLnwmmnwN19` /
`https://give-7ctur8myc-metados.vercel.app`, `● Ready`, build `1m32s`, aliased
to `https://give.vn`). Verified `12/12` live checks PASS on `https://give.vn`
(`0 Set-Cookie`, `cache-control: no-store` on missing `feed.xml`/`feed.json`,
true `404` on invalid campaign slugs). Closed `#1647` (`PR #1661`), `#1648`
(`PR #1653`), `#1649` (`PR #1652`), `#1650` (`PR #1654`), `#1651` (`PR #1656`)
`Done`, plus test-hygiene hotfix `PR #1655` (`0` DB migrations, `0 đồng` AI
Gateway spend). Rollback baseline: Give v123 (`PR #1646`,
`6df3e51bea74e09b8176192b119b35003acd57a9`, Vercel
`dpl_Ags58PUXZJhu1sfo8vCoCNWg3aTU`).

- Give v124A: Post-v123 hardening, sticky `CURRENCY_SUFFIX_RE`, `redactEmails`
  bound, `give-share-origin.ts` lookbehind removal, ambassador modal error
  boundary, P3 notes, guard registrations & Give v123 LIVE docs sync
  (`pii-guard.ts`: sticky `/iuy` `CURRENCY_SUFFIX_RE` with `lastIndex = end` and
  `INVISIBLE_CHARS_RE.exec` override; `category-embed.ts`: `lastEnd` guard and
  `260`-char slice bound in `redactEmails`; `give-share-origin.ts`: rewrite
  `GV_DEMO_CODE_RE` and `GV_RECEIPT_CODE_RE` without lookbehinds and export
  `replaceGvCodes` across all 7 callers; `CampaignMomentumStrip.tsx`: suppress
  warning tone/urgency when `isAccepting` is `false` below goal;
  `ambassador-share-card.ts`: tighten letter-adjacent glued digits like
  `Lan0912345678` and widen `đồng` lookahead slice to 24 chars;
  `organizer-thank-donor.ts`: align `BRACKETED_PHONE_RE` `\d{0,2}`;
  `MyAmbassadorLinksSection.tsx` & `AmbassadorKitCard.tsx`: wrap
  `LazyAmbassadorShareCardModal` in `AmbassadorShareCardErrorBoundary`, add
  `.catch(() => {})` on preloads, and guard `AmbassadorKitCard` trigger with
  `isPublicStatus`; register `CampaignMomentumStrip.tsx`,
  `ambassador-share-card.ts`, `organizer-thank-donor.ts`, and
  `ExploreSearchBar.tsx` in `client-boundary.test.ts` /
  `plain-language-guard.test.ts`; sync Give v123 LIVE details in
  `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1647` / `#1661`,
  `6aa72f65`).
- Give v124B: Add `/` keyboard shortcut, IME-safe `Escape` clear, and topic
  chips on `/chien-dich` (`ExploreSearchBar.tsx`) (`#1648` / `#1653`,
  `6a4b72a4`).
- Give v124C: `/quan-ly/dong-gop/bao-cao` 1-tap "Thẻ hành trình sẻ chia năm
  YYYY" `1080x1080` PNG card (`annual-giving-card-canvas.ts`,
  `AnnualGivingCardExportButton.tsx`) (`#1649` / `#1652`, `965e630d`).
- Give v124D: 1-tap "Tải ảnh biên nhận đối soát" `1080x1080` PNG card on
  `/(public)/donations/[code]` (`receipt-card-canvas.ts`,
  `ReceiptCardExportButton.tsx`) (`#1650` / `#1654`, `d21a4521`).
- Give v124E: Search and status filters on organizer profiles `/u/[handle]`
  (`OrganizerCampaignsFilter.tsx`) (`#1651` / `#1656`, `96638f8a`).
- Test hygiene: pin deterministic `now` in `admin-matches-workbench.test.ts`
  (`#1655`, `fb07e6c6`).

### Give v123 (2026-12-31)

Promoted to Production via `PR #1646` (`main`
`6df3e51bea74e09b8176192b119b35003acd57a9`, `dev`
`5d031453642e2a86e6beed01daabd41e41a106fb`, merged `2026-12-31T17:31:51Z`,
Vercel `dpl_Ags58PUXZJhu1sfo8vCoCNWg3aTU` /
`https://give-dmkzyi6ro-metados.vercel.app`, `● Ready`, build `1m32s`, aliased
to `https://give.vn`). Verified `12/12` live checks PASS on `https://give.vn`
(`0 Set-Cookie`). Closed `#1635` (`PR #1645`), `#1636` (`PR #1642`), `#1637`
(`PR #1643`), `#1638` (`PR #1644`) `Done` (`0` DB migrations, `0 đồng` AI
Gateway spend). Rollback baseline: Give v122 (`PR #1641`,
`ece8d27184ee2555f43dd458cf72548e43efc97f`, Vercel
`dpl_3zQfqNuEfByUq91N9Hk3RgqrRrvw`).

- Give v123A: Post-v122 hardening, transitive Safari < 16.4 lookbehind cleanup,
  `dossier.json` unsafe-JS-number fail-closed parity, guard registrations & Give
  v122 LIVE docs sync (removes remaining lookbehind assertions in
  `category-embed.ts`, `pii-guard.ts`, and
  `statement-checker/privacy-masker.ts`, switching `replaceBracketedVnMobiles`
  callers and `STANDALONE_SAFE_GV_DEMO_REGEX` capture group 1 in
  `reconciliation-matcher.ts` with exact matching parity; adds fail-closed
  `null` parity in `buildOrganizerDossierJson` for unsafe JS numbers
  `> Number.MAX_SAFE_INTEGER` matching `ledger.json` and simplifies
  `pair != null` check in `public-json-exports.ts`; registers
  `lib/category-feeds.ts`, `lib/organizer-directory-card-canvas.ts`, and
  `app/to-chuc/OrganizerDirectoryCardExportButton.tsx` in
  `client-boundary.test.ts` and `plain-language-guard.test.ts`; syncs Give v122
  LIVE details in `CHANGELOG.md` and `docs/Platform-Roadmap.md`) (`#1635` /
  `#1645`, `5d031453`).
- Give v123B: Deadline countdown & live goal-gap momentum strip on
  `/chien-dich/[slug]` (`CampaignMomentumStrip.tsx`) (`#1636` / `#1642`,
  `543df7a5`).
- Give v123C: Ambassador 1-click personal QR & `1080x1080` PNG story card
  (`ambassador-share-card.ts`, `AmbassadorShareCardModal.tsx`) (`#1637` /
  `#1643`, `7ba65401`).
- Give v123D: 1-tap organizer "Cảm ơn người ủng hộ" `1080x1080` PNG card &
  Zalo/Facebook caption (`organizer-thank-donor.ts`, `ThankDonorButton.tsx`,
  `ThankDonorModal.tsx`) (`#1638` / `#1644`, `a29e49c9`).

### Give v122 (2026-12-31)

Promoted to Production via `PR #1641` (`main`
`ece8d27184ee2555f43dd458cf72548e43efc97f`, `dev`
`9d62b48d01d60609084e05abfb8cc0ab949794c7`, merged `2026-12-31T15:22:18Z`,
Vercel `dpl_3zQfqNuEfByUq91N9Hk3RgqrRrvw` /
`https://give-jtv9x2cj4-metados.vercel.app`, `● Ready`, build `1m33s`, aliased
to `https://give.vn`). Verified `12/12` live checks PASS on `https://give.vn`
(`0 Set-Cookie`). Closed `#1619` (`PR #1630`), `#1620` (`PR #1631`), `#1625`
(`PR #1632`), `#1626` (`PR #1633`), `#1627` (`PR #1634`) `Done` (`0` DB
migrations, `0 đồng` AI Gateway spend). Rollback baseline: Give v121 (`PR #1628`,
`bc1e4b443908bf659b80ed05c8d5668dd49f6858`, Vercel
`dpl_3XcvqL9NMtpriS5cSkqdySBq7rZb`).

- Give v122A: Post-v121 hardening, Safari < 16.4 lookbehind cleanup, guard
  registration, CodeRabbit Minor follow-ups & Give v121 LIVE docs sync
  (`cap-nhat/page.tsx` threads `showProgressBar` into
  `MilestoneExecutionTracker` and `MobileMilestoneRow` to gate per-milestone
  `<ProgressBar />` and `{fundingPercent}% mục tiêu mốc`;
  `organizer-directory-export.ts` updates stale JSDoc to cite
  `sanitizeOrganizerEmbedHandle()` / `sanitizeOrganizerEmbedDisplayName()`;
  `category-cause-card.ts` and `CategoryShareKit.tsx` remove their direct
  Safari < 16.4 lookbehind regexes (transitive `category-embed.ts`,
  `pii-guard.ts`, and `statement-checker/privacy-masker.ts` still retain
  pre-existing lookbehinds outside `#1625` scope); `public-json-exports.ts`
  fails closed to `null` instead of silent `"0"` in `ledger.json` on unsafe JS
  numbers `> Number.MAX_SAFE_INTEGER` (non-VND `disbursements_explained_percent`
  in `dossier.json` adds defense-in-depth clamping; schema 1.0 `dossier.json`
  `summary.total_*_vnd` fields remain unchanged pending a follow-up); removes
  `loading.tsx` from `/email/unsubscribe` and `/plans/stop` (keeping
  `error.tsx`) so native no-JS POST forms deliver immediately without Suspense
  streaming; `sao-ke/page.tsx` discloses when active `?q=` search is ignored on
  the JSON export link; `OrganizerLiveSearch.tsx` preserves native search clear
  button before hydration / without JS; `global-error.tsx` applies
  `THEME_INIT_SCRIPT` pre-paint; registers post-v121C/D/E modules in
  `client-boundary.test.ts` and `plain-language-guard.test.ts`) (`#1625` /
  `#1632`, `f5dfe4f1`).
- Give v122B: Per-cause RSS 2.0 & JSON Feed 1.1 at
  `/danh-muc/[slug]/feed.{xml,json}` (`category-feeds.ts`) (`#1626` / `#1633`,
  `6a77a1cc`).
- Give v122C: Remove blank gap above sample campaign cover on desktop
  (`/trai-nghiem/[slug]`) (`#1619` / `#1630`, `408314e4`).
- Give v122D: Keep `/minh-bach` suspicious-transaction note stacked on desktop
  (`#1620` / `#1631`, `6486b09e`).
- Give v122E: `/to-chuc` 1-click `1080x1080` PNG Organizer Directory Benchmark
  Card (`organizer-directory-card-canvas.ts`,
  `OrganizerDirectoryCardExportButton.tsx`) (`#1627` / `#1634`, `9d62b48d`).

### Give v121 (2026-12-31)

Promoted to Production via `PR #1628` (`main`
`bc1e4b443908bf659b80ed05c8d5668dd49f6858`, `dev`
`36a6ccfa5b8c33d2ea27a8ebaae3169cbf449b4a` including surgical fix `PR #1629`,
merged `2026-12-31T14:14:23Z`, Vercel `dpl_3XcvqL9NMtpriS5cSkqdySBq7rZb` /
`https://give-f80emlrd9-metados.vercel.app`, `● Ready`, build `1m32s`, aliased
to `https://give.vn`). Verified `11/11` live checks PASS on `https://give.vn`
(`0 Set-Cookie`; note `/u/joy-foundation` is `404` on Production with `0`
public organizers so `dossier.json` returns `404 no-store`, while Beta
`dpl_9zXYYRqUv7hTGP5nKpZGP8BeQ3JP` passed `200`). Closed `#1612`, `#1614`,
`#1615`, `#1616` `Done`; `#1613` cancelled (`not planned`) per `#1547` true
HTTP/2 `404` invariant (`0` DB migrations, `0 đồng` AI Gateway spend).
Rollback baseline: Give v120 (`PR #1618`,
`ea17d21fd6d7f1455065ed7dfb601567c1370e29`, Vercel
`dpl_GekCWLb4t2VDUKYvqCFDwyx72vrJ`).

- Give v121A: Post-v120 hardening, guard registration & Give v120 LIVE docs
  sync (`campaign-updates-card-canvas.ts` gates `nextMilestonePercentText` on
  `showProgressBar`; `chien-dich/[slug]/cap-nhat/page.tsx` gates summary strip
  goal percent badge, `<ProgressBar />`, and supporter count cell on
  `campaign.display_options`; `global-error.tsx` switches `useLayoutEffect` to
  `useEffect` for warning-free SSR; `organizer-directory.ts` stores
  `generatedAt` inside the `unstable_cache` snapshot with cache key bumped to
  `give-organizer-directory-v2`; `organizer-directory-export.ts` reuses
  `sanitizeOrganizerEmbedHandle()` / `sanitizeOrganizerEmbedDisplayName()`
  and snapshot `generatedAt`; `categories-index-share.ts` adds `(?!\s*TNDN)`
  lookahead to `ACCENTED_RENT_TERM_RE`, separates tax/jargon folding with
  `ACCENTED_FACE_TERM_RE`, and simplifies `foldAsciiForGuard` to `NFKD`;
  registers 9 v120B–E surfaces in `plain-language-guard.test.ts` and 2 pure
  client-safe modules in `client-boundary.test.ts`) (`#1612` / `#1622`,
  `763dba22`).
- Give v121C: Open machine-readable JSON ledger & organizer dossier endpoints
  (`public-json-exports.ts`, `/chien-dich/[slug]/sao-ke/ledger.json`,
  `/u/[handle]/dossier.json`) (`#1614` / `#1621`, `f55b589e`).
- Give v121D: `/to-chuc` live Vietnamese search & keyboard `/` shortcut
  (`organizer-search.ts`, `OrganizerLiveSearch.tsx`) (`#1615` / `#1623`,
  `8b188049`).
- Give v121E: Error and loading boundaries for `/email/unsubscribe` and
  `/plans/stop` (`#1616` / `#1624`, `c612d1e7`).
- Surgical release fix: `HEAD` parity, outgoing PII masking &
  `PUBLIC_DISPLAY_NOTE`, `resolveOrganizerDirectoryGeneratedAt()` CSV filename
  parity, and `categories-index-share.ts` Safari < 16.4 regex cleanup
  (`#1629`, `36a6ccfa`).

### Give v120 (2026-12-31)

Promoted to Production via `PR #1618` (`main`
`ea17d21fd6d7f1455065ed7dfb601567c1370e29`, `dev`
`01cb78ea3ff69daed6a8964ab3038ae7155bbc6d`, merged `2026-12-31T13:15:50Z`,
Vercel `dpl_GekCWLb4t2VDUKYvqCFDwyx72vrJ` /
`https://give-ous1ivk8v-metados.vercel.app`, `● Ready`, build `1m36s`, aliased
to `https://give.vn`). Verified `13/13` endpoints on `https://give.vn`
(`0 Set-Cookie`): `/to-chuc/organizers.json`, `/to-chuc/export`, `/to-chuc`,
`/huong-dan`, `/danh-muc`, `/llms.txt`, `/llms-full.txt`, `/`,
`/.well-known/security.txt`, `/opensearch.xml`, `/embed/to-chuc?theme=dark`,
`/chien-dich/chien-dich-1` `404`, and `/chien-dich/*` `404`. Closed `#1601`,
`#1602`, `#1600`, `#1604`, `#1603` `Done` (`0` DB migrations, `0 đồng` AI
Gateway spend). Rollback baseline: Give v119 (`PR #1607`,
`4f762c36ba9f34a895ec4ae6b77ec4b43453df57`, Vercel
`dpl_EV8wa9f5rpxLU8yRBj2rykqJeUjG`).

- Give v120A: Post-v119 hardening, guard registration & Give v119 LIVE docs
  sync (`global-error.tsx` Light-default fallback CSS matching `globals.css`
  and re-applying stored `dark`/`system` theme on mount via `useLayoutEffect`;
  `(?!\s*TNDN)` negative lookahead on `ACCENTED_RENT_TERM_RE` across
  `category-cause-card.ts`, `csr-certificate-card-canvas.ts`,
  `CategoryShareKit.tsx`, `campaign-dossier-card-canvas.ts`, and
  `campaign-updates-card-canvas.ts`; multi-space collapse in
  `csr-certificate-card-canvas.ts` and `category-cause-card.ts`;
  `ACCENTED_FACE_TERM_RE` neutralization in `CategoryShareKit.tsx` and
  `category-cause-card.ts`; export `cleanDanglingPunctuation` from
  `organizer-share-caption.ts` and reuse it in both
  `campaign-dossier-card-canvas.ts` and `campaign-updates-card-canvas.ts`
  plus simplify `foldAsciiForGuard` to `NFKD`; full `#1208`/jargon guard parity,
  ambiguous `mien-thue`/`hoan-thue` slug disambiguation via accented title,
  `displayOptions` support (`progress_bar`/`backers_count`) wired from
  `cap-nhat/page.tsx`, `back` headline pledge wording, and 2-line caveat
  spacing polish in `campaign-updates-card-canvas.ts`; add
  `"src/app/.well-known/**/*.ts"` to `apps/web/tsconfig.json`; register
  v119/v119C/v119D/v119E modules in `client-boundary.test.ts` and
  `plain-language-guard.test.ts`) (`#1600` / `#1610`, `5069ffb6`).
- Give v120B: Shared `EmbedErrorCard` and 100% `/embed/*` error boundaries
  (`#1601` / `#1608`, `9f332e2d`).
- Give v120C: Open `/to-chuc/organizers.json` & `/to-chuc/export` CSV
  directory (`organizer-directory-export.ts`) (`#1602` / `#1609`, `d97a14b3`).
- Give v120D: `/huong-dan` instant Vietnamese search & audience filter
  (`guides-search.ts`, `GuidesDirectoryFilter.tsx`) (`#1603` / `#1611`,
  `01cb78ea`).
- Give v120E: `/danh-muc` cross-cause benchmark PNG share kit & `llms.txt`
  parity (`categories-index-share.ts`, `CategoriesBenchmarkShareKit.tsx`)
  (`#1604` / `#1617`, `f537761d`).

### Give v119 (2026-12-31)

Promoted to Production via `PR #1607` (`main`
`4f762c36ba9f34a895ec4ae6b77ec4b43453df57`, `dev`
`f7e1746512551cbdeaed6846ba0f1e2bc1598936`, merged `2026-12-31T11:29:08Z`,
Vercel `dpl_EV8wa9f5rpxLU8yRBj2rykqJeUjG` /
`https://give-r0d1bswhy-metados.vercel.app`, `● Ready`, build `1m31s`, aliased
to `https://give.vn`). Verified `11/11` endpoints on `https://give.vn`
(`0 Set-Cookie`): `/`, `/.well-known/security.txt`, `/opensearch.xml`,
`/chien-dich`, `/embed/to-chuc?theme=light|dark|auto`, `/manifest.webmanifest`,
`/icon-512`, `/chien-dich/chien-dich-1` `404`, and `/chien-dich/*` `404`. Closed
`#1595`, `#1589`, `#1588`, `#1591`, `#1590`, `#1592` `Done` (`0` DB migrations,
`0 đồng` AI Gateway spend). Rollback baseline: Give v118 (`PR #1594`,
`2cc35bbc57cbc29165ce2dff5d1a564f2fae7e8b`, Vercel
`dpl_81bf6tLib4sz5voNHYPrcF55UMAs`).

- Give v119: Default Light theme (`color-scheme: light`) + header
  `Sáng / Tối / Theo máy` switcher (`theme.ts`, `ThemeSwitcher.tsx`) (`#1595` /
  `#1596`, `41711bc4`).
- Give v119A: Post-v118 hardening & docs sync (register `lib/rpc-retry.ts` and
  `lib/campaign-dossier-card-canvas.ts` in `client-boundary.test.ts` and
  register those plus `app/chien-dich/[slug]/bao-cao/CampaignDossierCardExportButton.tsx`
  in `plain-language-guard.test.ts`; neutralize accented `thuê` (rent) before
  ASCII-folding `thuế` (tax) in `csr-certificate-card-canvas.ts` and
  `CategoryShareKit.tsx`; align `campaign-dossier-card-canvas.ts` tax/legal
  patterns with `csr-certificate-card-canvas.ts`, run ASCII tax/jargon guards
  on unfolded text regardless of diacritics to block mixed-diacritic evasions,
  and reuse `SPOOFED_VERIFIED_CLAIM_RE` from `organizer-share-caption.ts`) &
  Give v118 LIVE docs sync (`#1588` / `#1599`, `9ee12db2`).
- Give v119B: Migrate remaining 9 STABLE RPC call sites to `callReadonlyRpc`
  & add elapsed-time retry budget (`#1589` / `#1597`, `48b3d176`).
- Give v119C: Add RFC 9116 `/.well-known/security.txt` & OpenSearch 1.1
  `/opensearch.xml` discovery (`well-known.ts`) (`#1590` / `#1605`,
  `6c1d71f7`).
- Give v119D: `/chien-dich/[slug]/sao-ke` 1-click 1080×1080 PNG statement card
  (`statement-card-canvas.ts`, `StatementCardExportButton.tsx`, Claude SWAT)
  (`#1591` / `#1598`, `4da5976f`).
- Give v119E: `/chien-dich/[slug]/cap-nhat` 1-click 1080×1080 PNG progress card
  (`campaign-updates-card-canvas.ts`, `CampaignUpdatesCardExportButton.tsx`)
  (`#1592` / `#1606`, `f7e17465`).

### Give v118 (2026-12-31)

Promoted to Production via `PR #1594` (`main`
`2cc35bbc57cbc29165ce2dff5d1a564f2fae7e8b`, `dev`
`3b37f8ee43fb3a729c482b1b0156cdef5b642b78`, merged `2026-12-31T10:16:14Z`,
Vercel `dpl_81bf6tLib4sz5voNHYPrcF55UMAs` /
`https://give-glpq1ny60-metados.vercel.app`, `● Ready`, build `1m29s`, aliased
to `https://give.vn`). Verified `14/14` endpoints on `https://give.vn`
(`0 Set-Cookie`): `/manifest.webmanifest`, `/icon-512`, `/icon-512-maskable`,
`/chien-dich`, `/huong-dan`, `/llms.txt`, `/llms-full.txt`,
`/chien-dich/feed.json`, `/chien-dich/feed.xml`, `/doanh-nghiep`,
`/danh-muc/disaster-relief`, `/embed/to-chuc`, `/chien-dich/chien-dich-1`
`404`, and `/chien-dich/*` `404`. Closed `#1578`, `#1562`, `#1563`, `#1579`,
`#1580` `Done` (`0` DB migrations, `0` `globals.css` edits, `0 VND` AI Gateway
spend). Rollback baseline: Give v117 (`PR #1583`,
`dc1580b6dd70328a3120de6c5c40596e07ba44c6`, Vercel
`dpl_Agj7vuKGTS79Vn4tQQhhUNgtwmZC`).

- Give v118A: Post-v117 hardening & docs sync (register 4 Give v117 client-safe
  libs and 4 UI surfaces in `client-boundary.test.ts` &
  `plain-language-guard.test.ts`; pass `{ matchedCampaignCount: 0, ... }` to
  `CsrExecutiveBriefCard` when `showcase !== null && showcase.campaigns.length === 0`;
  select and filter `.is("payments_stopped_at", null)` + TS guard in
  `/chien-dich/feed.xml` & `/chien-dich/feed.json`; replace 3 literal U+2014
  em-dashes in `budget-planner.ts` export strings; export
  `SPOOFED_VERIFIED_CLAIM_RE` from `organizer-share-caption.ts`; fold in v117
  promo review hardening: `FORBIDDEN_LEGAL_TAX_RE` on `cleanTitle` &
  `candidateEntitiesLine` in `csr-certificate-card-canvas.ts`, post-await
  `typeof document === "undefined"` guard & ASCII-folded
  `CLIENT_FORBIDDEN_TAX_RE` in `CategoryShareKit.tsx`, and explicit overflow
  caveat indicator in `category-cause-card.ts`) & Give v117 LIVE docs sync
  (`#1578` / `#1585`, `e15a0e3b`).
- Give v118B: Retry allowlisted read-only public RPCs on transient socket drops
  (`rpc-retry.ts`, `campaigns.ts`, `organizer-profile.ts`, `transparency.ts`)
  (`#1562` / `#1586`, `3cbb8c56`).
- Give v118C: Add 512×512 `any` and `maskable` PNG app icons (`/icon-512`,
  `/icon-512-maskable`, `web-manifest.ts`, `proxy.ts`, `next.config.ts`,
  `speculation-rules.ts`) (`#1563` / `#1584`, `d73cb2aa`).
- Give v118D: `/chien-dich/[slug]/bao-cao` 1-click 1080×1080 PNG Decree 93
  proof card (`campaign-dossier-card-canvas.ts`,
  `CampaignDossierCardExportButton.tsx`) (`#1579` / `#1593`, `3b37f8ee`).
- Give v118E: JSON Feed autodiscovery, `llms.txt` `/embed/to-chuc` parity &
  `/doi-ung` JSON-LD (`llms-txt.ts`, `/chien-dich`, `/huong-dan`,
  `/chien-dich/[slug]/doi-ung`) (`#1580` / `#1587`, `be3eb440`).

### Give v117 (2026-12-31)

Promoted to Production via `PR #1583` (`main`
`dc1580b6dd70328a3120de6c5c40596e07ba44c6`, `dev`
`a121d00bb87a5cffce74ad4eef19a86a31c61991`, Vercel
`dpl_Agj7vuKGTS79Vn4tQQhhUNgtwmZC` / `https://give-cxmfokz26-metados.vercel.app`,
`● Ready`, build `1m25s`, aliased to `https://give.vn`). Verified `13/13`
endpoints on `https://give.vn` (`0 Set-Cookie`): `/` zero hero em-dash,
`/doanh-nghiep`, `/danh-muc/disaster-relief`, `/chien-dich/feed.json` &
`/huong-dan/feed.json` (`Speculation-Rules` absent),
`/embed/danh-muc/disaster-relief` & `/embed/to-chuc` (`frame-ancestors *`),
`HTTP/2 404` regression checks, and core routes. Closed `#1567`–`#1571`
`Done` (`0` DB migrations, `0 VND` AI Gateway spend). Rollback baseline: Give
v116 (`PR #1574`, `edcb23884a3ae986c0ce03ac40a257ded7d93c14`, Vercel
`dpl_JDAYdumgseeirL5eJ5ksPXmEndv7`).

- Give v117A: Post-v116 P2 hardening (register 4 Give v116 client-safe libs and
  3 UI surfaces in `client-boundary.test.ts` & `plain-language-guard.test.ts`;
  consistent `> 15%` contingency boundary display across item badges, category
  subtotal, PlainText, Markdown, and CSV via shared `formatBudgetItemShare` &
  `formatContingencyShare`; `listIncomplete` state in
  `/embed/danh-muc/[slug]/page.tsx` when top-up succeeds with 0 active rows
  while `rawPage.total > rawPage.campaigns.length`; strip control chars and
  guard blank handle in `buildProfilePageJsonLd`; remove pre-existing U+2014
  em-dash in `HomeContent.tsx` hero subtitle; `typeof document === "undefined"`
  guard in `OrganizerPitchCardExportButton.tsx`; exclude `feed.json` alongside
  `feed.xml` in `next.config.ts` & `speculation-rules.ts`) & Give v116 LIVE
  docs sync (`#1567` / `#1577`, `c253357f`).
- Give v117B: `/doanh-nghiep` 1080×1080 PNG Corporate CSR Executive Pitch Card
  (`csr-executive-card-canvas.ts`, `CsrExecutiveCardExportButton.tsx`) (`#1568`
  / `#1576`, `20aa5af1`).
- Give v117C: `/chien-dich/[slug]/doi-ung` 1080×1080 PNG CSR Impact Certificate
  Proof Card (`csr-certificate-card-canvas.ts`,
  `CsrCertificateCardExportButton.tsx`) (`#1569` / `#1575`, `98b95f18`).
- Give v117D: `/u/[handle]/report` 1-click 1080×1080 PNG Organizer Transparency
  Dossier Card (`organizer-dossier-card-canvas.ts`,
  `OrganizerDossierCardExportButton.tsx`) (`#1570` / `#1581`, `75abeda8`).
- Give v117E: `/danh-muc/[slug]` 1-click Cause Hub Share Kit & 1080×1080 PNG
  Category Benchmark Card (`category-cause-card.ts`, `CategoryShareKit.tsx`)
  (`#1571` / `#1582`, `a121d00b`).

### Give v116 (2026-12-31)

Promoted to Production via `PR #1574` (`main`
`edcb23884a3ae986c0ce03ac40a257ded7d93c14`, `dev`
`9bc2a75c5897aaad7c9a90f5afcc217acf03dbfb`, Vercel
`dpl_JDAYdumgseeirL5eJ5ksPXmEndv7` / `https://give-d0azk5di5-metados.vercel.app`,
`● Ready`, build `1m27s`, aliased to `https://give.vn`). Verified `12/12`
endpoints on `https://give.vn` (`0 Set-Cookie`): `/minh-bach`, `/embed/to-chuc`
& `?compact=1&theme=dark` (`frame-ancestors *`, `noindex`), `/to-chuc`
disclosure, `/chien-dich/feed.json` & `/huong-dan/feed.json`
(`application/feed+json`, `noindex/follow`, `nosniff`, JSON Feed 1.1),
`/llms.txt` + `/llms-full.txt`, `/gioi-thieu`, plus `HTTP/2 404` regression
checks on `/chien-dich/chien-dich-1` & `/chien-dich/*`. Closed `#1555`–`#1559`
`Done` (`0` DB migrations, `0 VND` AI Gateway spend). Rollback baseline: Give
v115 (`PR #1561`, `afc5c9c7f860edbf69bde2d4cb406358ab7b54a6`, Vercel
`dpl_8MsTx3AJHX778RuiSFjBqY4qGYq1`).

- Give v116A: Post-v115 P2 hardening (unified 6th `DECREE_13_MASKED_TAIL_RE`
  separator pattern in `budget-card-canvas.ts`; aligned `contingencyBps`
  `> 15%` display across `budget-planner.ts` & `budget-card-canvas.ts` when
  `isContingencyHigh && contingencyBps <= CONTINGENCY_WARNING_THRESHOLD_BPS`;
  `topUpFailed` degraded notice in `/embed/danh-muc/[slug]/page.tsx` when 0
  first-page rows survive and top-up fails; `sanitizePublicJsonLdText`
  defense-in-depth on `handle` / `alternateName` in `buildProfilePageJsonLd`;
  batch guard registration of the 3 Give v115 client-safe libs and 3 UI
  surfaces in `client-boundary.test.ts` & `plain-language-guard.test.ts`) & Give
  v115 LIVE docs sync (`#1555` / `#1565`, `747db36a`).
- Give v116B: `/minh-bach` 1-click 1080×1080 PNG Platform Transparency Proof
  Card (`platform-card-canvas.ts`, `PlatformCardExportButton.tsx`) (`#1556` /
  `#1564`, `0a20aafc`).
- Give v116C: Live Embeddable Organizers Directory Widget (`/embed/to-chuc`) &
  1-click Embed Kit (`organizer-directory-embed.ts`,
  `OrganizerDirectoryEmbedDisclosure.tsx`) (`#1557` / `#1566`, `4fdf12ff`).
- Give v116D: JSON Feed 1.1 (`/chien-dich/feed.json`, `/huong-dan/feed.json`) &
  `llms.txt` v115 parity (`json-feed.ts`) (`#1558` / `#1572`, `674f2664`).
- Give v116E: `/gioi-thieu` Press Fact Sheet Kit & 1080×1080 PNG Fact Card
  (`about-fact-card.ts`, `AboutPressKitCard.tsx`) (`#1559` / `#1573`,
  `9bc2a75c`).

### Give v115 (2026-12-31)

Promoted to Production via `PR #1561` (`main`
`afc5c9c7f860edbf69bde2d4cb406358ab7b54a6`, `dev`
`fcddb264ad3a8b300416c50b7365f25d3f3653d4`, Vercel
`dpl_8MsTx3AJHX778RuiSFjBqY4qGYq1` / `https://give-m0exwkqfo-metados.vercel.app`,
`● Ready`, build `1m21s`, aliased to `https://give.vn`, merged
`2026-12-31T11:40+07:00`). Verified `26/26` endpoints on `https://give.vn`
(`0 Set-Cookie`): `18/18` missing & wildcard routes return true `HTTP/2 404`
across default UA & `Googlebot/2.1`, and `8/8` live routes return `HTTP/2 200`
(`/`, `/chien-dich`, `/danh-muc`, `/huong-dan`, `/huong-dan/ung-ho-an-toan`,
`/kiem-tra-sao-ke`, `/don-vi-to-chuc`, `/embed/danh-muc/disaster-relief`).
Closed `#1546`–`#1550` `Done` (`0` DB migrations, `0 VND` AI Gateway spend).
Rollback baseline: Give v114 (`PR #1545`,
`98b79d0e7468b81f544c0798a65e21febc3e2ded`, Vercel
`dpl_2rbYoNo2SfczznxHAypiqMHjDKtu`).

- Give v115A: Post-v114 P2 hardening (fail-closed payment-stop filter,
  neutral degraded-state notice `"tạm thời chưa tải được"`, and single top-up
  refetch in `/embed/danh-muc/[slug]/page.tsx`; U+2014 em-dash removal in
  `DECREE_93_PROOF_CARD_DISCLAIMER` in `decree-93-card-canvas.ts`; unified
  `DECREE_13_MASKED_TAIL_RE` separator & 2–6-digit tail parity across
  `decree-93-card-canvas.ts`, `csr-card-canvas.ts`,
  `csr-certificate-caption.ts`, `statement-checker/share-kit.ts`, and
  `decree-93-share-caption.ts`; `> 15%` contingency boundary display in
  `BudgetPlannerClient.tsx`; `canonicalJsonLdOrigin` + Decree 13 masking in
  `buildProfilePageJsonLd` and inline JSON-LD origin alignment on `/bao-mat`,
  `/dieu-khoan`, `/to-chuc`, and `/u/[handle]`; batch guard registration of the
  3 Give v114 shared libs and 7 UI surfaces in `client-boundary.test.ts` &
  `plain-language-guard.test.ts`) & Give v114 LIVE docs sync (`#1546` /
  `#1552`, `3771adc7`).
- Give v115B: True `HTTP 404` for missing dynamic public routes & zero-DB Edge
  wildcard fast-`404` in `proxy.ts`, resolving Google Search Console
  _Excluded by 'noindex' tag_ soft-404 root cause (`#1547` / `#1553`,
  `2146deae`).
- Give v115C: `/kiem-tra-sao-ke` 1-click 1080×1080 PNG Public Statement Audit
  Proof Card (`statement-checker/audit-card-canvas.ts`,
  `StatementAuditCardExportButton.tsx`) (`#1548` / `#1551`, `765c76d1`).
- Give v115D: `/don-vi-to-chuc` 1-click 1080×1080 PNG 0%-Fee Organizer Pitch
  Card (`organizer-pitch-card-canvas.ts`,
  `OrganizerPitchCardExportButton.tsx`) (`#1549` / `#1554`, `0dc2feb7`).
- Give v115E: `/huong-dan/[slug]` 1-click 1080×1080 PNG Guide Visual Checklist
  Card (`guide-card-canvas.ts`, `GuideChecklistCardExportButton.tsx`) (`#1550`
  / `#1560`, `fcddb264`).

### Give v114 (2026-12-31)

Promoted to Production via `PR #1545` (`main`
`98b79d0e7468b81f544c0798a65e21febc3e2ded`, `dev`
`590ee8b60b04358a840529894ddf22eb3f0b56bc`, Vercel
`dpl_2rbYoNo2SfczznxHAypiqMHjDKtu` / `https://give-5c22j97z6-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`, merged `2026-12-31T10:19+07:00`).
Verified `13/13` endpoints on `https://give.vn` (`0 Set-Cookie`):
`/embed/danh-muc/disaster-relief` & `?variant=compact&theme=dark` (`200 noindex frame-ancestors *`),
`/embed/danh-muc/khong-ton-tai` (`noindex not-found`),
`/danh-muc/disaster-relief`, `/nghi-dinh-93`, `/de-xuat-csr`, `/`, and 6
Schema.org pages (`/gioi-thieu` `AboutPage`+`BreadcrumbList`, `/don-vi-to-chuc`
`WebPage`+`BreadcrumbList`, `/to-chuc` `CollectionPage`+`BreadcrumbList`,
`/lien-he` `ContactPage`+`BreadcrumbList`, `/bao-mat`
`WebPage`+`BreadcrumbList`, `/dieu-khoan` `WebPage`+`BreadcrumbList`).
Rollback baseline: Give v113 (`656cc724e2c53ada58264a42074857abea48108b`,
Vercel `dpl_7j1dZRtTMQqQ9vou6BoxE1kyXEPr`).

- Give v114A: Post-v113 P2 hardening (exact `BigInt` `15%` contingency boundary
  `contingencyTotalVnd * 10000n > grandTotalVnd * 1500n` and non-contradictory
  `> 15%` pill/diagnostic wording in `budget-planner.ts` &
  `budget-card-canvas.ts`; spaced pre-masked leading-digit & 2–6-digit tail
  regex parity in `csr-certificate-caption.ts` &
  `statement-checker/share-kit.ts`; uniform finite non-negative clamping for
  `totalVerifiedInflowVnd` & `totalContributorsCount` in
  `/embed/minh-bach/page.tsx`; batch guard registration of the 4 Give v113
  shared libs and 6 public surfaces in `client-boundary.test.ts` &
  `plain-language-guard.test.ts`) & Give v113 LIVE docs sync (`#1535` /
  `#1540`, `d9853e67`)
- Give v114B: `/nghi-dinh-93` 1-click 1080×1080 PNG Decree 93 Readiness Proof
  Card (`decree-93-card-canvas.ts`, `Decree93CardExportButton.tsx`) (`#1536` /
  `#1543`, `c491be8f`)
- Give v114C: `/de-xuat-csr` 1-click 1080×1080 PNG Corporate CSR 1:1 Impact
  Brief Card (`csr-card-canvas.ts`, `CsrCardExportButton.tsx`) (`#1537` /
  `#1541`, `2f74be93`)
- Give v114D: Live Embeddable Category Cause Widget
  (`/embed/danh-muc/[slug]`) & 1-click Embed Kit (`category-embed.ts`,
  `CategoryEmbedDisclosure.tsx`) (`#1538` / `#1544`, `590ee8b6`)
- Give v114E: Schema.org JSON-LD parity on 7 remaining public pages
  (`/gioi-thieu`, `/don-vi-to-chuc`, `/to-chuc`, `/u/[handle]`, `/lien-he`,
  `/bao-mat`, `/dieu-khoan`) (`#1539` / `#1542`, `2f4f2528`)

### Give v113 (2026-12-31)

Promoted to Production via `PR #1534` (`main`
`656cc724e2c53ada58264a42074857abea48108b`, `dev`
`4a56f6b52c4b8e70e34ed86f5a9bdd7e1e0a531b`, Vercel
`dpl_7j1dZRtTMQqQ9vou6BoxE1kyXEPr` / `https://give-eenk1zfx8-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`, merged `2026-12-31T09:11+07:00`).
Verified `/manifest.webmanifest` (`200`, `4` shortcuts, `0 Set-Cookie`),
`/icon` (`2,231B` PNG) & `/apple-icon` (`1,121B` PNG) (`200 nosniff 0
Set-Cookie 0 Speculation-Rules`), `/embed/minh-bach` & `?theme=dark&compact=1`
(`200 noindex frame-ancestors * 0 Set-Cookie`), `/minh-bach`,
`/kiem-tra-sao-ke`, `/du-toan`, `/chien-dich/feed.xml`, `/huong-dan/feed.xml`,
`/llms.txt` (`200 0 Set-Cookie`). Rollback baseline: Give v112
(`7ba2cbf6daf9a10a792d28f2c9ac03c3b51bb3a5`, Vercel
`dpl_4MRreuw5W9SKNaUqko6uMJt9hzdp`).

- Give v113A: Post-v112 P2 hardening (`LABELED_ACCOUNT_RE` 6-digit account mask,
  Pass 2 typographic-dash/bracketed PII scrubbing guarding year ranges, and
  post-Pass-3 fail-closed `""` guard in `rss-feed.ts`; defensive
  `.lte("starts_at", nowIso)` bound on `datedRes` in
  `/chien-dich/feed.xml/route.ts`; GA4 `share_click` telemetry &
  `data-share-action="csr-executive-brief"` parity in
  `CsrExecutiveBriefCard.tsx`; pre-masked leading-digit parity in
  `csr-certificate-caption.ts`; batch guard registration of the 4 Give v112
  libs in `client-boundary.test.ts` & `plain-language-guard.test.ts`) & Give
  v112 LIVE docs sync (`#1524` / `#1530`, `f670102a`)
- Give v113B: Web App Manifest (`/manifest.webmanifest` with 4 mobile
  shortcuts) & PNG App Icons (`/icon`, `/apple-icon`) (`#1525` / `#1529`,
  `04ef4398`)
- Give v113C: 1-click Public Statement Audit Announcement Kit
  (`statement-checker/share-kit.ts`, `StatementAuditShareKit.tsx`) on
  `/kiem-tra-sao-ke` (`#1526` / `#1531`, `24dc6b1e`)
- Give v113D: 1-click 1080×1080 PNG Budget Proof Card
  (`budget-card-canvas.ts`, `BudgetCardExportButton.tsx`) on `/du-toan`
  (`#1527` / `#1532`, `aea619f7`)
- Give v113E: Live `/embed/minh-bach` Platform Transparency Counter Widget &
  `/minh-bach` embed disclosure kit (`platform-embed.ts`,
  `PlatformEmbedDisclosure.tsx`) (`#1528` / `#1533`, `4a56f6b5`)

### Give v112 (2026-12-31)

Promoted to Production via `PR #1523` (`main`
`7ba2cbf6daf9a10a792d28f2c9ac03c3b51bb3a5`, `dev`
`52fd5f35bcaa8df6e79f00464b3f9f13dcf0616c`, Vercel
`dpl_4MRreuw5W9SKNaUqko6uMJt9hzdp` / `https://give-6o1fwa15e-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`, merged `2026-12-31T07:56+07:00`).
Verified `/chien-dich/feed.xml` (`items=0`) & `/huong-dan/feed.xml` (`items=8`)
`HTTP/2 200 application/rss+xml` `nosniff` `noindex,follow` `0 Set-Cookie`
`0 Speculation-Rules`; RSS autodiscovery on `/chien-dich` & `/huong-dan`;
`/doanh-nghiep` `HTTP/2 200` with `BreadcrumbList` + `WebPage` + `FAQPage`
JSON-LD + Executive Brief; `/nghi-dinh-93`, `/minh-bach`, `/llms.txt`,
`/llms-full.txt`, `/sitemap.xml` `HTTP/2 200` `0 Set-Cookie`. Rollback
baseline: Give v111 (`aaf520f2695a5d097ca05b13bc0411c983aaf7f6`, Vercel
`dpl_EnpfowGC2EwFdhYJywovxXJjQbZs`).

- Give v112A: Post-v111 P2 hardening (`canFallbackToLedger` +
  `disbursementsExplainedPercent === undefined` honesty parity and
  `lien-he|lh` handle PII prefix parity in `organizer-share-caption.ts`;
  malformed-percent rejection & explicit `totalUnexplainedOutCount` ledger
  fallback guard in `platform-transparency-share.ts`; `/minh-bach` 1-click
  platform transparency caption routed through `ShareButtons.tsx` for GA4
  `share_click` parity; plain typographic-dash phone/CCCD/account detection
  outside the emoji-bridged branch in `pii-guard.ts` while preserving
  date-range, year-range, and currency exemptions) & Give v111 LIVE docs sync
  (`#1513` / `#1520`, `826223f2`)
- Give v112B: 1-click CSR Impact Certificate Announcement Kit
  (`csr-certificate-caption.ts`, `CsrCertificateShareKit.tsx`) on
  `/chien-dich/[slug]/doi-ung` (`#1514` / `#1519`, `c6562acd`)
- Give v112C: 1-click Corporate CSR Executive Brief Kit
  (`csr-executive-brief.ts`, `CsrExecutiveBriefCard.tsx`) &
  `BreadcrumbList` + `WebPage` JSON-LD on `/doanh-nghiep` (`#1515` / `#1518`,
  `72867504`)
- Give v112D: 1-click Decree 93 Transparency Readiness Pledge Caption
  (`decree-93-share-caption.ts`) on `/nghi-dinh-93` (`#1516` / `#1521`,
  `44443cae`)
- Give v112E: Public RSS 2.0 Syndication Feeds (`/chien-dich/feed.xml`,
  `/huong-dan/feed.xml`) & autodiscovery on `/chien-dich` & `/huong-dan`
  (`#1517` / `#1522`, `52fd5f35`)

### Give v111 (2026-12-30)

Promoted to Production via `PR #1512` (`main`
`aaf520f2695a5d097ca05b13bc0411c983aaf7f6`, `dev`
`7bb7f358afb6e53064d1f6cbe9500d4c0d7f14d2`, Vercel
`dpl_EnpfowGC2EwFdhYJywovxXJjQbZs` / `https://give-68up7v5v7-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`, merged `2026-12-31T00:53+07:00`).
Verified `/llms.txt` (`10,065` bytes) & `/llms-full.txt` (`52,874` bytes)
`HTTP/2 200 text/markdown nosniff` with `0 Set-Cookie`; `7/7` free tools
`HTTP/2 200` with `WebApplication` + `BreadcrumbList` JSON-LD; `/minh-bach`
`HTTP/2 200` with `Dataset` + `BreadcrumbList` JSON-LD + Share Kit;
`/trai-nghiem/khong-ton-tai` `noindex=True`. Rollback baseline: Give v110
(`09f982f11bae4d95aa91fa9a62d0b2b36b57c8e9`, Vercel
`dpl_G9Q5PcsvRfqZbh9B1mARvS4LkkGZ`).

- Give v111A: Post-v110 P2 hardening (dated-slug & validated-URL parity in
  `campaign-share-caption.ts` and `statement-share-caption.ts`; statement
  honesty guard never infers `100%` explained when unexplained inputs are
  omitted and flags any malformed VND total as unreconciled; typographic-dash
  phone detection after `year-range + emoji` in `pii-guard.ts`; `noindex`
  `"Không tìm thấy"` metadata for unknown `/trai-nghiem/[slug]` routes; UTF-16
  `.toWellFormed()` sanitization in campaign-alerts continuation `sliceCodePoints`)
  & Give v110 LIVE docs sync (`#1502` / `#1509`, `52ccb23d`)
- Give v111B: 1-click Organizer Transparency Portfolio Summary Caption
  (`organizer-share-caption.ts`, `ShareButtons.tsx`) on `/u/[handle]` &
  `/u/[handle]/report` (`#1503` / `#1508`, `45320a28`)
- Give v111C: `/llms.txt` & `/llms-full.txt` AI search pack (`#1504` / `#1507`,
  `8ba04666`)
- Give v111D: Schema.org `WebApplication` + `BreadcrumbList` JSON-LD parity
  across all 7 free tools (`#1505` / `#1510`, `ed783fc4`)
- Give v111E: `/minh-bach` platform transparency share kit and `Dataset` +
  `BreadcrumbList` JSON-LD (`#1506` / `#1511`, `7bb7f358`)

### Give v110 (2026-12-30)

Promoted to Production via `PR #1501` (`main`
`09f982f11bae4d95aa91fa9a62d0b2b36b57c8e9`, `dev`
`a1560bfcd3ed3f8da19019eb5a10828df5ea80cc`, Vercel
`dpl_G9Q5PcsvRfqZbh9B1mARvS4LkkGZ` / `https://give-9cmthgobn-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`). Verified `12/12` live pages HTTP
`200`: `/`, `/huong-dan`, `/huong-dan/lap-du-toan-giai-ngan`,
`/huong-dan/tao-poster-vietqr`, `/du-toan`, `/tao-poster-qr`, `/doanh-nghiep`,
`/don-vi-to-chuc`, `/minh-bach`, `/trai-nghiem/bua-com-vung-cao`,
`/email/confirm`, and `/sitemap.xml`; `3/3` OG PNGs HTTP `200 image/png nosniff`
with `set-cookie=0`; `9/9` `/huong-dan` URLs in `/sitemap.xml`; live HTML
verified (`summary_large_image` + `/opengraph-image` on `/`,
`/huong-dan/lap-du-toan-giai-ngan` on `/du-toan`,
`/huong-dan/tao-poster-vietqr` on `/tao-poster-qr`). Rollback baseline: Give
v109 (`5bc9fad95aa2382e6aa274dc772e3bb024a48ee0`, Vercel
`dpl_3nLUZTm1zUUZT5PUDRkC7uYBv6Ph`).

- Give v110A: Post-v109 P2 hardening (FAQ replies, community replies, and
  pre-launch invites use the shared `give-share-origin.ts` origin sanitizer, so
  their links only point to `give.vn` or a safe `*.give.vn`; FAQ and community
  replies also reject typographic-dash `GV–DEMO–` codes; a year range no longer
  hides an emoji-split phone next to it; campaign alert titles and excerpts are
  capped without splitting an emoji) & Give v109 LIVE docs sync (`#1491` /
  `#1498`, `1060edc7`)
- Give v110B: 1-click Statement & Decree-93 Dossier Summary Caption
  (`statement-share-caption.ts`, `ShareButtons.tsx`) on `/sao-ke` & `/bao-cao`
  (`#1492` / `#1499`, `b51757ee`)
- Give v110C: Expanded `/huong-dan` SEO Guide Hub from 6 to 8 guides
  (`+ lap-du-toan-giai-ngan`, `+ tao-poster-vietqr`), OG cards, `proxy.ts`
  exemptions, `9/9` sitemap URLs & 5 tool cross-links (`#1493` / `#1497`,
  `fb2df123`)
- Give v110D: Completed 100% explicit `1200×630` OG & Twitter metadata parity on
  remaining 5 flagship routes + fixed `/cap-nhat` OG image routing bug (`#1494`
  / `#1496`, `4aae580a`)
- Give v110E: Aligned campaign email alert privacy & unsubscribe copy verbatim
  with `/bao-mat` v1.3 + `FORBIDDEN_ALERT_COPY_RULES` regression guard (`#1495`
  / `#1500`, `a1560bfc`)

### Give v109 (2026-12-30)

Promoted to Production via `PR #1490` (`main`
`5bc9fad95aa2382e6aa274dc772e3bb024a48ee0`, `dev`
`34f281a08c78baa50a1ee8cb0da2c80145aaa430`, Vercel
`dpl_3nLUZTm1zUUZT5PUDRkC7uYBv6Ph` / `https://give-8mahvd3aj-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`). Verified `31/31` live routes HTTP
`200`: `/`, `/huong-dan` and all 6 `/huong-dan/[slug]` guides, `/bao-mat`,
`/kiem-tra`, `/kiem-tra-sao-ke`, `/minh-bach`, `/tro-ly`, `/tao-poster-qr`,
`/gioi-thieu`, `/chien-dich`, `/tao-chien-dich`, `/de-xuat-csr`,
`/nghi-dinh-93`, `/du-toan`, `/don-vi-to-chuc`, `/doanh-nghiep`,
`/trai-nghiem/bua-com-vung-cao`, `/sitemap.xml`, `/api/speculation-rules`, and 6
OG images (`image/png`) for `/`, `/kiem-tra`, `/minh-bach`, `/tro-ly`,
`/tao-poster-qr` and `/gioi-thieu`. Rollback baseline: Give v108
(`9b7aad7eec4a697c49471162db3f3b56efd9159f`, Vercel
`dpl_Dfo5iNwKCzupXTga5A89pyyKmUyJ`).

- Give v109A: Post-v108 P2 hardening (campaign invite caption follows the
  progress-bar option and needs a usable payment account; one
  `*.give.vn` origin sanitizer in `give-share-origin.ts` shared by the campaign,
  donor, committee-pitch, trust-badge, and CSR texts that also rejects
  punycode, hosts over 253 characters, and split-digit subdomains;
  typographic-dash `GV–DEMO–` codes and emoji-split phones; titles keep their
  clean text when only an emoji- or keycap-split number is removed) & Give v108
  LIVE docs sync (`#1482` / `#1487`, `219b2726`)
- Give v109B: Campaign alert emails show plain-text excerpts instead of raw
  Markdown (`#1474` / `#1485`, `07f68be2`)
- Give v109C: `/bao-mat` v1.3 discloses campaign email subscribers and how long
  their data is kept (`#1475` Step 1 / `#1486`, `e406cb17`); the 90-day purge
  after a campaign closes (Step 2, DOS/DOS.Me) is still open
- Give v109D: `1200×630` OG & Twitter metadata on `/kiem-tra`, `/minh-bach`,
  `/tro-ly`, `/tao-poster-qr`, and `/gioi-thieu` (`#1483` / `#1488`, `1779a65e`)
- Give v109E: Canonical `/huong-dan/[slug]` links, share buttons, and A4 print
  layout on the guides (`#1484` / `#1489`, `34f281a0`)

### Give v108 (2026-12-30)

Promoted to Production via `PR #1481` (`main`
`9b7aad7eec4a697c49471162db3f3b56efd9159f`, `dev`
`f18f538d92e1c1886b5b21450b60841e4d1c7dd1`, Vercel
`dpl_Dfo5iNwKCzupXTga5A89pyyKmUyJ` / `https://give-1t8tvd9cd-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`). Verified `21/21` live routes HTTP
`200`: `/`, `/huong-dan` and all 6 `/huong-dan/[slug]` guides,
`/don-vi-to-chuc`, `/doanh-nghiep`, `/trai-nghiem/bua-com-vung-cao`,
`/sitemap.xml`, `/api/speculation-rules`, and 8 OG images (`image/png`,
`nosniff`, 0 `Set-Cookie`) for `/don-vi-to-chuc`, `/doanh-nghiep` and the 6
guides. Rollback baseline: Give v107
(`55032f2c2ed804b0dc8e69491ad5098ab752c785`, Vercel
`dpl_2s7q3DDrxBUVFHYJrFz4cCxSihtJ`).

- Give v108A: Post-v107 P2 PII/sanitizer hardening (keycap & spaced-emoji phone
  detection in `detectTextPiiKinds`, dialing-prefix guard in
  `shelterBenignInviteTokens`, `GV…` receipt code & unaccented `"da xac minh"`
  parity in `organizer-trust-badge.ts`, `GV…` subdomain rejection in
  `csr-proposal.ts`, and `safeReport` helper consistency in
  `community-reply.ts`) & Give v107 LIVE docs sync (`#1468` / `#1480`,
  `f18f538d`)
- Give v108B: `/huong-dan` SEO Hub expanded to 6 static guides
  (`/ung-ho-an-toan` & `/tao-chien-dich-minh-bach`) (`#1469` / `#1477`,
  `c3640f29`)
- Give v108C: 1-click Zalo/Facebook campaign invite caption on
  `/chien-dich/[slug]` and `/trai-nghiem/[slug]` (`#1470` / `#1478`,
  `d16eae19`)
- Give v108D: 1-click Organizer Committee Pitch on `/don-vi-to-chuc` (`#1471` /
  `#1476`, `bf2e4df3`)
- Give v108E: Dedicated `1200×630` Vietnamese OG & Twitter cards for
  `/don-vi-to-chuc` and `/doanh-nghiep` (`#1472` / `#1479`, `2357775d`)

### Give v107 (2026-12-30)

Promoted to Production via `PR #1467` (`main`
`55032f2c2ed804b0dc8e69491ad5098ab752c785`, `dev`
`36a15a13d8b65b22b8c6246b1b518469f111210e`, Vercel
`dpl_2s7q3DDrxBUVFHYJrFz4cCxSihtJ` / `https://give-i1adayq22-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`). Verified `9/9` live routes HTTP `200`
and embed headers: `/`, all 4
`/huong-dan/{kiem-tra-tu-thien,gay-quy-nghi-dinh-93,sao-ke-cong-khai,tai-tro-doi-ung-csr}/opengraph-image`
(`200 image/png`), `/kiem-tra-sao-ke/opengraph-image` (`200 image/png`),
`/du-toan/opengraph-image` (`200 image/png`), `/de-xuat-csr` (`200`),
`/api/speculation-rules` (`200 application/speculationrules+json`,
`x-robots-tag: noindex, nofollow`, includes `/huong-dan/*`), and
`/embed/ho-so/*` (`frame-ancestors *`, 0 `X-Frame-Options`, 0 `Set-Cookie`).
Rollback baseline: Give v106 (`5083d578de6fd3a6ec1d9d0c556943bb2eaa05d5`,
Vercel `dpl_67RZiz5dcYHUty1sqoHRdj8YmDt9`).

- Give v107A: Post-v106 P2 PII/sanitizer hardening (union scan in
  `detectTextPiiKinds`, unconditional `scrubInviteTitlePii`,
  `community-reply.ts` & `organizer-faq-replies.ts` parity) & Give v106 LIVE
  docs sync (`#1457` / `#1466`, `36a15a13`)
- Give v107B: 4 dedicated static `1200×630` Vietnamese OG cards for
  `/huong-dan/[slug]` + `proxy.ts` exemption (`#1458` / `#1462`, `74c4e228`)
- Give v107C: Live embeddable Organizer Transparency Badge widget
  (`/embed/ho-so/[handle]`) & 4th sandboxed `<iframe>` snippet in
  `OrganizerTrustBadgeKit` (`#1459` / `#1464`, `aae72a41`)
- Give v107D: 1-click Corporate CSR 1:1 Public Announcement Post kit
  (`"Bài đăng LinkedIn / Fanpage"`, `print:hidden`) on `/de-xuat-csr` (`#1208`
  tax-neutral & Decree 13 zero-PII) (`#1460` / `#1463`, `b7b4b370`)
- Give v107E: `/kiem-tra-sao-ke` & `/du-toan` plain-Vietnamese OG/Twitter card
  metadata parity + `/huong-dan/*` conservative `Speculation-Rules` prefetch
  (`#1461` / `#1465`, `69a1178b`)

### Give v106 (2026-12-30)

Promoted to Production via `PR #1456` (`main`
`5083d578de6fd3a6ec1d9d0c556943bb2eaa05d5`, `dev`
`04e4161a16c000d7454c00ad15824030dd8c39b5`, Vercel
`dpl_67RZiz5dcYHUty1sqoHRdj8YmDt9` / `https://give-an0h39xnb-metados.vercel.app`,
`● Ready`, aliased to `https://give.vn`). Verified `10/10` live routes HTTP
`200`: `/`, `/huong-dan`, `/huong-dan/kiem-tra-tu-thien`,
`/huong-dan/gay-quy-nghi-dinh-93`, `/huong-dan/sao-ke-cong-khai`,
`/huong-dan/tai-tro-doi-ung-csr`, `/de-xuat-csr/opengraph-image` (`HTTP/2 200`,
`image/png`, `nosniff`, `0` `Set-Cookie`), `/nghi-dinh-93/opengraph-image`
(`HTTP/2 200`, `image/png`, `nosniff`, `0` `Set-Cookie`), `/kiem-tra`,
`/sitemap.xml` (all 5 `/huong-dan` URLs verified). Rollback baseline: Give v105
(`a0f5872037e488f63a559ad0ff7d7e4f03d60a6d`,
`dpl_6nZHA6f1suLaACc9vgLYg41iXipq`).

- Give v106A: Post-v105 P2 hardening (3s per-dispatch undici connect timeout,
  bracketed-mobile & ZWJ/emoji-split PII guards, bounded
  `MAX_SPOOF_STRIP_PASSES`, shelter slice guard, numeric-subdomain parity) &
  Give v105 LIVE docs sync (`#1446` / `#1454`, `04e4161a`)
- Give v106B: 4 dedicated Vietnamese SEO guide sub-pages (`/huong-dan/[slug]`),
  `BreadcrumbList`/`HowTo`/`FAQPage` JSON-LD, and `sitemap.ts` (`#1447` /
  `#1451`, `099b2dde`)
- Give v106C: 1-click polite, neutral, non-defamatory community comment reply
  (`"Chép nhận xét đăng bình luận"`) on `/kiem-tra` results
  (`community-reply.ts` and shared `link-target.ts`) (`#1448` / `#1452`,
  `ba5b3205`)
- Give v106D: 1-click 4-template Organizer Donor FAQ Reply Kit
  (`OrganizerFaqReplyKit`) on `/quan-ly/chien-dich/[id]` (`#264` co-organizer
  isolated) (`#1449` / `#1455`, `d0256e00`)
- Give v106E: Dedicated `1200×630` Vietnamese OG/Twitter card metadata parity
  for `/de-xuat-csr` & `/nghi-dinh-93` (`#1208`-neutral, plain Vietnamese)
  (`#1450` / `#1453`, `06c1842a`)

### Give v105 (2026-12-30)

Promoted to Production via `PR #1445` (`main`
`a0f5872037e488f63a559ad0ff7d7e4f03d60a6d`, `dev`
`b86adce852255e4c6ae8acbb23662f7c98361793`, Vercel
`dpl_6nZHA6f1suLaACc9vgLYg41iXipq`, aliased to `https://give.vn`). Verified
HTTP `200`: `/`, `/huong-dan`, `/huong-dan/opengraph-image`, `/kiem-tra`,
`/nghi-dinh-93`, `/kiem-tra-sao-ke`, `/de-xuat-csr`, `/doanh-nghiep`. Rollback
baseline: Give v104 (`68d743cd9e5382d2ae23fecf04687cbe141fd0f4`,
`dpl_6m967fHVGXeR1w6f3MaVkmf3vsBA`).

- Post-v104 P2 hardening and v104 LIVE docs sync (`#1435` / `#1443`)
- OpenGraph card for `/huong-dan` and SEO deep links (`#1436` / `#1440`)
- Organizer trust badge kit on `/quan-ly` (`#1437` / `#1442`)
- Donor invite caption on verified receipts (`#1438` / `#1441`)
- CSR executive pitch on `/de-xuat-csr` (`#1439` / `#1444`)

### Give v104 (2026-12-30)

Changes on `dev` since Give v103 (`f8bdacdd`), promoted to Production via
`PR #1434` (`68d743cd9e5382d2ae23fecf04687cbe141fd0f4`, `dev`
`aff4ba595ec10bd4d2f9d7ab2f6a69e3334bee53`, Vercel
`dpl_6m967fHVGXeR1w6f3MaVkmf3vsBA` / `https://give-qxc2oma3n-metados.vercel.app`,
`● Ready`, `sin1`, aliased to `https://give.vn`, 8/8 verified live routes HTTP
`200`: `/`, `/huong-dan` (also verified in `/sitemap.xml`),
`/trai-nghiem/nuoc-sach-ban-may`,
`/tao-chien-dich?template=disaster_emergency_relief`, `/chien-dich`,
`/kiem-tra`, `/doanh-nghiep`, `/sitemap.xml`; rollback target Give v103
`dpl_8fGASjvvdasQshsndCvegtt6JYi9` / `365763f0`, `PR #1423`) — milestone
release shipping all `5/5` planned items (`0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend):

- Give v104A — Post-v103 P2 hardening & Give v103 LIVE docs sync (`#1424` /
  `#1432`, `a3da6ae7`): adds structured PII-free continuation handoff
  diagnostics, bookmarklet query/credential/fragment stripping, and syncs
  `CHANGELOG.md` and `docs/Platform-Roadmap.md` through Give v103 LIVE.
- Give v104B — Public Vietnamese Organic SEO Guide Hub (`/huong-dan`) +
  HowTo/FAQ JSON-LD + sitemap (`#1425` / `#1431`, `8d148096`): launches the
  plain-Vietnamese `/huong-dan` guide hub with `HowTo`/`FAQPage` JSON-LD and
  registers `/huong-dan` in `/sitemap.xml`.
- Give v104C — Pre-launch Vietnam calendar-day countdown & 1-click invite share
  kit (`#1426` / `#1430`, `7357632b`): adds server-consistent Vietnam
  calendar-day pre-launch countdown labels and a 1-click Web Share / Zalo &
  Facebook invite kit on `/chien-dich/[slug]`.
- Give v104D — 1-click `"Tạo chiến dịch giống mẫu này"` bridge & `/chien-dich`
  `/kiem-tra` strip (`#1427` / `#1429`, `152f0d89`): adds the 1-click sample
  campaign clone bridge into `/tao-chien-dich?template=...` and surfaces a
  `/kiem-tra` trust strip on `/chien-dich`.
- Give v104E — Organizer 1-click `"Chép bản tin cập nhật cho nhóm Zalo /
Facebook"` (`#1428` / `#1433`, `aff4ba59`): adds a Decree-13 zero-PII 1-click
  Zalo & Facebook progress digest builder on `/quan-ly/chien-dich/[id]`.

### Give v103 (2026-12-30)

Changes on `dev` since Give v102.4 (`ff754882`), promoted to Production via
`PR #1423` (`365763f0399cb2052b847ed4d6dc64dd96b5f66a`, `dev`
`f8bdacddbe852e974f83be56cc87fbcfebf4a563`, Vercel
`dpl_8fGASjvvdasQshsndCvegtt6JYi9` / `give-r3yp2k70v-metados.vercel.app`,
`● Ready`, `sin1`, aliased to `https://give.vn`, 10/10 live routes HTTP `200`;
rollback target Give v102.4 `dpl_2KxV9HYTSDeB1viVkhNezqte1NN1` / `5aec78ae`,
`PR #1409`) — milestone release shipping all `7/7` planned items (`0` new
database migrations — consumes `give.campaign_email_subscribers` already LIVE
via `20270120939950_prod_carrier_3269_give_campaign_email_subscribers.sql`, `0`
new required environment variables, `$0` Vercel AI Gateway spend):

- Enforce sponsor-match `starts_at`/`ends_at` time windows across campaign,
  donate, CSR & embed surfaces (`#1410` / `#1417`, `07c94996`): introduces
  `getSponsorMatchWindowState` / `isSponsorMatchOpen` in
  `apps/web/src/lib/sponsor-matching.ts` and enforces honest active/scheduled/
  ended states across `SponsorMatchCard`, `/doanh-nghiep`, `/embed/doi-ung/[slug]`,
  and `/chien-dich/[slug]/doi-ung`.
- Zero-login pre-launch & campaign update email alerts — Step 2 (`#1178` /
  `#1418`, `57ba8545`): ships double opt-in zero-login campaign email alerts,
  HMAC-verified RFC 8058 1-click unsubscribe, `/api/cron/campaign-alerts`
  bounded continuation fan-out, and hooks for campaign launch, public updates,
  and closing impact reports.
- Give v103A — VND truncation double-scrub fix & docs sync for Give
  v102.1–v102.4 LIVE (`#1411` / `#1421`, `62051943`): prevents double-scrubbing
  when truncating VND figures and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` through Give v102.4 LIVE.
- Give v103B — Organic SEO FAQ (JSON-LD) & 3-second Quick-Test demos on
  `/kiem-tra` (`#1412` / `#1416`, `161f26c6`): adds curated plain-Vietnamese
  `FAQPage` JSON-LD and 1-click 3-second Quick-Test demo presets on `/kiem-tra`.
- Give v103C — 1-click 5-minute starter templates on `/tao-chien-dich` (`#1413`
  / `#1419`, `b5408e36`): adds 1-click Give/Back starter templates with instant
  preview and zero-friction launch flow on `/tao-chien-dich`.
- Give v103D — 1-click Live Transparency Proof Card (`1:1` & `9:16` PNG/SVG)
  with `give.vn/kiem-tra` loop (`#1414` / `#1420`, `e4d26c8b`): generates
  browser-local Decree-13-safe live transparency proof cards in `1:1` and
  `9:16` formats linking back to `give.vn/kiem-tra`.
- Give v103E — Community Mod Toolkit: `/embed/kiem-tra` mini widget & 1-click
  Bookmarklet (`#1415` / `#1422`, `f8bdacdd`): adds read-only `/embed/kiem-tra`
  embeddable trust checker widget, `<iframe>` snippet builder, and 1-click
  browser bookmarklet on `/kiem-tra`.

### Give v102.4 (2026-12-29)

Hotfix on `dev` since Give v102.3 (`00de7fc4`), promoted to Production via
`PR #1409` (`5aec78ae778993e2c0ecfcc79a38530ed12be8c1`, `dev` `ff754882`, Vercel
`dpl_2KxV9HYTSDeB1viVkhNezqte1NN1`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v102.3
`dpl_8fyLCmEat6zYfzsxayEmHXM6zFBL` / `e2c6bf61`, `PR #1406`). Scope: `0` new
database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Harden `safeReturnPath` against dot-segment protocol-relative `//` URLs and
  `/auth` loops (`#1407` / `#1408`, `ff754882`): normalizes and rejects
  dot-segment bypasses that resolve to protocol-relative `//` redirects or
  `/auth` redirect loops in `apps/web/src/lib/return-path.ts`.

### Give v102.3 (2026-12-29)

Hotfix on `dev` since Give v102.2 (`125472ba`), promoted to Production via
`PR #1406` (`e2c6bf6165524d6403532cb3e28af2803bdf6e52`, `dev` `00de7fc4`, Vercel
`dpl_8fyLCmEat6zYfzsxayEmHXM6zFBL`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v102.2
`dpl_GgtUXSpTkH2u7S6iSAqppxc7Sr32` / `f539c3b6`, `PR #1403`). Scope: `0` new
database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Tolerant field/array normalization in `parseDosClawAuditOutput` + PII-free
  parse-failure diagnostic logs (`#1404` / `#1405`, `00de7fc4`): normalizes
  minor LLM formatting slips (slightly over-long strings, excess arrays,
  null/blank `evidenceQuote`, individually invalid findings) without discarding
  valid `flag` findings or `riskAdjustment`, and emits PII-free parse-failure
  diagnostics in `apps/web/src/server/ai-screening/ai-auditor.ts`.

### Give v102.2 (2026-12-28)

Hotfix on `dev` since Give v102.1 (`1a80b960`), promoted to Production via
`PR #1403` (`f539c3b626e9e76d60dc93e75385ee0148d578c2`, `dev` `125472ba`, Vercel
`dpl_GgtUXSpTkH2u7S6iSAqppxc7Sr32`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v102.1
`dpl_ANUgzD3vh6izfxY8Usuo5mDp5KBf` / `d92894fa`, `PR #1400`). Scope: `0` new
database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Keep `(Dự án mẫu)` label unclipped on narrow viewports in `SampleCampaignCard`
  (`#1401` / `#1402`, `125472ba`): splits `(Dự án mẫu)` outside `line-clamp-2`
  in `SampleCampaignCard` while preserving the 5-track CSS subgrid across
  `360–1280px`.

### Give v102.1 (2026-12-26)

Hotfix on `dev` since Give v102 (`b6d3d7ab`), promoted to Production via
`PR #1400` (`d92894faca8de6a79bab8c97832183d554caba74`, `dev` `1a80b960`, Vercel
`dpl_ANUgzD3vh6izfxY8Usuo5mDp5KBf`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v102 `dpl_Bogqat4iWVxc6Vqu7NH2MqwCcoL8` /
`aa31b3e5`, `PR #1396`). Scope: `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend:

- Bounded `256 KB` HTML/text prefix parsing & `truncated: true` zero-false-green
  disclosure on `/kiem-tra` (`#1398` / `#1399`, `1a80b960`): parses a bounded
  `256 KB` prefix on oversized pages with UTF-8/HTML-tag/digit boundary hygiene
  and discloses `truncated: true` across `/kiem-tra`, Verification Card,
  `AiPrecheckCard`, and `/admin/ai-screening` to prevent false-green verdicts.

### Give v102 (2026-12-26)

Changes on `dev` since Give v101 (`47cf463d`), promoted to Production via
`PR #1396` (`aa31b3e5993a5440ba71d7542c5163e8391cbc24`, `dev`
`b6d3d7ab286229b7767543798c1dd32972e1c20c`, Vercel
`dpl_Bogqat4iWVxc6Vqu7NH2MqwCcoL8` / `give-3pk5xs5gm-metados.vercel.app`,
`● Ready` `81.7s`, `sin1`, aliased to `https://give.vn`, 14/14 live HTTP 200
including canonical `/kiem-tra` HTTP 200 + live `/kiem-tra-ai` &
`/kiem-tra-chien-dich` HTTP 308 → `/kiem-tra`; rollback target Give v101
`dpl_EKvrqKLmM4RoLRTgpSeevzm9jcX3` / `4322fe4c`, `PR #1381`) — pure app-layer &
docs milestone release delivering **canonical `https://give.vn/kiem-tra`
routing, site-wide `/kiem-tra` discoverability, SSRF-safe `?url=` deep links,
upgraded Decree-13 Verification Card PNG/SVG (`1:1` & `9:16`), Admin AI
Screening v2 workbench + multi-account decoy DOSafe defense, Organizer
`AiPrecheckCard` v2 coaching (`#264` isolation preserved), plain-Vietnamese
`/kiem-tra` OG preview card, permanent `v101-checker-invariants-guard.test.ts`
CI guard, plus Give v101 LIVE docs sync**, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend:

- Give v102A — `/kiem-tra` v2.1: verified Give.vn `Link / Nền tảng` row,
  SSRF/PII-safe `?url=` deep links & clean `https://give.vn/kiem-tra?url=...`
  share links (`#1382` / `#1391`, `5528496f`): adds fail-closed
  `isVerifiedGiveDbCampaignContext` in `report-breakdown.ts` and
  `sanitizeDeepLinkUrl` / `buildCheckerShareLink` in `checker-shared.ts` (zero
  auto-submit on GET).
- Give v102B — Site-wide & campaign discoverability of `/kiem-tra` (`#1383` /
  `#1393`, `8e69bf27`): adds `"Kiểm tra tin cậy"` to `SiteHeader` (desktop &
  mobile drawer), plain-Vietnamese footer & homepage trust links, and 1-tap
  `"Kiểm tra độ tin cậy (AI) →"` in `TransparencySummaryBox`.
- Give v102C — `/admin/ai-screening` v2 workbench & multi-account decoy DOSafe
  defense (`#1384` / `#1390`, `a09961d4`): checks additional extracted bank
  accounts & phones within the 5-call DOSafe budget using
  `selectWorstDosafeVerdict`, emits Decree-13-masked
  `link-bank-account-mismatch-with-input`, and surfaces Link Inspector,
  completeness, and AI Auditor 2.0 in `AiScreeningWorkbench` &
  `AdminAssistantTab`.
- Give v102D — Organizer pre-publish `AiPrecheckCard` v2 coaching (`#1385` /
  `#1389`, `cd20ee01`): adds completeness progress bar, missing-transparency
  checklist, consistency & scam-warning coaching, and 1-tap anchor jump links
  while preserving strict `#264` `content_only` co-organizer isolation.
- Give v102E — Browser-local Decree-13 Verification Card PNG/SVG v2 (`#1386` /
  `#1392`, `2c511aa6`): upgrades `1:1` and `9:16` SVG/Canvas cards and
  Zalo/Facebook captions with masked platform/domain pills, completeness %,
  plain-Vietnamese copy, zero-false-green safety, and `give.vn/kiem-tra` footer.
- Give v102F — Give v101 LIVE docs sync, plain-Vietnamese `/kiem-tra` OG card &
  permanent v101 security CI guard (`#1387` / `#1388`, `4e641424`): refreshes
  `/kiem-tra` OpenGraph card copy, adds
  `apps/web/src/lib/v101-checker-invariants-guard.test.ts`, and syncs Give v101
  LIVE docs.
- Give v102G — Make `/kiem-tra` the canonical route (`#1394` / `#1395`,
  `b6d3d7ab`): moves `apps/web/src/app/kiem-tra-ai` to
  `apps/web/src/app/kiem-tra`, updates sitemap/SEO/OG/internal links across the
  repo, and reverses Edge HTTP `308` redirects (`/kiem-tra-ai` &
  `/kiem-tra-chien-dich` → `/kiem-tra` with query preservation and zero
  `Set-Cookie`).

### Give v101 (2026-12-26)

Changes on `dev` since Give v100 (`1f80be14`), promoted to Production via
`PR #1381` (`4322fe4c38a649d86b8b4d270c3cfccd0131ef52`, `dev`
`47cf463d6cb2c8942b43e138264c5dd4f53a3973`, Vercel
`dpl_EKvrqKLmM4RoLRTgpSeevzm9jcX3` / `give-kie8hqupk-metados.vercel.app`,
`● Ready` `84.6s`, `sin1`, aliased to `https://give.vn`, 14/14 live HTTP 200 +
live `/kiem-tra` & `/kiem-tra-chien-dich` HTTP 308 → `/kiem-tra-ai`; rollback
target Give v100 `dpl_DagQeL33AwzJMQjXdMHrQoBQfh7B` / `2bb0f586`, `PR #1366`)
— pure app-layer & docs milestone release delivering **Smart Campaign Link &
Scam Checker 2.0 (`/kiem-tra-ai` with `/kiem-tra` & `/kiem-tra-chien-dich` Edge
HTTP 308 aliases), SSRF-safe connect-time DNS-pinned Campaign Link Inspector,
Cross-field Consistency Engine & client-safe 4-block donor risk breakdown, DOS
Claw AI Auditor 2.0 with `<untrusted_campaign_content>` boundary & Decree 13
PII hardening (`redactPiiForLlm` / `scrubDecree13PiiText`), plus Give v100 LIVE
docs sync**, `0` new database migrations, `0` new required environment
variables, `$0` Vercel AI Gateway spend:

- Give v101A — SSRF-safe Campaign Link Inspector, client URL classifier &
  `/kiem-tra` HTTP 308 aliases (`#1367` / `#1374`, `e0894189`): adds
  `apps/web/src/server/ai-screening/link-inspector.ts` with connect-time DNS
  pinning (`createPinnedDnsLookup` / `pinnedNodeFetch`) and private-IP/IMDS
  SSRF guards, client-safe URL platform classifier
  `apps/web/src/lib/ai-screening/link-target.ts`, and Edge HTTP `308` permanent
  redirects for `/kiem-tra` and `/kiem-tra-chien-dich` → `/kiem-tra-ai` in
  `apps/web/src/proxy.ts` preserving query strings with zero `Set-Cookie`.
- Give v101B — Cross-field consistency engine & client-safe 4-block donor risk
  breakdown (`#1368` / `#1375`, `521272b8`): adds
  `apps/web/src/server/ai-screening/consistency-layer.ts` and
  `apps/web/src/lib/ai-screening/report-breakdown.ts` for structured 4-block
  donor-friendly scam & transparency risk summaries.
- Give v101C — DOS Claw AI Auditor 2.0 & multi-platform social parser (`#1369`
  / `#1372`, `b56583d4`): upgrades
  `apps/web/src/server/ai-screening/ai-auditor.ts` with `accuracyAssessmentVi`,
  `scamIndicatorsVi`, link-context prompt wrapping inside
  `<untrusted_campaign_content>`, and `$0` Vercel AI Gateway compliance.
- Give v101D — Wire Link Inspector, Consistency Engine & AI Auditor 2.0 + Give
  v100 LIVE docs sync (`#1370` / `#1376`, `8e89ae48`): integrates link
  inspection, cross-field consistency, and AI Auditor 2.0 end-to-end in
  `screening-engine.ts` and `ai-checker.ts` with Decree 13 URL-path PII masking
  and honest login-wall handling, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` with Give v100 LIVE.
- Give v101E — `/kiem-tra-ai` 2.0 UI: live platform pill, honest login-wall
  fallback & 4-block donor risk report (`#1371` / `#1378`, `65bb154c`):
  upgrades `/kiem-tra-ai` (`AiCheckerClient.tsx`, `VerificationCardModal.tsx`,
  `page.tsx`) for Facebook, Threads, X, TikTok, websites, phones, bank accounts,
  and screenshots.
- Give v101F — Preserve `>= 10M` VND amounts and calendar dates in
  `redactPiiForLlm` (`#1373` / `#1377`, `bddb3c2a`): keeps explicit unlabeled
  VND amounts and ISO/local calendar dates intact during pre-LLM Decree 13 PII
  redaction while strictly masking phones, CCCD/CMND, and bank accounts.
- Give v101G — Pre-promotion Decree 13 PII hardening in `ai-auditor` &
  `screening-engine` (`#1379` / `#1380`, `47cf463d`): hardens
  `scrubDecree13PiiText` / `scrubAiAuditOutputText` and screening-engine PII
  boundaries prior to Production promotion.

### Give v100 (2026-12-26)

Changes on `dev` since Give v99 (`741779e3`), promoted to Production via
`PR #1366` (`2bb0f5868bb67599c8568e36a44a5757cd7f7d08`, `dev`
`1f80be147f617d6ee9efb705520007455c55c54a`, Vercel
`dpl_DagQeL33AwzJMQjXdMHrQoBQfh7B` / `give-mor0jy6kc-metados.vercel.app`,
`● Ready` `77.7s`, `sin1`, aliased to `https://give.vn`, 14/14 live HTTP 200;
rollback target Give v99 `dpl_53sRktBGFEW5H3ugpFGMuS6WTxFt` / `90e1d7be`,
`PR #1355`) — pure app-layer & docs milestone release achieving **100% (`67/67`)
route `error.tsx`/`loading.tsx` coverage + permanent AST CI guard
`v100-invariants-guard.test.ts` + Give v99 LIVE docs sync, 100% (`20/20`)
`/admin/**` A4 portrait print CSS coverage across 8 final admin governance &
moderation pages, and complete `Badge` `wrap` + `min-w-0` mobile sweeps across
all `/quan-ly/chien-dich/**` and `/quan-ly/*` organizer/donor workspaces**, `0`
new database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Give v100A — Complete `67/67` (100%) route `error.tsx`/`loading.tsx` coverage,
  permanent AST CI guard & Give v99 LIVE docs sync (`#1356` / `#1364`,
  `139398ad`): closes the final route error/loading boundary gap (reaching 100%
  `67/67` coverage), adds the permanent AST regression guard
  `v100-invariants-guard.test.ts`, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` with Give v99 LIVE.
- Give v100B — Route-scoped A4 portrait `@page` print CSS & `print:hidden`
  chrome for 4 admin governance pages (`#1357` / `#1362`, `23603dfa`): adds
  static route-scoped A4 portrait print CSS across `/admin`,
  `/admin/ai-screening`, `/admin/emails`, and `/admin/roles`.
- Give v100C — Complete `Badge` `wrap` + `min-w-0` sweep across
  `/quan-ly/chien-dich/**` (`#1358` / `#1365`, `1f80be14`): wraps all `86/86`
  multi-word Vietnamese `<Badge>` pills inside `min-w-0` containers across the
  campaign management workspace.
- Give v100D — Complete `Badge` `wrap` + `min-w-0` sweep across 26 `/quan-ly/*`
  money/donor screens (`#1359` / `#1363`, `0df50ac3`): applies `Badge` `wrap`
  and `min-w-0` containment across 26 organizer money, statement, and donor
  workspace screens.
- Give v100E — Route-scoped A4 portrait `@page` print CSS for 4 final admin
  moderation routes (`#1360` / `#1361`, `fab6d571`): finishes the final 4 admin
  moderation A4 print routes, achieving `100%` (`20/20`) `/admin/**` A4 print
  coverage.

### Give v99 (2026-12-26)

Changes on `dev` since Give v98 (`7197cbbe`), promoted to Production via
`PR #1355` (`90e1d7bedaaab08a18347cf2d1c379d60f889ef8`, `dev`
`741779e3f4190bd2c667b54a1e57192fe16d894c`, Vercel
`dpl_53sRktBGFEW5H3ugpFGMuS6WTxFt`, `● Ready` `79.3s`, `sin1`, aliased to
`https://give.vn`, 14/14 live HTTP 200; rollback target Give v98
`dpl_ENPKyiRTB9cXjLWZFt8ws2BqLxCU` / `e2d3dd10`, `PR #1344`) — pure app-layer
& docs release delivering **repo-wide `target="_blank"` `rel="noopener noreferrer"`
hardening & AST guard + Give v98 LIVE docs sync, fail-closed Vietnamese
`error.tsx` & `<Skeleton>` `loading.tsx` boundaries for 7 interactive public
tools and final 7 public entry/legal routes + `/tao-chien-dich` canonical SEO,
public interactive pages & campaign sub-pages `Badge` `wrap` + `min-w-0` sweep,
and route-scoped A4 portrait `@page` print CSS & `print:hidden` chrome for 6
admin financial queues**, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend:

- Give v99A — Harden `target="_blank"` links with `rel="noopener noreferrer"` +
  AST guard test, Give v98 polish & Give v98 LIVE docs sync (`#1345` / `#1350`,
  `c843ab03`): hardens all remaining `target="_blank"` elements across 10 files
  (32/32 repo-wide) with `rel="noopener noreferrer"`, adds the TypeScript AST
  guard `apps/web/src/lib/target-blank-rel-guard.test.ts`, polishes
  `/chien-dich/[slug]/cap-nhat` A4 pagination plus `FeaturedReceipt` /
  `MoneyFlowDiagram` `Badge` `wrap`, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` with Give v98 LIVE.
- Give v99B — Fail-closed Vietnamese `error.tsx` & `<Skeleton>` `loading.tsx`
  boundaries for 7 public tools (`#1346` / `#1352`, `b5b70485`): adds strictly
  fail-closed PII-free `error.tsx` and Server Component `<Skeleton>`
  `loading.tsx` boundaries across `/de-xuat-csr`, `/du-toan`, `/kiem-tra-ai`,
  `/kiem-tra-sao-ke`, `/nghi-dinh-93`, `/tao-poster-qr`, and `/tro-ly`.
- Give v99C — Fail-closed Vietnamese `error.tsx` & `<Skeleton>` `loading.tsx`
  boundaries for final 7 public routes & `/tao-chien-dich` canonical SEO
  (`#1347` / `#1351`, `61e02558`): completes public route error/loading coverage
  across `/tao-chien-dich`, `/trai-nghiem`, `/don-vi-to-chuc`, `/gioi-thieu`,
  `/lien-he`, `/bao-mat`, and `/dieu-khoan`, and adds canonical SEO metadata to
  `/tao-chien-dich` while preserving `robots: { index: false }`.
- Give v99D — Public interactive pages & campaign sub-pages `Badge` `wrap` +
  `min-w-0` sweep (`#1348` / `#1353`, `741779e3`): audits all 66 `<Badge>`
  instances across 15 public interactive & campaign sub-page files so multi-word
  Vietnamese pills wrap cleanly inside `min-w-0` containers on narrow mobile
  viewports.
- Give v99E — Route-scoped A4 portrait `@page` print CSS & `print:hidden` chrome
  for 6 admin financial queues (`#1349` / `#1354`, `c8db4f82`): adds static
  route-scoped A4 portrait print CSS (zero edits to `globals.css`) across
  `/admin/accounts`, `/admin/account-swaps`, `/admin/own-transfers`,
  `/admin/payment-requests`, `/admin/inbound`, and `/admin/unmatched` while
  keeping RBAC and four-eyes isolation untouched.

### Give v98 (2026-12-25)

Changes on `dev` since Give v97 (`2ae7c2e4`), promoted to Production via
`PR #1344` (`e2d3dd109c04c183a7fb2d297f1c6203c52167bf`, `dev`
`7197cbbe717745ce7bb0c86f1bce7fedc69dc9dc`, Vercel
`dpl_ENPKyiRTB9cXjLWZFt8ws2BqLxCU`, `● Ready` `82.7s`, `sin1`, aliased to
`https://give.vn`, 14/14 live HTTP 200; rollback target Give v97
`dpl_Bf5uUYNn9iHhbSEKKzvP3YdnCELC` / `d2d42bd6`, `PR #1333`) — pure app-layer
& docs release delivering **branded partner inquiry email shell, dark-mode
`background-color` harmonization & Give v97 LIVE docs sync, browser-local
Decree 13 PII guard on public evidence, reconciliation, unmatched & partner
inquiry forms, shared public & campaign `Badge` `wrap` + `min-w-0` sweep,
route-scoped A4 portrait `@page` print CSS & `print:hidden` chrome on 6 public
pages, and admin governance `Badge` `wrap` sweep & A4 print CSS**, `0` new
database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Give v98A — Branded partner inquiry email shell, dark-mode `background-color`
  harmonization & Give v97 LIVE docs sync (`#1334` / `#1339`, `8e621325`):
  upgrades `apps/web/src/server/partners/send-inquiry.ts` onto the Give.vn
  branded table email shell, harmonizes dark-mode `background-color` tokens in
  `apps/web/src/server/email/templates.ts`, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` with Give v97 LIVE.
- Give v98B — Browser-local Decree 13 PII guard on public evidence,
  reconciliation, unmatched & partner inquiry forms (`#1335` / `#1342`,
  `b2cdf970`): adds non-blocking browser-local Decree 13 PII warnings (with
  `print:hidden` live regions) across `PublicEvidence`, `Reconciliation`,
  `UnmatchedTransaction`, and `PilotInquiryFormClient` via shared
  `PublicPiiGuardedInput` and `PublicPiiGuardedTextarea`.
- Give v98C — Shared public & campaign `Badge` `wrap` + `min-w-0` sweep
  (`#1336` / `#1340`, `73095195`): applies `Badge` `wrap` and `min-w-0` flex
  parents across 24 shared public, campaign, demo, assistant, and disbursement
  components so long Vietnamese status/legal pills wrap cleanly on narrow
  mobile screens.
- Give v98D — Route-scoped A4 portrait `@page` print CSS & `print:hidden`
  chrome on 6 public pages (`#1337` / `#1341`, `0ee62b06`): adds static
  route-scoped A4 portrait print CSS (zero edits to `globals.css`) across
  `/bao-mat`, `/dieu-khoan`, `/lien-he`, `/doanh-nghiep`, `/don-vi-to-chuc`,
  and `/chien-dich/[slug]/cap-nhat`.
- Give v98E — Admin governance `Badge` `wrap` sweep & A4 print CSS (`#1338` /
  `#1343`, `7197cbbe`): adds route-scoped A4 portrait print CSS across
  `/admin/matches`, `/admin/refunds`, and `/admin/statements` and sweeps
  `Badge` `wrap` + `min-w-0` across admin governance workbenches.

### Give v97 (2026-12-25)

Changes on `dev` since Give v96 (`08586241`), promoted to Production via
`PR #1333` (`d2d42bd681fdb8e1edb47ea8cdc2ce072aa15960`, `dev`
`2ae7c2e412ecfb5875eff981f57a787cc6c5f70a`, Vercel
`dpl_Bf5uUYNn9iHhbSEKKzvP3YdnCELC`, `● Ready` `78.9s`, `sin1`, aliased to
`https://give.vn`, 14/14 live HTTP 200; rollback target Give v96
`dpl_5foYUtsPtDJLp3m9UicHEud9tQhC` / `eeb1417e`, `PR #1322`) — pure app-layer
& docs release delivering **Outlook border-button CTA hardening & concise
transactional email copy + Give v96 LIVE docs sync, public `Badge` `wrap` sweep
& legacy wrap cleanup, mobile `Badge` `wrap` sweep across organizer workspace
cards, browser-local Decree 13 PII guard on `/de-xuat-csr` & campaign report
form, and route-scoped A4 `@page` print CSS on admin audit/compliance/refund
dossiers & organizer campaign index**, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend:

- Give v97A — Outlook border-button CTA hardening, concise transactional email
  copy & Give v96 LIVE docs sync (`#1323` / `#1330`, `610488d6`): switches
  primary email CTAs in `apps/web/src/server/email/templates.ts` to
  Outlook-safe border buttons with dark-mode CSS, tightens transactional email
  copy while preserving unapproved-title safety and legal/warning contracts,
  and syncs `CHANGELOG.md` and `docs/Platform-Roadmap.md` with Give v96 LIVE.
- Give v97B — Public `Badge` `wrap` sweep & legacy wrap cleanup (`#1324` /
  `#1329`, `7f6aea19`): migrates long public badges across `/kiem-tra-sao-ke`,
  `/lien-he`, `/tao-poster-qr`, `/trai-nghiem`, `/trai-nghiem/[slug]`,
  `SponsorMatchCard`, and `SponsorMatchCalculator` onto `Badge` `wrap` and
  cleans up legacy manual wrap classes.
- Give v97C — Mobile `Badge` `wrap` sweep across organizer workspace cards
  (`#1325` / `#1332`, `2ae7c2e4`): applies `Badge` `wrap` across organizer
  cards (`CampaignLaunchKitPanel`, `CampaignReadinessCard`,
  `OrganizerAssistantCard`, `SmartReconcileQueue`, `UnmatchedWorkbenchCard`,
  `/quan-ly/chien-dich/[id]`, `ReceiptForgeryVerifier`, `UploadForm`,
  `TingeeLinkPanel`, and `CampaignPreflightAssistant`) so narrow mobile
  viewports never clip status pills.
- Give v97D — Browser-local Decree 13 PII guard on `/de-xuat-csr` & campaign
  report form (`#1326` / `#1328`, `eb2eaf14`): adds browser-local non-blocking
  Decree 13 PII warnings to `CsrProposalClient` (`/de-xuat-csr`) and
  `ReportCampaignForm` (`/chien-dich/[slug]`).
- Give v97E — Route-scoped A4 `@page` print CSS on admin
  audit/compliance/refund dossiers & organizer campaign index (`#1327` /
  `#1331`, `6f12046d`): adds static route-scoped A4 portrait `@page` print CSS
  and `print:hidden` chrome (zero edits to `globals.css`) across
  `/admin/audit`, `/admin/compliance`, `/admin/refunds/[id]`, and
  `/quan-ly/chien-dich`.

### Give v96 (2026-12-25)

Changes on `dev` since Give v95 (`7b23cdef`), promoted to Production via
`PR #1322` (`eeb1417ef24b1403294adf317b444716266399d0`, `dev`
`0858624160af6e9f0a4bd062ff55123915a6f1df`, Vercel
`dpl_5foYUtsPtDJLp3m9UicHEud9tQhC`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v95 `dpl_53BANeAfJUH1ED5yuLHEe15cwpfb`
/ `69c30b95`, `PR #1319`) — pure app-layer & docs release delivering
**modernized Give.vn branded table-based email shell across all 15
`EMAIL_KINDS` (`max-width: 560px`, forest-green `#047857` brand header &
contextual eyebrow tags, monospace `>= 16px` reference codes, mobile stacking &
dark-mode support with zero remote images/tracking pixels), concise scannable
`give_welcome` & `organizer_welcome` onboarding emails preserving Safe Mode vs
live Tingee `< 60 giây` bank copy, and Give v95 LIVE docs sync**, `0` new
database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Give v96A — Modernize Give.vn branded email shell, concise onboarding & Give
  v95 LIVE docs sync (`#1320` / `#1321`, `08586241`): upgrades all 15 outbox
  email templates in `apps/web/src/server/email/templates.ts` to the
  table-based Give.vn shell (`560px`, system sans/mono `>= 16px`, dark-mode
  `<meta>`/`@media (prefers-color-scheme:dark)`, zero remote assets), tightens
  `give_welcome` (3-column highlight strip) and `organizer_welcome` (numbered
  3-step guide + trust callout) while preserving Safe Mode (47 banks) vs live
  Tingee `< 60 giây` reconciliation copy, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` with Give v95 LIVE.

### Give v95 (2026-12-25)

Changes on `dev` since Give v94 (`d5d056c5`), promoted to Production via
`PR #1319` (`69c30b957cdfcaa9d5e81040d9b8a400c273f9e7`, `dev`
`7b23cdef7545fd1e0767ac015a7e1fffc3ca5231`, Vercel
`dpl_53BANeAfJUH1ED5yuLHEe15cwpfb`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v94 `dpl_5izzyfHzG1SAYCNSVqmWJgzkFAWN`
/ `74e36f4e`, `PR #1308`) — pure app-layer, security dependency & docs release
delivering **lockstep Next.js `16.5.3` security upgrade & Dependabot
`#1303`–`#1307`, `Badge` `sm` wrap polish + public hero badge wrap +
`OrganizerFeeComparison` VND `nowrap`, donor VietQR A4 `print:hidden` hygiene &
remaining 1-tap `GV…`/`XM…` `CopyButton` parity, Decree 13 PII guard on
`/du-toan`, `/tao-poster-qr` & campaign-editor secondary inputs, and
route-scoped A4 `@page` print CSS + `print:hidden` chrome on the final 3
organizer workbenches (`/quan-ly/tai-khoan`, `/quan-ly/sao-ke`,
`/quan-ly/chien-dich/[id]/chua-khop`)**, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend:

- Give v95A — Lockstep Next.js `16.5.3` security upgrade, Dependabot
  `#1303`–`#1307` & Give v94 LIVE docs sync (`#1309` / `#1314`, `fe175c6a`):
  upgrades `next` and `eslint-config-next` in lockstep to `16.5.3` plus
  Dependabot updates `#1303`–`#1307` and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` with Give v94 LIVE.
- Give v95B — `Badge` `sm` wrap polish, public hero badge wrap &
  `OrganizerFeeComparison` VND `nowrap` (`#1310` / `#1316`, `943eb60b`):
  refines wrapped `Badge` `sm` line-height/padding, applies `wrap` on public
  hero badges across `/de-xuat-csr`, `/doanh-nghiep`, `/don-vi-to-chuc`,
  `/du-toan`, `/gioi-thieu` and `VerificationCardModal`, and adds
  `whitespace-nowrap` on `OrganizerFeeComparison` VND amounts so numbers never
  break mid-figure.
- Give v95C — Donor VietQR A4 `print:hidden` hygiene & remaining 1-tap
  `GV…`/`XM…` `CopyButton` parity (`#1311` / `#1315`, `e71f8d9c`): adds
  `print:hidden` to interactive VietQR/tracking controls (`SaveQrButton`,
  `TrackingLinkButton`, `TransferDetails`) and adds 1-tap `<CopyButton>` parity
  on `AccountGovernanceCard`, `BackerSurveyBanner`, and
  `/chien-dich/[slug]/dong-hanh`.
- Give v95D — Decree 13 PII guard on `/du-toan`, `/tao-poster-qr` &
  campaign-editor secondary inputs (`#1312` / `#1318`, `7b23cdef`): extends
  browser-local non-blocking Decree 13 PII warnings to `/du-toan`
  (`BudgetPlannerClient`), `/tao-poster-qr` (`PosterStudioClient`), and
  campaign-editor secondary inputs (`GallerySection`, `RewardTiersSection`, and
  `/quan-ly/chien-dich/[id]/page.tsx`).
- Give v95E — Route-scoped A4 `@page` print CSS & `print:hidden` chrome on the
  final 3 organizer workbenches (`#1313` / `#1317`, `dc22c982`): adds static
  route-scoped A4 portrait `@page` print CSS (zero edits to `globals.css`) and
  `print:hidden` interactive chrome across `/quan-ly/tai-khoan`,
  `/quan-ly/sao-ke`, and `/quan-ly/chien-dich/[id]/chua-khop`.

### Give v94 (2026-12-25)

Changes on `dev` since Give v93 (`4bd863d5`), promoted to Production via
`PR #1308` (`74e36f4eb39ccbf28cb1f73d11c670d36452fcf4`, `dev`
`d5d056c5613468830347be3fe3428bdfcf8a170a`, Vercel
`dpl_5izzyfHzG1SAYCNSVqmWJgzkFAWN`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v93 `dpl_Gf27t3JyutwXpFKDjU6X5kiSQ5GE`
/ `f8736fd3`, `PR #1292`) — pure app-layer & docs release delivering **`Badge`
`wrap` prop & `/nghi-dinh-93` phone/tablet badge overflow fix, single-line CSR
KPI amounts & `/trai-nghiem/[slug]` sample deadline layout, `/quan-ly/dinh-ky`
printed omitted-history notice + trimmed `<RefCode>` & `BackerPledgesList`
`print:hidden` polish, reusable `PublicPiiGuardedInput` covering all 6
remaining campaign edit public `<input>` fields, and route-scoped A4 `@page`
print CSS + `print:hidden` controls on 4 organizer operational ledgers**, `0`
new database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Give v94A — `Badge` `wrap` prop & `/nghi-dinh-93` mobile/tablet badge
  overflow fix (`#1293` / `#1295`, `77370772`): adds backward-compatible
  `wrap?: boolean` (default `false`) to `Badge.tsx` plus a `DESIGN.md` Section
  6 note and applies `wrap` across all 5 long Decree 93 citation and score
  badges on `/nghi-dinh-93` (`Decree93ChecklistClient.tsx`,
  `nghi-dinh-93/page.tsx`) so mobile `320–430px` and tablet cards never clip or
  horizontally overflow.
- Give v94B — Single-line CSR KPI amounts & `/trai-nghiem/[slug]` sample
  deadline layout (`#1294` / `#1296`, `d409b682`): switches KPI grids on
  `/de-xuat-csr` and `/doanh-nghiep` to responsive 2→3 columns with full-width
  primary total tiles and responsive typography (`text-h2` → `sm/lg:text-figure`,
  synced with `doanh-nghiep/loading.tsx` and `public-money-boundaries.test.ts`),
  and gives `"Thời hạn"` its own full-width `whitespace-nowrap` row on
  `/trai-nghiem/[slug]` so amounts up to `1.000.000.000 ₫` and sample end dates
  never break mid-number.
- Give v94C — `/quan-ly/dinh-ky` printed omitted-history note, trimmed
  `<RefCode>` & `BackerPledgesList` `print:hidden` + Give v93 LIVE docs sync
  (`#1297` / `#1301`, `b1cf5534`): adds sibling `<details className="peer">` +
  `print:block print:peer-open:hidden` omitted-history print notice on
  `/quan-ly/dinh-ky`, aligns trimmed `<RefCode>` display & blank guards across
  `dinh-ky`, `SmartReconcileQueue`, and `BackerPledgesList` (plus explicit
  `print:hidden` on `<CopyButton>`), and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` with Give v93 LIVE.
- Give v94D — `PublicPiiGuardedInput` & 100% Decree 13 PII guard on remaining
  campaign edit public inputs (`#1298` / `#1300`, `b34292d9`): adds reusable
  browser-local non-blocking `PublicPiiGuardedInput` (`@/lib/pii-guard`,
  `role="status" aria-live="polite"`, zero `aria-invalid`, zero raw PII echo,
  locked/read-only suppression) and wires it onto all 6 remaining public
  `<input>` fields in `/quan-ly/chien-dich/[id]` (`title`, `beneficiary_name`,
  `beneficiary_relation`, milestone `title`/`description`, and reward tier
  `title`).
- Give v94E — Route-scoped A4 `@page` print CSS & `print:hidden` controls on 4
  organizer operational ledgers (`#1299` / `#1302`, `d5d056c5`): adds static
  route-scoped A4 portrait `@page` (`14mm 12mm 16mm 12mm`) print CSS (dark-on-
  white ink, repeating `thead`/`tfoot`, safe multi-page breaks, zero edits to
  `globals.css`) and `print:hidden` on interactive filters, forms, pagination,
  and `<CopyButton>` controls across `/quan-ly/chien-dich/[id]/giai-ngan`,
  `/quan-ly/chien-dich/[id]/nguoi-ung-ho`, `/quan-ly/chien-dich/[id]/giao-qua`,
  and `/quan-ly/sao-ke/[batchId]`.

### Give v93 (2026-12-25)

Changes on `dev` since Give v92 (`9de8e9ca`), promoted to Production via
`PR #1292` (`f8736fd3aa55dbcffc172cf0ecbf8cb2b54f637b`, `dev`
`4bd863d569b34d287229e450f64bca2be38459bd`, Vercel
`dpl_Gf27t3JyutwXpFKDjU6X5kiSQ5GE`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v92 `dpl_Bz3pzoe3HYom5w5RZvqTRDMBW6id`
/ `1d1a8e0e`, `PR #1281`) — pure app-layer & docs release delivering **masked
bank-account toast privacy (`CopyButton` `toastLabel`) & `/quan-ly/tai-khoan`
`min-h-11` polish, 1-tap `GV…` `CopyButton` on `SmartReconcileQueue`,
`/quan-ly/dinh-ky` current-month `GV…` `CopyButton` + route-scoped A4 `@page`
print parity, refund `GV…` `CopyButton` on `/giai-ngan` + `/quan-ly/ung-ho` A4
`@page` print CSS, 100% Decree 13 PII guard on Backer Survey secondary fields &
receipt `<RefCode>` trim parity, plus explicit `15_000` ms CI timeouts across
5,000-row cap tests**, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend:

- Give v93A — Masked bank-account toast privacy (`CopyButton` `toastLabel`),
  `/quan-ly/tai-khoan` `min-h-11` polish & Give v92 LIVE docs sync (`#1282` /
  `#1290`, `a1622e38`): adds optional `toastLabel` to `CopyButton` and
  `buildMaskedBankAccountToastLabel` (`****last4` for `>= 8` chars, bank name
  only for shorter vanity numbers) so full bank account numbers never enter the
  global root `<Toaster />` across success or error paths; adds explicit
  `min-h-11 print:hidden` on bank-account and verification-code copy buttons;
  and syncs `CHANGELOG.md` and `docs/Platform-Roadmap.md` with Give v92 LIVE.
- Give v93B — `SmartReconcileQueue` 1-tap `GV…` `CopyButton` & 5,000-row CI
  timeout hardening (`#1283` / `#1287`, `0b23c41f`): adds screen-only
  `min-h-11 px-3 text-sm print:hidden` `<CopyButton>` beside `<RefCode>` on
  `/quan-ly/chien-dich/[id]/chua-khop` (trimmed, blank-guarded, `min-w-0`,
  disambiguated accessible name) and adds an explicit `15_000` ms Vitest
  timeout on the 5,000-row cap test.
- Give v93C — `/quan-ly/dinh-ky` current-month `GV…` `CopyButton`, A4 `@page`
  print parity & 5,000-row CI timeout fix (`#1284` / `#1291`, `4bd863d5`): adds
  screen-only `<CopyButton>` in `CurrentMonthStatus`, `print:hidden` on
  `HistoryRow` & `UpcomingScheduleSection`, route-scoped static A4 portrait
  `@page` (`14mm 12mm 16mm 12mm`) print CSS inside `[data-monthly-plans-root]`
  (zero edits to `globals.css`), and an explicit `15_000` ms Vitest timeout on
  `dinh-ky/page.test.ts`.
- Give v93D — Refund `GV…` `CopyButton`, `/quan-ly/ung-ho` A4 print CSS &
  5,000-row test timeouts (`#1285` / `#1289`, `d57ecb24`): adds screen-only
  `<CopyButton>` beside refund `<RefCode>` in `Explanation` on
  `/quan-ly/chien-dich/[id]/giai-ngan`, route-scoped static A4 portrait `@page`
  print CSS inside `[data-backer-pledges-root]` on `/quan-ly/ung-ho` (zero
  edits to `globals.css`, multi-page split safe), and explicit `15_000` ms
  timeouts on `giai-ngan/page.test.ts` and `quan-ly/ung-ho/page.test.ts`.
- Give v93E — 100% Decree 13 PII guard on Backer Survey secondary fields &
  receipt `<RefCode>` trim parity (`#1286` / `#1288`, `fd173ad0`): extends
  browser-local non-blocking Decree 13 PII guard (`SurveyPiiWarning` +
  `detectTextPiiKinds`) in `SurveyBuilderForm.tsx` to cover `help_text`,
  non-choice `placeholder`, and choice `options`; harmonizes trimmed
  `<RefCode size="lg">` display parity on `/donations/[code]` and
  `/quan-ly/ung-ho/[code]`.

### Give v92 (2026-12-25)

Changes on `dev` since Give v91 (`40facf5e`), promoted to Production via
`PR #1281` (`1d1a8e0eccfa10a348954247470af2fe16a2644d`, `dev`
`9de8e9cadb6646cb96518035a74c74762a9b042d`, Vercel
`dpl_Bz3pzoe3HYom5w5RZvqTRDMBW6id`, `● Ready` `78.2s`, `sin1`, aliased to
`https://give.vn`; rollback target Give v91 `dpl_5XsRepN6z6bMbsSyhT44BbZcW65A`
/ `234b5b24`) — pure app-layer & docs release delivering **direct
`lib/pii-guard` imports + `/quan-ly/dong-gop` link encoding + tightened `84...`
phone threshold, 1-tap `min-h-11` bank account `CopyButton` on
`/quan-ly/tai-khoan` & multi-page A4 packing slips print CSS on
`/giao-qua/phieu-dong-goi`, route-scoped A4 `@page` print CSS & sidebar 1-tap
`GV…` `CopyButton` on receipt pages (`/donations/[code]` &
`/quan-ly/ung-ho/[code]`), Decree 13 PII guard on campaign title & Backer
Survey Builder, and route-scoped A4 `@page` print parity on public organizer
tools (`/de-xuat-csr`, `/du-toan`, `/nghi-dinh-93`)**, `0` new database
migrations, `0` new required environment variables, `$0` Vercel AI Gateway
spend:

- Give v92A — Direct `lib/pii-guard` imports, `/dong-gop` link encoding,
  `84...` phone threshold & Give v91 LIVE docs sync (`#1271` / `#1277`,
  `ad0eda6b`): switches `MarkdownEditorField`, `PublicProfileForm`,
  `FaqQuickAssist`, and `ImpactReportSection` to direct `@/lib/pii-guard`
  imports (preserving backward-compatible re-exports); harmonizes
  `encodeURIComponent(trimmedCode)` + blank guard on `/quan-ly/dong-gop` links;
  wraps `UpdateQuickAssist.test.ts` mount flush in `act(...)`; tightens
  `ROUND_VND_TRAILING_ZEROS` to `"000000"` so 4–5 trailing-zero `84...` phone
  numbers still warn while round multi-billion VND amounts stay exempt; and
  syncs `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v91 LIVE.
- Give v92B — 1-tap bank `CopyButton` & packing slips A4 print CSS (`#1272` /
  `#1280`, `9de8e9ca`): adds 1-tap `min-h-11` bank account `CopyButton` on
  `/quan-ly/tai-khoan` (`AccountLifecycleWorkbench` &
  `AccountReadinessChecklist`), plus route-scoped A4 `@page` print CSS,
  multi-page manifest split fix (`print:break-inside-auto`), and screen-only
  1-tap `GV…` `CopyButton` on `/quan-ly/chien-dich/[id]/giao-qua/phieu-dong-goi`.
- Give v92C — A4 `@page` print CSS & sidebar 1-tap `GV…` `CopyButton` on
  receipt pages (`#1273` / `#1276`, `65e7f3dc`): adds route-scoped A4 `@page`
  print CSS and screen-only (`min-h-11 print:hidden`) 1-tap `GV…` `CopyButton`
  in the sidebar on `/donations/[code]` and `/quan-ly/ung-ho/[code]`.
- Give v92D — Decree 13 PII guard on campaign title & Backer Survey Builder
  (`#1274` / `#1278`, `bf521849`): adds non-blocking browser-local Decree 13
  PII advisory to `/tao-chien-dich` campaign title (`StartCampaignForm.tsx`)
  and Backer Survey Builder (`SurveyBuilderForm.tsx`: title, intro via
  `PublicPiiGuardedTextarea`, and question labels).
- Give v92E — Route-scoped A4 `@page` print parity on public organizer tools
  (`#1275` / `#1279`, `d688a000`): adds route-scoped `DECREE_93_A4_PRINT_CSS`
  parity to `/de-xuat-csr`, `/du-toan`, and `/nghi-dinh-93`.

### Give v91 (2026-12-25)

Changes on `dev` since Give v90 (`06abb0ac`), promoted to Production via
`PR #1270` (`234b5b24d3fa055902ed8e89107a311ed58b79b8`, `dev`
`40facf5e56f220e8cbabe7edd6509b388ff2ad6c`, Vercel
`dpl_5XsRepN6z6bMbsSyhT44BbZcW65A`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v90 `dpl_HZvpmHdKgn6S2wwgU72A6zHuGSx1`
/ `df18e3c7`) — pure app-layer & docs release delivering **qualified Decree 93
Article 8(2) 90-day receiving-window guidance & statutory exceptions, shared
`lib/pii-guard.ts` extraction & `UpdateQuickAssist` hardening, 100% public
campaign authoring & Back pledge wish Decree 13 PII guard parity, `/quan-ly/dong-gop`
1-tap `CopyButton` + monthly receipt link + route-scoped A4 print styling, and
`/chua-khop` & `/quan-ly/sao-ke/[batchId]` 1-tap `CopyButton` + owner-scoped
supporter cross-check links**, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend:

- Decree 93 Article 8 receiving-window qualification (`#1252` / `#1259`,
  `8577aeeb`): qualifies Decree 93/2021/NĐ-CP Article 8(2) 90-day
  receiving-window guidance with both statutory exceptions (prior donor
  commitments + provincial-or-higher fundraising committee decision), separates
  campaign launch vs receiving-start timing and individual routes (Art. 17 &
  Ch. III Art. 22–24), keeps unspecified status neutral, and aligns Mẫu 1/2 and
  `#795` VietQR Poster Studio wording.
- Give v91A — `UpdateQuickAssist` polish, shared `apps/web/src/lib/pii-guard.ts`
  extraction & Give v90 LIVE docs sync (`#1260` / `#1269`, `40facf5e`): adds
  trim-normalized template comparison, always-mounted `aria-live="polite"`
  wrapper, debounced PII scan & `CSS.escape` selector hardening in
  `UpdateQuickAssist`; extracts shared pure `apps/web/src/lib/pii-guard.ts`
  with programmatic `MB` range guards & `EMAIL_REGEX` backtracking fix; aligns
  `nguoi-ung-ho` slug length parity; and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v90 LIVE.
- Give v91B — Browser-local Decree 13 PII guard on all remaining public
  campaign authoring textareas (`#1261` / `#1266`, `bc85e61b`): covers
  `summary`, `story` (via opt-in debounced `MarkdownEditorField` `piiGuard`
  prop), milestone `unlock_note`, and reward tier `description` with zero
  duplication on `UpdateFields`.
- Give v91C — Browser-local Decree 13 PII guard on Back pledge public wishes
  (`#1262` / `#1265`, `25853452`): adds live non-blocking PII advisory to
  `PledgeForm.tsx` public wish notes, reaching 100% wish-wall parity while
  keeping private shipping fields unguarded.
- Give v91D — 1-tap `CopyButton`, monthly receipt link & route-scoped A4 print
  styling on `/quan-ly/dong-gop` (`#1263` / `#1267`, `dd266967`): adds
  screen-only 1-tap `CopyButton` next to `GV…` codes, `"Xem biên nhận"` link
  for received monthly donations, and route-scoped A4 print CSS + annual QR
  dossier footer on `/quan-ly/dong-gop`.
- Give v91E — 1-tap `CopyButton` & fail-closed owner-scoped `"Xem người ủng hộ"`
  cross-check links on `/chua-khop` & `/quan-ly/sao-ke/[batchId]` (`#1264` /
  `#1268`, `8d733649`): adds 1-tap copy on bank `provider_tx_id` & suggested
  `GV…` codes plus owner-only supporter lookup links while preserving zero
  auto-matching, Decree 13 memo masking, and `#264` isolation.

### Give v90 (2026-12-24)

Changes on `dev` since Give v89 (`e931bfdd`), promoted to Production via
`PR #1258` (`df18e3c75f2d3f81e5077f303731c25f46cd6dd0`, `dev`
`06abb0ac4c1311bedc85403e3a69bf673d19bebd`, Vercel
`dpl_HZvpmHdKgn6S2wwgU72A6zHuGSx1`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v89 `dpl_8Eiju75KqvR4sKvbYvfGx1txP9g4`
/ `bd691e9a`) — pure app-layer & docs release delivering **tightened `MB` unit
PII & `give-disbursed` chip amount exemption, `UpdateQuickAssist` 1-tap starter
chips & permanent-update Decree 13 PII guard, reusable
`PublicPiiGuardedTextarea` across public comments & donor wishes, organizer
`CopyButton` & contextual statement/`/chua-khop` deep-links on `/nguoi-ung-ho`
& `/giao-qua`, and 100% SSR zero-JS A4 verification QR parity on Ambassador
Certificate & Annual Giving Dossier**, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend:

- Give v90A — Tighten `MB` PII horizontal-space regex, `give-disbursed` chip
  amount exemption & Give v89 LIVE docs sync (`#1247` / `#1253`, `6ebd2a77`):
  refines `MB` megabyte-unit lookbehind for horizontal whitespace/NBSP/decimals
  while preserving ordinal/date bank prefixes, exempts bare 9–12 digit VND
  amounts on `Tổng số tiền đã giải ngân` highlight rows in
  `ImpactReportSection`, and syncs `CHANGELOG.md` and `docs/Platform-Roadmap.md`
  to Give v89 LIVE.
- Give v90B — `UpdateQuickAssist` 1-tap starter chips & Decree 13 PII guard on
  permanent campaign updates (`#1248` / `#1255`, `35988537`): adds 4 one-tap
  plain-Vietnamese starter chips (`give` vs `back`), inline overwrite
  confirmation, and live browser-local Decree 13 PII warning on
  `/quan-ly/chien-dich/[id]` (`#updates`).
- Give v90C — Reusable `PublicPiiGuardedTextarea` on public comments & donor
  wishes (`#1249` / `#1256`, `6719f5ff`): adds browser-local Decree 13 PII
  advisory with preserved `aria-describedby` and native zero-JS submit parity on
  donor wishes, monthly wishes, and public campaign comments/replies/edits
  (`/chien-dich/[slug]`).
- Give v90D — 1-tap `CopyButton` on `GV…` codes & contextual statement /
  `/chua-khop` deep-links in organizer views (`#1250` / `#1257`, `06abb0ac`):
  adds 1-tap reference code copy and contextual `?filter=in` public statement /
  `/chua-khop` deep-links on `/quan-ly/chien-dich/[id]/nguoi-ung-ho` &
  `/quan-ly/chien-dich/[id]/giao-qua` (strictly gated on `isPublicStatus` +
  `#264` owner isolation).
- Give v90E — 100% SSR zero-JS A4 verification QR parity on Ambassador
  Certificate & Annual Giving Dossier (`#1251` / `#1254`, `47e47f47`): adds
  monochrome vector A4 verification QR cards (strictly public sanitized URLs
  only, zero `/quan-ly/*` or PII) and screen-only `CopyButton` on
  `/quan-ly/dai-su/chung-nhan` & `/quan-ly/dong-gop/bao-cao`.

### Give v89 (2026-12-24)

Changes on `dev` since Give v88 (`1919e7ca`), promoted to Production via
`PR #1246` (`bd691e9a6640c4a7b74ac08c2d3e6a14b2b6e9e4`, `dev`
`e931bfdd7bb12717be67ff8b59f52fe7a2e80c27`, Vercel
`dpl_8Eiju75KqvR4sKvbYvfGx1txP9g4`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v88 `dpl_4cueBZFBFSuou2tpTzX1u4gb7sUQ`
/ `47a6b523`) — pure app-layer & docs release delivering **spaced `100 MB`
megabyte-unit PII false-positive fix & FAQ ARIA group role, Closing Impact
Report Decree 13 PII guard & 1-tap starter highlight chips, dual SSR zero-JS A4
verification QR & 1-tap link copy on `/u/[handle]/report`, and 1-tap
`CopyButton` + confirmed-only `?q=` statement deep-link parity on
`/quan-ly/dinh-ky` & `/quan-ly/ung-ho`**, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend:

- Give v89A — MB unit PII false-positive fix, `FaqQuickAssist` ARIA group role
  & Give v88 LIVE docs sync (`#1236` / `#1244`, `4c9bc07e`): prevents
  false-positive Decree 13 `bank_account` warnings on spaced `100 MB` megabyte
  units in `DisbursementExplainAssist`, upgrades `FaqQuickAssist` interactive
  overwrite-confirm bar to `role="group"` with an accessible `aria-label`, and
  syncs `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v88 LIVE.
- Give v89B — Closing Impact Report Decree 13 PII guard & 1-tap starter
  highlight chips (`#1237` / `#1245`, `e931bfdd`): adds browser-local Decree 13
  PII advisory (reusing shared `detectTextPiiKinds`) and 4 one-tap
  plain-Vietnamese starter highlight chips per campaign type (`give` vs `back`)
  in `ImpactReportSection`.
- Give v89C — Dual SSR zero-JS A4 verification QR & 1-tap dossier link copy on
  `/u/[handle]/report` (`#1238` / `#1241`, `af7e0411`): adds monochrome vector
  A4 verification QR cards (`<VerificationQrCard>`, explicitly non-payment) and
  1-tap `CopyButton` on the public Organizer Transparency Dossier.
- Give v89D — 1-tap `Xem biên nhận`, `?q=` statement deep-link & `CopyButton`
  parity on `/quan-ly/dinh-ky` (`#1239` / `#1242`, `cc34fb74`): brings 1-tap
  reference code copy, plain-Vietnamese `Xem biên nhận` label, and
  confirmed-only `?q=` public statement deep-links to the Monthly Recurring
  Giving Hub.
- Give v89E — 1-tap `CopyButton`, `?q=` statement deep-link & all-or-nothing
  `<InfoTip>` parity on `/quan-ly/ung-ho` (`#1240` / `#1243`, `228142e3`): adds
  1-tap reference code copy, confirmed-only `?q=` public statement deep-links,
  and concise all-or-nothing `<InfoTip>` disclosure on the Backer Pledges Hub.

### Give v88 (2026-12-24)

Changes on `dev` since Give v87 (`e7dc0593`), promoted to Production via
`PR #1235` (`47a6b523247f355b4741c05519d484b0dbef4931`, `dev`
`1919e7ca5735e186b05cb37c69dd3a436d9ecc54`, Vercel
`dpl_4cueBZFBFSuou2tpTzX1u4gb7sUQ`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v87 `dpl_GNxuD4hur8a4nYj5LrTsmSnFTqBK`
/ `6282b7b7`) — pure app-layer & docs release delivering **bare bank-name PII
guard hardening, scannable A4 verification QR & 1-tap deep-links on verified
receipts, plain-Vietnamese annual giving dossier, 1-tap FAQ starter chips &
Decree 13 PII guard, and `/quan-ly` organizer profile hub upgrade**, `0` new
database migrations, `0` new required environment variables, `$0` Vercel AI
Gateway spend:

- Give v88A — Bare bank-name PII guard, pending chip copy & Give v87 LIVE docs
  sync (`#1224` / `#1230`, `eb5128b4`): hardens
  `BANK_QUALIFIED_ACCOUNT_PREFIX_RE` to flag bare bank-name prefixes
  (`Vietcombank`, `VCB`, `BIDV`, `MB Bank`, `VP Bank`, `ACB`, etc.) before
  9–12 digit currency-suffixed runs, renames the `status=pending` quick-filter
  chip on `/quan-ly/dong-gop` to `"Đang chờ xử lý"`, and syncs `CHANGELOG.md`
  and `docs/Platform-Roadmap.md` to Give v87 LIVE.
- Give v88B — Scannable A4 verification QR, `?q=` statement deep-link & 1-tap
  code copy on verified receipts (`#1225` / `#1229`, `edee2850` + `#1234`,
  `1919e7ca`): adds monochrome vector A4 verification QR (encoding the
  unfiltered public statement URL with explicit non-payment caption),
  screen-only `?q=` statement deep-link, and 1-tap `CopyButton` on
  `VerifiedReceiptCard` (`/donations/[code]`) and `VerifiedPledgeReceiptCard`
  (`/quan-ly/ung-ho/[code]`).
- Give v88C — Plain-Vietnamese annual giving dossier & 1-tap receipt / `?q=`
  statement deep-links (`#1226` / `#1231`, `e42cfca9`): removes raw SQL
  identifiers (`received_amount`, `pledge_balances`) from
  `/quan-ly/dong-gop/bao-cao` & `annual-giving-report.ts` and adds screen-only
  1-tap `Biên nhận` & `Đối chiếu` (`?q=GV…`) deep-links per confirmed row.
- Give v88D — FAQ 1-tap starter chips & browser-local Decree 13 PII guard
  (`#1227` / `#1233`, `31d3ee20` + `#1234`, `1919e7ca`): adds `FaqQuickAssist`
  with 4 one-tap plain-Vietnamese starter templates (`give` vs `back`), inline
  overwrite confirmation, and live browser-local Decree 13 PII advisory on
  campaign cockpit `FaqSection`.
- Give v88E — Organizer profile hub upgrade on `/quan-ly` (`#1228` / `#1232`,
  `59f75aa5` + `#1234`, `1919e7ca`): adds live `[data-public-profile-preview]`,
  1-tap `CopyButton` + `/u/<handle>/report` shortcut, status-aware verification
  callout, and shared Decree 13 bio PII guard.
- Give v88 pre-promo P1/P2 fixes (`#1234`, `1919e7ca`): unifies receipt
  verification QR URLs to the unfiltered public statement path and consolidates
  the shared Decree 13 PII detector (`detectTextPiiKinds`) across disbursement,
  FAQ, and organizer bio surfaces.

### Give v87 (2026-12-24)

Changes on `dev` since Give v86.1 (`1892aafc`), promoted to Production via
`PR #1223` (`6282b7b7c6c602f0979c632f30070912763d6f31`, `dev`
`e7dc05933bb632c622b096d748737f77d73a8081`, Vercel
`dpl_GNxuD4hur8a4nYj5LrTsmSnFTqBK`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v86.1 `dpl_AzUMJfcuyNDfBtYBa8qUBgqzWMqz`
/ `5edcc8f1`) — pure app-layer & docs release delivering **disbursement PII
guard false-positive fix for unlabeled `>=100M` VND amounts, `/quan-ly/dong-gop`
verified receipt link & quick-filter chips, public 9-bank statement export guide
on `/kiem-tra-sao-ke`, zero-PII scenario link & `.txt`/`.md` downloads on
`/de-xuat-csr`, and live 90-day Decree 93 window checker & Mẫu 1/Mẫu 2 `.txt`
downloads on `/nghi-dinh-93`**, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend:

- Give v87A — Disbursement PII currency fix & Give v86/v86.1 LIVE docs sync
  (`#1213` / `#1222`, `e7dc0593`): prevents false-positive Decree 13
  `bank_account` warnings on unlabeled `>=100M` VND currency amounts
  (`150000000 đ`, `150000000 VND`, `200000000 đồng`) in
  `DisbursementExplainAssist` while keeping labeled PII, bank-qualified
  accounts, and leading-zero CCCD/phones strictly flagged; syncs `CHANGELOG.md`
  and `docs/Platform-Roadmap.md` to Give v86 & v86.1 LIVE.
- Give v87B — `/quan-ly/dong-gop` verified receipt link, `?q=` statement
  deep-link & quick-filter chips (`#1214` / `#1218`, `ab0517b2`): adds 1-tap
  `Xem biên nhận` (`/donations/[code]`) for all confirmed donations, `?q=`
  public statement deep-links, and 0-query URL quick-filter chips.
- Give v87C — Public 9-bank statement export guide on `/kiem-tra-sao-ke`
  (`#1215` / `#1219`, `1a050632`): extracts shared 3-step
  `BankStatementExportGuide` and mounts it as a collapsible `<aside>` on
  `/kiem-tra-sao-ke` (`defaultOpen={false}`, `showTryCheckerLink={false}`).
- Give v87D — Zero-PII shareable scenario URL & `.txt`/`.md` downloads on
  `/de-xuat-csr` (`#1216` / `#1221`, `1514f796`): adds 1-click zero-PII
  `Sao chép link kịch bản` and browser-local UTF-8 BOM `.txt`/`.md` downloads.
- Give v87E — Live 90-day Decree 93 receiving-window checker & Mẫu 1/Mẫu 2
  `.txt` downloads on `/nghi-dinh-93` (`#1217` / `#1220`, `16f5ebed`): adds
  strict-calendar 90-day window validation and 1-click browser-local UTF-8 BOM
  `.txt` template downloads for Mẫu 1 (Điều 17) & Mẫu 2 (Điều 19).

### Give v86.1 (2026-12-24)

Legal & compliance hotfix on `dev` since Give v86 (`2279d7a4`), promoted to
Production via `PR #1212` (`5edcc8f17d23d7d8a2ae0386a07a3874efba5cd6`, `dev`
`1892aafc4eded8b34b42dd98d67a6f52976dcdef`, Vercel
`dpl_AzUMJfcuyNDfBtYBa8qUBgqzWMqz`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v86 `dpl_EMeLtz47FozcXtx9DFDYrRi7gxFr` /
`ae4b8cf7`) — pure app-layer hotfix with `0` new database migrations, `0` new
required environment variables, and `$0` Vercel AI Gateway spend:

- CSR CIT eligibility legal copy hotfix (`#1208` / `#1210`, `1892aafc`):
  removes outdated numerical 20% CIT tax-saving and after-tax CSR cost
  estimates (citing superseded `TT 96/2015/TT-BTC`) from `/doanh-nghiep` and
  `/de-xuat-csr` (including A4 preview/print), replacing them with the shared
  neutral `CitEligibilityNote` citing Law `67/2025/QH15` Art. 9, Decree
  `320/2025/NĐ-CP` Art. 9, and Circular `20/2026/TT-BTC` Art. 3, and advising
  confirmation with the sponsor's accountant or tax adviser.

### Give v86 (2026-12-24)

Changes on `dev` since Give v85 (`04c0f028`), promoted to Production via
`PR #1211` (`ae4b8cf7301355f9fad9b612b741001f4ada0b11`, `dev`
`2279d7a48286fcbff45684a2f3aef260d37e758f`, Vercel
`dpl_EMeLtz47FozcXtx9DFDYrRi7gxFr`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v85 `dpl_3b1ybbpjQtFqgtoYPguKHcaoceck` /
`c81d6576`) — pure app-layer & docs release delivering **`/tro-ly?role=...`
deep-linking, browser-local disbursement quick-fill chips & live Decree 13 PII
guard, homepage 3-role quick-path strip, `/u/[handle]` trust parity, and
1-click Excel/CSV export on `/du-toan`**, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend, `7,588/7,588`
Vitest tests across `637` files:

- Give v86A — Give v85 LIVE docs sync & `/tro-ly?role=donor|organizer|csr`
  deep-linking (`#1199` / `#1206`, `b6f60500`): syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v85 LIVE and adds closed-allowlist role
  pre-selection on `/tro-ly` (`0` extra DB queries, `$0` AI Gateway).
- Give v86B — Disbursement quick-fill chips & live Decree 13 PII guard
  (`#1200` / `#1209`, `2279d7a4`): adds `DisbursementExplainAssist` on
  `/quan-ly/chien-dich/[id]/giai-ngan` with 4 one-tap plain-Vietnamese starter
  templates (with overwrite confirmation) and a browser-local Decree 13 PII
  pre-submit warning for Vietnamese phones, 9/12-digit CCCD/CMND, bank
  accounts, and emails.
- Give v86C — Homepage 3-role quick-path strip (`#1201` / `#1205`, `064385c0`):
  adds a scannable Donor · Organizer · CSR 1:1 entry strip on `/` linking
  directly to `/doanh-nghiep`, `/de-xuat-csr`, `/kiem-tra-ai`, and
  `/kiem-tra-sao-ke` (`0` extra DB queries).
- Give v86D — `/u/[handle]` trust parity (`#1202` / `#1207`, `5ee92f1b`): adds
  fail-open live CSR 1:1 badges on active `give` campaigns, plain-Vietnamese
  `<InfoTip>` on `OrganizerTransparencyScorecard`, and flattened 1-tap sibling
  `<details>` share/embed disclosures.
- Give v86E — 1-click Excel/CSV export on `/du-toan` (`#1203` / `#1204`,
  `147146a6`): adds browser-local UTF-8 BOM, RFC-4180 formula-safe CSV export
  (`buildBudgetCsv`) with exact `BigInt` VND totals.

### Give v85 (2026-12-23)

Changes on `dev` since Give v84 (`fcafaf4d`), promoted to Production via
`PR #1198` (`c81d6576dae393b172b5ddf08f66fc9396d1cb98`, `dev`
`04c0f028594a8ec55581df1abc9409a75bc1cf92`, Vercel
`dpl_3b1ybbpjQtFqgtoYPguKHcaoceck`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v84 `dpl_FCiBxCt1sUxMQyKaMjRumru3vFkL` /
`d090b7ff`) — pure app-layer & docs release delivering **banking-app
plain-Vietnamese simplification on `/chien-dich/[slug]/sao-ke` & `MoneyTotals`,
mobile 3-tap donate ergonomics & compact `MobileActionBar` progress strip, live
`DraftCampaignCardPreview` on `/tao-chien-dich`, 1-click per-bank statement
export guide on `/quan-ly/sao-ke`, and Give v84 P2 polish & LIVE docs sync**,
`0` new database migrations, `0` new required environment variables, `$0` Vercel
AI Gateway spend, `7,565/7,565` Vitest tests across `636` files:

- Give v85A — Give v84 P2 polish & Give v84 LIVE docs sync (`#1188` / `#1193`,
  `e7ad0dc3`): propagates transient `getMoneyTotals` DB errors on
  `/embed/doi-ung/[slug]` instead of showing a false `"Đã kết thúc"` state,
  imports `UploadForm.tsx` strictly from `@/lib/statement-checker/core`, and
  syncs `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v84 LIVE.
- Give v85B — Banking-app plain-Vietnamese simplification on
  `/chien-dich/[slug]/sao-ke` & `MoneyTotals` (`#1189` / `#1196`, `04c0f028`):
  replaces multi-line statement walls with a compact 1-line intro + `<InfoTip>`,
  scannable 1-primary-line rows with print-safe `<details>` auto-expanding for
  A4 prints, preserves ledger-accurate `"Chưa giải trình"` for
  `explained = false`, and keeps `BigInt` / Decree 13/93 / `GV…` private lookup
  intact.
- Give v85C — Mobile 3-tap donate ergonomics & conversion polish
  (`/chien-dich/[slug]` & `DonateSheet`, `#1190` / `#1197`, `0a0dc10f`): adds a
  collapsible `Lời chúc` disclosure (auto-opening on prefill/error),
  `"Lấy mã VietQR chuyển khoản"` primary CTA with zero-fee reassurance, and a
  compact `tabular-nums` progress strip on `MobileActionBar`.
- Give v85D — Live `DraftCampaignCardPreview` on `/tao-chien-dich` (`#1191` /
  `#1195`, `a5691a55`): adds a live campaign card preview while drafting
  (sticky desktop right column, collapsible mobile `<details>` preview, zero
  `zod` imports in client components).
- Give v85E — 1-click per-bank statement export guide on `/quan-ly/sao-ke`
  (`#1192` / `#1194`, `c95c0eb4`): adds `BankStatementExportGuide` covering 9
  major Vietnamese mobile banking apps, auto-highlighting the organizer's linked
  bank BINs with `0` extra DB queries and a `/kiem-tra-sao-ke` dry-run link.

### Give v84 (2026-12-23)

Changes on `dev` since Give v83 (`47e1c9eb`), promoted to Production via
`PR #1187` (`d090b7ff77ee7bdb612ac94c425731282e00faab`, `dev`
`fcafaf4d6349cde14a6e33977e07ae2b12e6c75e`, Vercel
`dpl_FCiBxCt1sUxMQyKaMjRumru3vFkL`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v83 `dpl_38VQk6KLeBejNjMubodpy1WpyVh1` /
`3d6e03da`) — pure app-layer & docs release delivering **revived `/kiem-tra-ai`
proof image forgery check via DOSafe (`$0` AI), mobile-bank PDF statement
preview & RFC-4180 CSV bridge, Discovery 2.5 on `/chien-dich`, visual milestone
progress stepper & 1-tap push CTA, live CSR 1:1 embed badge
(`/embed/doi-ung/[slug]`) & CIT 20% estimator, Client Bundle Diet Wave 2, and
plain-Vietnamese banking-app UX on `/trai-nghiem/[slug]`**, `0` new database
migrations, `0` new required environment variables, `$0` Vercel AI Gateway
spend, `7,537/7,537` Vitest tests across `634` files:

- Give v84A — Revive `/kiem-tra-ai` proof image forgery check via DOSafe
  (`$0` AI) & `?q=` prefill (`#1172` / `#1181`, `0d886b97`): restores
  client-initiated proof screenshot forgery verification via DOSafe
  (`detect-doc-forgery`) at `$0` Vercel AI Gateway spend and supports `?q=`
  query prefill.
- Give v84B — Mobile bank PDF statement preview & RFC-4180 CSV bridge
  (`#1173` / `#1186`, `fcafaf4d`): adds 100% in-browser mobile-bank PDF
  statement parsing, `BigInt` running-balance & bank-mismatch verification, and
  formula-safe RFC-4180 CSV bridge submission on `/quan-ly/sao-ke`.
- Give v84C — Discovery 2.5 on `/chien-dich` (`#1174` / `#1180`, `3ce5f2b5`):
  adds upgraded discovery filtering and scannable campaign browsing on
  `/chien-dich`.
- Give v84D — Visual milestone progress stepper & 1-tap push CTA (`#1175` /
  `#1179`, `9cbf09f0`): adds visual milestone progress tracking and a 1-tap
  push CTA for campaign updates.
- Give v84E — Live CSR 1:1 embed badge (`/embed/doi-ung/[slug]`) & CIT 20%
  estimator (`#1176` / `#1182`, `f33794e6`): adds clickjacking-safe,
  strictly anonymous read-only CSR 1:1 embed cards at `/embed/doi-ung/[slug]`
  with exact `BigInt` settled vs pending accounting and a CIT 20% corporate tax
  deduction estimator.
- Give v84F — Client Bundle Diet Wave 2 & Give v83 LIVE docs sync (`#1177` /
  `#1185`, `8cc4f6c1`): splits heavy statement-checker samples/parsers out of
  the initial client bundle via `@/lib/statement-checker/core` and syncs
  `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v83 LIVE.
- Give v84G — Plain-Vietnamese banking-app UX on `/trai-nghiem/[slug]`
  (`#1183` / `#1184`, `8680c4c2`): upgrades `/trai-nghiem/[slug]` with
  scannable, plain-Vietnamese banking-app UX.
- Cross-repo DB handoff (`#1178` Step 1): `DOS/DOS.Me#3270`
  (`20270121090000_give_campaign_email_subscribers.sql`, `40/40` pgTAP) handed
  off to `DOS.Me` PO for Gatekeeper merge (Give v84 Production has `0` new DB
  dependencies).

### Give v83 (2026-12-23)

Changes on `dev` since Give v82 (`8ad21532`), promoted to Production via
`PR #1171` (`3d6e03da6f2f18943ef2c95d21920196c750615d`, `dev` `47e1c9eb`, Vercel
`dpl_38VQk6KLeBejNjMubodpy1WpyVh1`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v82 `dpl_6DDhXECeHTgsAkSeeN932qVzuFKh` /
`bb438d14`) — pure app-layer & docs release delivering **client JS bundle diet
Wave 1 (`-59.9%` raw / `-61.9%` gzip live on `/trai-nghiem/nuoc-sach-ban-may`)
plus v82 polish & docs sync**, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend, `7,461/7,461` Vitest tests
across `629` files:

- Give v83A — Split sample datasets out of client JS + v82 polish & docs sync
  (`#1168` / `#1170`, `47e1c9eb`): keeps static demo campaign payloads on the
  server (`-59.9%` raw / `-61.9%` gzip live on `/trai-nghiem/nuoc-sach-ban-may`),
  applies post-v82 polish, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v82 LIVE.

### Give v82 (2026-12-22)

Changes on `dev` since Give v81 (`5d09aa0d`), promoted to Production via
`PR #1169` (`bb438d146bafacf9e650459055be8af147f2bb1d`, Vercel
`dpl_6DDhXECeHTgsAkSeeN932qVzuFKh`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v81 `dpl_7Y9rWp1y8pXdu5TZfeGjfeRqcUqf` /
`07e78999`) — pure app-layer & docs release delivering **self-contained root
`global-error.tsx` Vietnamese fallback, modern security headers
(`Permissions-Policy` & `CSP frame-ancestors`), 11 donor money-path & public
portal `loading.tsx`/`error.tsx` resilience boundaries, and v81 `next/dynamic`
chunk resilience polish**, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend, `7,458/7,458` Vitest tests
across `628` files:

- Give v82A — Give v81 P2/P3 polish & Give v81 LIVE docs sync (`#1162` /
  `#1167`, `8ad21532`): adds local chunk error boundaries and `.catch()`
  preload guards on `AiCheckerClient`, `CampaignLaunchKitPanel`, and
  `LazyEvidenceAiMasker`, sources `/sao-ke` JSON-LD `dateModified` from
  verified `last_statement_at`, adds clipboard fallback on receipt
  `ShareButtons`, removes dead `buildDemoCollectionJsonLd`, and syncs
  `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v81 LIVE.
- Give v82B — Root `global-error.tsx` Vietnamese fallback & modern security
  headers (`#1163` / `#1165`, `1d2e463b`): adds a self-contained root App
  Router error boundary (zero PII/stack-trace leakage) plus global
  `Permissions-Policy`, `CSP frame-ancestors 'none'` (preserving `/embed/*`),
  and `/media/*` sandbox CSP headers in `apps/web/next.config.ts`.
- Give v82C — Donor money-path & public portal `loading.tsx`/`error.tsx`
  boundaries (`#1164` / `#1166`, `b07e4da5`): adds 11 semantic shimmer
  skeletons and fail-closed Vietnamese error boundaries across
  `/donations/[code]`, `/minh-bach`, `/doanh-nghiep`,
  `/chien-dich/[slug]/dong-hanh`, `/chien-dich/[slug]/doi-ung`, and
  `/chien-dich/[slug]/ap-phich`.

### Give v81 (2026-12-22)

Changes on `dev` since Give v80 (`5873c7c6`), promoted to Production via
`PR #1161` (`07e789999e5b550d15f07efe7554ec40d3d97b1e`, Vercel
`dpl_7Y9rWp1y8pXdu5TZfeGjfeRqcUqf`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v80 `dpl_73njZQErEY7djSLvJTkAb81BMnMf` /
`066a9264`) — pure app-layer & docs release delivering **100% sitemap SEO
JSON-LD coverage, Decree 13-safe viral share strips on verified receipts,
`/quan-ly/*` loading skeletons & nested error boundaries, and `next/dynamic`
code-splitting for Canvas 2D & embed islands**, `0` new database migrations,
`0` new required environment variables, `$0` Vercel AI Gateway spend,
`7,432/7,432` Vitest tests across `626` files:

- Give v81A — Give v80 P2/P3 polish, audit fixes (`#1137`, `#1138`) & Give v80
  LIVE docs sync (`#1151` / `#1160`, `5d09aa0d`): applies post-v80 polish and
  audit fixes (`#1137`, `#1138`) and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v80 LIVE.
- Give v81B — Decree 13-safe viral share strip on verified receipts (`#1152` /
  `#1156`, `6b4aaa35`): adds `ShareButtons` on verified `/donations/[code]` and
  `/quan-ly/ung-ho/[code]` receipts targeting the public campaign path with
  zero donor PII or receipt codes in share payloads.
- Give v81C — 100% sitemap SEO JSON-LD coverage (`#1153` / `#1159`, `60847988`):
  emits Decree 13-masked `safeJsonLd`-escaped structured data and
  `BreadcrumbList` JSON-LD across `/trai-nghiem/[slug]`,
  `/chien-dich/[slug]/sao-ke`, `/chien-dich/[slug]/bao-cao`, and
  `/u/[handle]/report`.
- Give v81D — `/quan-ly/*` loading skeletons and nested error boundaries
  (`#1154` / `#1157`, `961b40cf`): adds semantic `<Skeleton>` `loading.tsx` and
  fail-closed `error.tsx` boundaries across organizer and donor dashboard
  routes.
- Give v81E — lazy-load Canvas 2D & embed islands via `next/dynamic` (`#1155` /
  `#1158`, `1cf211d6`): splits `DisbursementEvidenceAiMasker`,
  `VerificationCardModal`, and `EmbedWidgetPanel` behind `ssr: false` dynamic
  imports with semantic skeleton fallbacks.

### Give v80 (2026-12-22)

Changes on `dev` since Give v79 (`d23efa9f`), promoted to Production via
`PR #1150` (`066a9264fdaa694256e7dbc64e60daf08c587c6e`, Vercel
`dpl_73njZQErEY7djSLvJTkAb81BMnMf`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v79 `dpl_Ac9U9ttjPiaaNLtB368Zz2kMNsiR` /
`6e213afe`) — pure app-layer & docs release completing **100% (15/15) `/admin/*`
UX modernization**, viral proof-sharing `ShareButtons`, 3 remaining OG images
plus `proxy.ts` exemption, route `loading.tsx`/`error.tsx` boundaries, and
`/chien-dich` JSON-LD, `0` new database migrations, `0` new required environment
variables, `$0` Vercel AI Gateway spend, `7,379/7,379` Vitest tests across
`624` files:

- Give v80A — Give v79 P3 polish & Give v79 LIVE docs sync (`#1140` / `#1146`,
  `6b675977`): adds v79A AST plain-language guard coverage, shared
  `formatPlainDisclaimerVi`, `doi-ung` OG symmetry, `group/technical-breakdown`,
  and syncs `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v79 LIVE.
- Give v80B — Admin Money-Reconciliation & Inbound Ops scannable 4-eyes triage
  UX (`#1141` / `#1147`, `ef54e9d6`): upgrades `/admin/unmatched`,
  `/admin/matches`, and `/admin/inbound` with scannable 4-eyes triage and
  progressive disclosures while preserving all money-safety invariants.
- Give v80C — Admin Governance, Compliance & RBAC scannable UX + `error.tsx`
  (`#1142` / `#1145`, `9c888a59`): upgrades `/admin/compliance`, `/admin/audit`,
  and `/admin/roles` with scannable filter/diff disclosures and fail-closed
  error boundaries.
- Give v80D — Admin AI Screening Workbench scannable triage UX (`#1143` /
  `#1148`, `5873c7c6`): upgrades `/admin/ai-screening` with collapsible 4-pillar
  diagnostics, DOSafe verdicts, AI audit & advanced lookup disclosures,
  completing 100% (15/15) `/admin/*` UX modernization.
- Give v80E — Viral proof-sharing `ShareButtons`, 3 OG images, `proxy.ts`
  exemption, route `loading.tsx`/`error.tsx` & `/chien-dich` JSON-LD (`#1144` /
  `#1149`, `ad83d1be`): adds `ShareButtons` and dynamic `1200×630` OG cards for
  `/u/[handle]/report`, `/chien-dich/[slug]/cap-nhat`, and `/tao-chien-dich`,
  exempts OG routes in `proxy.ts`, adds loading/error boundaries, and emits
  `/chien-dich` structured JSON-LD.

### Give v79 (2026-12-22)

Changes on `dev` since Give v78 (`321918fd`), promoted to Production via
`PR #1139` (`6e213afe004f4c906688db95ef939e5c0f3a3414`, Vercel
`dpl_Ac9U9ttjPiaaNLtB368Zz2kMNsiR`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v78 `dpl_CKV6yfySywmSEpGcPfgm8zjCmacU` /
`5e1ca341`) — pure app-layer & docs release delivering **plain-Vietnamese AI &
organizer copy, scannable 4-eyes triage across admin Trust & Safety and
money-risk queues, viral proof-sharing OG images, and high-traffic route loading
skeletons**, `0` new database migrations, `0` new required environment
variables, `$0` Vercel AI Gateway spend, `7,347/7,347` Vitest tests across
`618` files:

- Give v78 P3 polish & Give v78 LIVE docs sync (`#1127` / `#1132`, `2564f0bd`):
  tightens `/admin` & `/admin/statements` P3 polish, updates email tests,
  registers v78 surfaces in `plain-language-guard.test.ts`, and syncs
  `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v78 LIVE.
- Give v79A — plain-Vietnamese sweep for `/kiem-tra-ai`, `/tao-chien-dich` &
  organizer AI cards (`#1128` / `#1135`, `cc03ed15`): removes remaining vendor
  and technical jargon across `AiCheckerClient.tsx`, `kiem-tra-ai/page.tsx`,
  `checker-shared.ts`, `AiPrecheckCard.tsx`, and `OrganizerAssistantCard.tsx`.
- Give v79B — Admin Trust & Safety scannable 4-eyes triage UX on
  `/admin/reports*` & `/admin/evidence` (`#1129` / `#1134`, `03521cc3`): makes
  moderation and evidence queues scannable while preserving 100% of 4-eyes and
  RBAC guards.
- Give v79C — scannable 4-eyes triage UX on admin money-risk queues
  (`#1130` / `#1133`, `96c8cff6`): upgrades `/admin/payment-requests`,
  `/admin/refunds`, `/admin/account-swaps`, and `/admin/own-transfers` with
  calm scannable triage and collapsible secondary disclosures while preserving
  all money-safety and 4-eyes invariants.
- Give v79D — viral proof-sharing OG images & high-traffic route loading
  skeletons (`#1131` / `#1136`, `d23efa9f`): adds dynamic `1200×630` Open Graph
  proof cards for `/chien-dich/[slug]/sao-ke`, `/bao-cao`, `/doi-ung`, and
  `/trai-nghiem/[slug]`, plus shimmer loading skeletons for high-traffic public
  routes.

### Give v78 (2026-12-21)

Changes on `dev` since Give v77 (`b2ad8fbe`), promoted to Production via
`PR #1126` (`5e1ca34156f34d38c5ac6becc5e7223593635784`, Vercel
`dpl_CKV6yfySywmSEpGcPfgm8zjCmacU`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v77 `dpl_G2umxfr8v8fcx9BSFwkTjb5wK7pK` /
`bc9cc80c`) — pure app-layer & docs release delivering **branded scannable
outgoing emails, plain-language demo/footer/organizer AI copy, and scannable
4-eyes admin triage**, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend, `7,316/7,316` Vitest tests
across `613` files:

- Give v77 P2 polish & Give v77 LIVE docs sync (`#1116` / `#1122`, `cfd94bc1`):
  registers UX Waves 8A–8C in `plain-language-guard.test.ts`, tightens
  survey/packing-slip polish, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v77 LIVE.
- Give v78A — branded scannable outgoing emails & Safe-Mode bank copy
  (`#1117` / `#1124`, `2f19a5e1`): upgrades transactional and notification
  templates to Give forest green (`#047857`), hidden inbox preheaders, and
  tinted summary callout blocks, and wires runtime Safe-Mode bank copy into
  onboarding emails and `/admin/emails` read-only previews.
- Plain-language demo copy & `@container/card` organizer embed
  (`#1118` / `#1123`, `c421550e`): removes vendor/fintech jargon from
  `/trai-nghiem/[slug]` & `DemoShowcase.tsx` and upgrades the organizer embed
  card to responsive container queries.
- Plain-language sweep on `SiteFooter` and organizer AI assistants
  (`#1119` / `#1121`, `19bb2913`): removes remaining vendor jargon from
  `SiteFooter.tsx`, `sse-client.ts`, `CampaignPreflightAssistant.tsx`,
  `CampaignUpdateAssistant.tsx`, `ClosingImpactAssistant.tsx`, and
  `DisbursementEvidenceAiMasker.tsx`.
- Scannable 4-eyes triage and collapsible disclosures on `/admin/statements`
  and `/admin` (`#1120` / `#1125`, `321918fd`): keeps primary approve/import
  actions visible while collapsing secondary/destructive actions and
  `ReviewThreshold` editing into `<details>` disclosures, condenses empty
  auxiliary sections, and preserves 100% of 4-eyes `own` guards and RBAC checks.

### Give v77 (2026-12-21)

Changes on `dev` since Give v76 (`5441bb29`), promoted to Production via
`PR #1115` (`bc9cc80ca3ce5b6fc24918aaa097d79d17d849c0`, Vercel
`dpl_G2umxfr8v8fcx9BSFwkTjb5wK7pK`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v76 `dpl_7MbnKLQaTa8tSpA9gRcKbrk98f8Q` /
`208a9b7f`) — pure app-layer & docs release completing **100% of non-admin
user-facing UX polish across Waves 1–8**, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend, `7,300/7,300`
Vitest tests across `613` files:

- Give v76 P2 polish & Give v76 LIVE docs sync (`#1105` / `#1112`, `3fd0c2d8`):
  improves `/quan-ly/sao-ke/[batchId]` `BatchOutcomeCard` truncation honesty,
  bumps `/bao-mat` privacy policy to `v1.2` (`2026-12-22`), scopes `/minh-bach`
  auditor disclosure with `group/auditor`, registers UX Waves 7A–7C in
  `plain-language-guard.test.ts`, extracts mobile milestone helper on
  `/chien-dich/[slug]/cap-nhat`, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v76 LIVE.
- UX Wave 8A — plain-language Decree 93 campaign dossier & progressive export
  toolbar on `/chien-dich/[slug]/bao-cao` (`#1106` / `#1113`, `0017c34d`): 3
  primary everyday buttons + collapsible advanced export disclosure, 4-number
  screen summary strip, and 100% A4 print fidelity preserved.
- UX Wave 8B — 3-second impact summary & plain-Vietnamese polish on CSR 1:1
  certificate `/chien-dich/[slug]/doi-ung` (`#1107` / `#1110`, `f541c974`):
  BigInt accounting separation and honest `"Chứng nhận tạm tính"` preserved.
- UX Wave 8C — plain-Vietnamese organizer portfolio dossier & ambassador
  certificate on `/u/[handle]/report` and `/quan-ly/dai-su/chung-nhan`
  (`#1108` / `#1111`, `aba40525`): removes `max(0, ...)`, `(?ref=)`, `PII`, and
  `(Give)`/`(Back)` jargon, and upgrades tables to `<Table scrollHint>`.
- UX Wave 8D — 1-click survey templates & pre-print readiness strip for reward
  fulfillment on `/quan-ly/chien-dich/[id]/giao-qua/khao-sat` and
  `/quan-ly/chien-dich/[id]/giao-qua/phieu-dong-goi` (`#1109` / `#1114`,
  `b2ad8fbe`).

### Give v76 (2026-12-21)

Changes on `dev` since Give v75 (`9e0192d9`), promoted to Production via
`PR #1104` (`208a9b7fa1abb8339346c07952d2e42f1a3a9d74`, Vercel
`dpl_7MbnKLQaTa8tSpA9gRcKbrk98f8Q`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v75 `dpl_HtXwQwN7kM5azpPw39PyyTiPRK4Z` /
`07661fde`) — pure app-layer & docs release, `0` new database migrations, `0`
new required environment variables, `$0` Vercel AI Gateway spend, `7,285/7,285`
Vitest tests across `613` files:

- Give v75 P2 polish & Give v75 LIVE docs sync (`#1094` / `#1100`, `f7e470b7`):
  registers UX Wave 6A `/gioi-thieu` and `/lien-he` in
  `plain-language-guard.test.ts`, fixes `/quan-ly/chien-dich/[id]/nguoi-ung-ho`
  campaign-wide refund title & CTA fallback, makes `computeFulfillmentNextStep`
  filter-aware on `/giao-qua`, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v75 LIVE.
- UX Wave 7A — plain-Vietnamese scannable legal & privacy trust hub on
  `/bao-mat`, `/dieu-khoan`, and `/email/unsubscribe` (`#1095` / `#1103`,
  `5441bb29`).
- UX Wave 7B — plain-language Open Transparency Portal & progressive auditor
  disclosure on `/minh-bach` (`#1096` / `#1099`, `89447a28`).
- UX Wave 7C — mobile-first backer pledge flow, updates hub & printable poster
  polish on `/chien-dich/[slug]/dong-hanh`, `/cap-nhat`, and `/ap-phich`
  (`#1097` / `#1101`, `111bb5e2`).
- UX Wave 7D — action-first backer pledge detail, plain-language statement batch
  inspector & 1-tap annual report on `/quan-ly/ung-ho/[code]`,
  `/quan-ly/sao-ke/[batchId]`, and `/quan-ly/dong-gop/bao-cao` (`#1098` /
  `#1102`, `261314d4`).

### Give v75 (2026-12-21)

Changes on `dev` since Give v74 (`051fb331`), promoted to Production via
`PR #1093` (`07661fdeb34082b4f4e1bc23c0cea60055a27b2f`, Vercel
`dpl_HtXwQwN7kM5azpPw39PyyTiPRK4Z`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v74 `dpl_2Pq1pQTZiE17ePo1xAoivYctdz4p` /
`f1c26ebc`) — pure app-layer & docs release, `0` new database migrations, `0`
new required environment variables, `$0` Vercel AI Gateway spend, `7,262/7,262`
Vitest tests across `612` files:

- Give v74 P2 polish & Give v74 LIVE docs sync (`#1083` / `#1091`, `9e0192d9`):
  stabilizes `UnmatchedWorkbenchCard` `ActionForm` across dismiss/restore,
  registers UX Waves 5B/5C in `plain-language-guard.test.ts`, adds
  `NoticeDigestStrip` overflow `"Xem thêm"`, handles `unmatched-next-step`
  blocked+returned overlap and `gap-x-2 gap-y-4` chip spacing, and syncs
  `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v74 LIVE.
- UX Wave 6A — plain-Vietnamese & scannable trust hub on `/gioi-thieu` and
  `/lien-he` with 3-intent routing strip and `<InfoTip>` progressive disclosure
  (`#1084` / `#1088`, `810ef18c`).
- UX Wave 6B — donor monthly giving & backer pledges hub polish on
  `/quan-ly/dinh-ky`, `/quan-ly/ung-ho`, and `/plans/stop` (`#1085` / `#1090`,
  `fd0f354c`).
- UX Wave 6C — organizer supporters & backer fulfillment workbench polish on
  `/quan-ly/chien-dich/[id]/nguoi-ung-ho` and `/giao-qua` (`#1086` / `#1092`,
  `d69eb4fa`).
- UX Wave 6D — organizer profile hub, ambassador kit & co-organizer invite
  polish on `/quan-ly`, `/quan-ly/dai-su`, and `/invites/[token]` (`#1087` /
  `#1089`, `1b6df6c1`).

### Give v74 (2026-12-21)

Changes on `dev` since Give v73 (`5cf42fad`), promoted to Production via
`PR #1082` (`f1c26ebce3ac616b69a0f7915aa9ed78341951a9`, Vercel
`dpl_2Pq1pQTZiE17ePo1xAoivYctdz4p`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v73 `dpl_HApgEvRjV3tcZMq6Gxs5t2fpTLU6` /
`05813e34`) — pure app-layer & docs release, `0` new database migrations, `0`
new required environment variables, `$0` Vercel AI Gateway spend, `7,238/7,238`
Vitest tests across `611` files:

- Give v73 P2 polish & Give v73 LIVE docs sync (`#1072` / `#1077`, `fc929f02`):
  refines `disbursement-next-step.ts` truncation/count accuracy, expands the
  Wave 4A/4C plain-language AST guard, and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` to Give v73 LIVE.
- UX Wave 5A — guided unmatched reconciliation next-step card
  (`lib/unmatched-next-step.ts`) & progressive disclosure on
  `/quan-ly/chien-dich/[id]/chua-khop` (`#1073` / `#1081`, `051fb331`).
- UX Wave 5B — everyday-Vietnamese sweep & mobile tool-first polish for free
  organizer tools `/nghi-dinh-93`, `/du-toan`, and `/tao-poster-qr` (`#1074` /
  `#1079`, `6c7b6bba`).
- UX Wave 5C — campaign-first category discovery & mobile filter sheet
  (`CategoryFilterSheet`) on `/danh-muc` and `/danh-muc/[slug]` (`#1075` /
  `#1078`, `8cce21ce`).
- UX Wave 5D — mobile-first supporter inbox & watchlist declutter on
  `/quan-ly/thong-bao` and `/quan-ly/theo-doi` (`#1076` / `#1080`, `e849dd5b`).

### Give v73 (2026-12-21)

Changes on `dev` since Give v72 (`1cdbf85e`), promoted to Production via
`PR #1071` (`05813e34f5a224d046957a204580de1e8530e1a1`, Vercel
`dpl_HApgEvRjV3tcZMq6Gxs5t2fpTLU6` at
`https://give-5lue8wsox-metados.vercel.app`, `● Ready`, `sin1`, aliased to
`https://give.vn`; rollback target Give v72 `dpl_22JHWJKRNsomw7vz6UgZj1qd99PY` /
`50374cd9`) — pure app-layer & docs release, `0` new database migrations, `0`
new required environment variables, `$0` Vercel AI Gateway spend, `7,196/7,196`
Vitest tests across `609` files:

- Give v72 P2 polish & Give v72 LIVE docs sync (`#1061` / `#1066`, `81980964`):
  drops the `listMoneyTotals` `.catch` on `/doanh-nghiep` so transient totals
  errors fail closed instead of caching unfiltered open `give` campaigns
  (hoisting the cached loader to module level); pushes `.eq("campaign_id")`
  into the signed-in contributions lookup on `/chien-dich/[slug]/sao-ke` and
  right-anchors the `"Xuất & in sao kê"` dropdown panel on desktop; syncs
  `CHANGELOG.md` and `docs/Platform-Roadmap.md` to Give v72 LIVE.
- UX Wave 3E — plain-language sweep for shared child components
  (`StatementCheckerClient`, `PartnerFaqAccordion`, `StatementAiSummaryCard`,
  `csr-proposal`) & AST guard expansion (`#1062` / `#1067`, `25da7ffa`).
- UX Wave 4A — chat-first everyday-Vietnamese `/tro-ly` assistant with role
  tabs (`#1063` / `#1068`, `af9acacc`).
- UX Wave 4B — guided disbursement next-step card (`computeDisbursementNextStep`)
  & progressive-disclosure evidence flow on
  `/quan-ly/chien-dich/[id]/giai-ngan` (`#1064` / `#1069`, `d284a2fc`).
- UX Wave 4C — verified organizer directory filter sheet (`OrganizerFilterSheet`)
  on `/to-chuc` & campaign-first organizer profile on `/u/[handle]` (`#1065` /
  `#1070`, `5cf42fad`).

### Give v72 (2026-12-21)

Changes on `dev` since Give v71 (`b9336a67`), promoted to Production via
`PR #1060` (`50374cd9`, Vercel `dpl_22JHWJKRNsomw7vz6UgZj1qd99PY`; rollback
target Give v71 `dpl_Bf84Ui7xHNtZW5y3mD6hmk2s3CKL` / `4c146c65`) — pure
app-layer & docs release, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend, `7,168/7,168` Vitest
tests across `606` files:

- UX Wave 3A — mobile-first VietQR page, 3-step tracker & instant check
  (`#1049` / `#1054`, `39b5e647`).
- Give v71 Opus/Promo P2 polish & Give v71 LIVE docs sync (`#1048` / `#1055`,
  `b009d58c`): guards standalone uppercase `NGO` in
  `isExplicitOrganizationEntityName()` against Vietnamese personal-name
  markers and moves unaccented `tong hoi` to the 4+-token leading phrases so
  3-word personal names never reach the DOSafe `organization` lookup
  (Decree 13).
- UX Wave 3B — state-driven next-step card & progressive disclosure on
  `/quan-ly/chien-dich` and `/quan-ly/sao-ke` (`#1050` / `#1056`, `55c9627f`).
- UX Wave 3C — decluttered step-guided campaign editor with smart auto-open
  optional sections (`#1051` / `#1057`, `b6600c1c`).
- Growth & CSR Bridge — 1-click CSR 1:1 proposal from live give campaigns to
  `/de-xuat-csr` and open-give discovery on `/doanh-nghiep` (`#1053` /
  `#1058`, `469e504d`).
- UX Wave 3D — 3-second statement GV… lookup on `/chien-dich/[slug]/sao-ke`,
  "Xuất & in sao kê" export/print menu & site-wide plain-language AST guard
  (`#1052` / `#1059`, `1cdbf85e`).

### Give v71 (2026-12-21)

Changes on `dev` since Give v70 (`f23a2d86`, Speculation Rules served via HTTP
header `/api/speculation-rules` and Give v70 Opus/CodeRabbit P2 polish & v70
LIVE docs sync — pure app-layer & docs release, `0` new database migrations,
`0` new required environment variables, `$0` Vercel AI Gateway spend,
`7,126/7,126` Vitest tests across `606` files):

- Serve Speculation Rules via HTTP Header (`/api/speculation-rules`) (`#1045` /
  `#1046`, `b9336a67`): removes inline `<script type="speculationrules">` from
  `layout.tsx` (eliminating literal `/*` wildcards from HTML that Googlebot
  could scrape/crawl) and serves the ruleset out-of-band via the RFC 8941
  `Speculation-Rules: "/api/speculation-rules"` HTTP response header configured
  in `apps/web/next.config.ts` strictly on public HTML routes (excluding API,
  embed, authenticated/private/mutating routes, `_next`, metadata/OG endpoints,
  and raw CSV/JSON exports); adds static `GET /api/speculation-rules`
  (`dynamic = "force-static"`, `application/speculationrules+json; charset=utf-8`,
  `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, zero DB
  calls, zero `Set-Cookie`, exempt in `proxy.ts`).
- Give v70 Opus/CodeRabbit P2 Polish & Give v70 LIVE Docs Sync (`#1043` /
  `#1044`, `55179968`): hardens `isSafeEvidenceUrl()` against ASCII control
  chars, backslashes, and protocol-relative bypasses via WHATWG `URL` origin
  validation; deduplicates `dosafeDegraded` on client-safe `TrafficLightVerdict`
  and aligns `VerificationCard` badge/bar tones with `riskBadgeLabel`
  (`critical` → `danger`, `high` → `accent`); synchronizes `OrgVerificationCard`
  legal-name match badge live via `compareOrgLegalName()` on `declaredLegalName`
  edits; restores Decree-13-safe ad-hoc DOSafe `organization` lookup via
  `organizerNameSource` (`"user_input"` vs `"database"`) and
  `isExplicitOrganizationEntityName()` (blocking Vietnamese personal names,
  ALL-CAPS bank/CCCD formats, emails, and `.org` domain suffixes, with explicit
  `organizerNameSource: "database"` in `ai-precheck-action.ts`); and syncs
  `CHANGELOG.md` + `docs/Platform-Roadmap.md` to Give v70 LIVE.

### Give v70 (2026-12-21)

Changes on `dev` since Give v69 (`173ec557`, Decree 13 guard on DOSafe
`organization` lookups and Give v68+v69 Opus/Promo P2 polish & v69 LIVE docs
sync — pure app-layer & docs release, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend, `7,111/7,111`
Vitest tests across `605` files):

- Decree 13 Guard on DOSafe `organization` Lookups (`#1022` / `#1041`,
  `f23a2d86`): guards `buildDosafeTasks()` in `screening-engine.ts` by
  `organizerKind` so DB-backed `individual` and unknown-kind organizer names
  (including natural-person `legal_name`) are never transmitted to DOSafe's
  `organization` endpoint, prefers public `organizerName` for legal
  organizations and gates `organizerLegalName` fallback strictly on
  `verified` organizations, and frees the unused DOSafe call slot for external
  URL checks.
- Give v68+v69 Opus/Promo P2 Polish & Give v69 LIVE Docs Sync (`#1039` /
  `#1040`, `f0745421`): hardens `isSafeEvidenceUrl()` in
  `AiCheckerClient.tsx` against protocol-relative `//` and `/\` URLs; extracts
  pure client-safe `classifyTrafficLightVerdict()` to
  `lib/ai-screening/traffic-light.ts` and aligns `verification-card.ts` +
  `VerificationCardModal.tsx` so insufficient/unverified/degraded (`neutral`)
  checks render calm neutral grey `"Chưa đủ dữ liệu để kết luận"` instead of
  green `"Rủi ro thấp"`; replaces hardcoded `"1:1"` in `CampaignPage` Funding
  Box sponsor-match pill with `formatSponsorMatchRatio()`; defaults
  `canModerate = false` (fail-closed) in `AccountGovernanceCard.tsx` and
  `AdminAccountsWorkbench.tsx`; aborts in-flight MST lookups (`taxSeqRef` +
  `AbortController`) and clears stale `taxResult` on MST edits in
  `OrgVerificationCard.tsx`; and syncs `CHANGELOG.md` +
  `docs/Platform-Roadmap.md` through Give v68/v69 LIVE.

### Give v69 (2026-12-20)

Changes on `dev` since Give v68 (`b7e15747`, complete 6-wave Non-Tech UX
Overhaul across `/admin`, `/`, `/chien-dich`, `/tao-chien-dich`,
`/quan-ly/tai-khoan`, `/trai-nghiem/[slug]`, and `/kiem-tra-ai` — pure
app-layer release, `0` new database migrations, `0` new required environment
variables, `$0` Vercel AI Gateway spend, `7,102/7,102` Vitest tests across
`605` files):

- UX Wave 2C — Zalo-Style 1-Box Smart AI Checker & Accessible Traffic-Light
  Verdict on `/kiem-tra-ai` (`#1034` / `#1036`, `173ec557`): strips hero
  clutter; replaces the 3-tab / 9-input layout with 1 smart input bar +
  mobile-friendly `Chọn ảnh` button, live detection echo (`detectSmartCheckerInput`),
  and a conditional bank selector shown only for bare bank account numbers; adds
  `classifyTrafficLightVerdict()` enforcing neutral grey
  (`"Chưa đủ dữ liệu để kết luận"`) for insufficient, unverified, or degraded
  checks (never false green), top 3 plain-Vietnamese reasons free of internal
  jargon, and a collapsed `<details>` 4-pillar breakdown.
- UX Wave 2A — 3-Tap Donate Sheet, Minimal Funding Box & 4-Tab Demo (`#1032` /
  `#1037`, `c3aa681d`): trims the Funding Box on `/chien-dich/[slug]` to
  `Ủng hộ`, unified `CampaignShareSheet`, and quiet `Theo dõi` (moving
  `ReportCampaign` to the Story footer); adds in-place `DonateSheet`
  (`[1 lần | Hằng tháng]`) preserving zero-JS `#ung-ho` fallback and portal
  amount prefill; keeps SSR `Câu chuyện → Sao kê tóm tắt → Cập nhật` with
  `<= 4` sticky `TabNav` anchors and print-safe `<CampaignDisclosure>` for
  secondary sections; and streamlines `/trai-nghiem/[slug]` to 4 clean tabs.
- UX Wave 2B — State-Driven Next-Step Card & Progressive Complexity on
  `/quan-ly/tai-khoan` (`#1033` / `#1035`, `cf3efef7`): hides KPI strips,
  3-row filters, header CSV export, and empty swap history at `<= 2` accounts
  (reachable via `<details>` `"Quản lý nâng cao"`), surfaces 1 state-driven
  `"Bước tiếp theo"` card at top (or the add-account form at `0` accounts),
  and removes `(Tingee)` / `47 ngân hàng NAPAS` jargon.
- UX Wave 1B — Plain-Vietnamese Copy Sweep, Shared `<TrustLine>`, Cleaner
  Home/Header/Cards & AST Jargon Guard (`#1027` / `#1030`, `183df15a`): adds
  shared `<TrustLine>` (`"Tiền vào thẳng tài khoản người nhận · Ai cũng xem được sao kê"`),
  cleans Homepage hero/strips (`2` strips), `FeaturedReceipt` &
  `SampleFeaturedReceipt`, caps `CampaignCard` at max `2` badges, renames
  mobile `"Đăng nhập bằng DOS.Me"` → `"Đăng nhập"` with donor-first account
  menu, and adds TypeScript AST-based `plain-language-guard.test.ts`.
- UX Wave 1A — Declutter `/admin/accounts`, Role-Gated Blocker Link &
  3-Cluster `/admin` Sidebar (`#1026` / `#1031`, `96ece838`): groups all 17
  `/admin` links into 3 headed clusters (`Cần duyệt ngay`,
  `Tài khoản & Dòng tiền`, `Công cụ & Hệ thống`) dimming zero-count queues
  while preserving URLs & RBAC; removes the 92-word intro wall & 4 duplicate
  KPI boxes on `/admin/accounts`, collapses Search/Kind/Sort at `<= 5` items,
  adds a 3-check visual strip (`✓ 10.000 ₫ · ✓ Mã · ✓ Khớp tên`), collapses
  Verify/Reject forms into `<details>`, adds role-gated 1-click
  `/admin#organizers` blocker CTA, and hides raw LLM model IDs on
  `/admin/ai-screening`.
- UX Wave 1C — Focused `/tao-chien-dich` Step 1 & Single `account_kind`
  Checkbox (`#1028` / `#1029`, `340b6323`): harmonizes `"0% giữ hộ tiền"` &
  `"Dự án sáng tạo"`, moves `SupportToolsBar` to a quiet footer, removes
  Step-1 preflight & VA/NAPAS walls, and replaces the 2 `account_kind` radios
  on `/quan-ly/tai-khoan` with 1 plain optional checkbox defaulting unchecked
  to `"standard"`.

### Give v68 (2026-12-20)

Changes on `dev` since Give v67 (`3acfc86a`, MST tax-ID auto-fill on
`/tao-chien-dich`, 3-Layer Organization Verification workbench on
`/admin/ai-screening` Tab 2, and Give v67 Opus P2 polish & v67 LIVE docs sync
— pure app-layer & docs release, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend, `7,070/7,070` Vitest
tests across `599` files; companion DB schema prerequisites `DOS/DOS.Me#3119`
/ `PR #3121` and `DOS/DOS.Me#3124` / `PR #3127` `b99e81d5` merged on
`DOS/DOS.Me` `dev` for Beta only):

- 3-Layer Organization Verification Workbench on `/admin/ai-screening` Tab 2
  (`#1021` / `#1024`, `b7e15747`): adds staff-gated
  `POST /api/admin/org-verification/check` (Layer 1 VietQR MST + Layer 2A DNS
  TXT token generator & verifier) and
  `POST /api/admin/org-verification/verify-license` (Layer 2B DOSafe
  GPKD/QĐTL forgery check, bounded `4 MB + 64 KiB` multipart read, magic-byte
  validation, fixed `business-license.${ext}` outbound filename, `$0` AI
  Gateway spend), strictly enforcing caller-RLS
  `dbAs(accessToken).rpc("is_admin")` (zero `dbService()`), and mounts
  `OrgVerificationCard.tsx` inside `/admin/ai-screening` Tab 2 (`7,070/7,070`
  Vitest tests across `599` files).
- MST Tax-ID Auto-Fill on `/tao-chien-dich` &
  `POST /api/me/org-verification/tax-lookup` (`#1020` / `#1023`, `8c756d5f`):
  adds stateless authenticated Layer 1 VietQR MST lookup API (CSRF `403`,
  session `401`, bounded `4 KiB` JSON, PostgREST JWT check before durable
  per-user HMAC rate limit `429`/`503`, `Cache-Control: no-store`, Vercel
  Custom Metrics) and optional `"Tra cứu mã số thuế (MST)"` helper panel in
  `OrganizerProfileForm` when `Tổ chức` is selected, with live
  `compareOrgLegalName()` badge, one-click legal-name fill, fail-open
  Vietnamese notices, and full zero-JS progressive enhancement.
- Give v67 Opus P2 Polish & Give v67 LIVE Docs Sync (`#1018` / `#1019`,
  `ecb3fe0e`): aligns `dosafeVerdictBadgeTone()` /
  `formatDosafeVerdictLabelVi()` for `40 <= riskScore < 75`, adds linear
  `O(n)` `areOverlappingTokensInOrder()` in `compareOrgLegalName()`, hardens
  outbound DOSafe license filename to `business-license.${ext}`, registers
  `lib/org-verification.ts` in `client-boundary.test.ts`, and syncs
  `CHANGELOG.md` & `docs/Platform-Roadmap.md` through Give v67 LIVE (`PR #1017`,
  `034c3fb5`).

### Give v67 (2026-12-20)

Changes on `dev` since Give v66 (`e3e46019`, honest Vietnamese DOSafe entity
labels & noisy free-text org filter, 3-Layer Organization Verification engines,
adoption of `DOS/DOS.Me#3084` self-serve PR gatekeeper & `#3083` pgTAP
auto-discovery workflow, and Give v66 LIVE docs sync — pure app-layer & docs
release, `0` new database migrations, `0` new required environment variables,
`$0` Vercel AI Gateway spend, `7,007/7,007` Vitest tests across `594` files):

- 3-Layer Organization Verification Engines (`#1013` / `#1016`, `3acfc86a`):
  adds pure client-safe `apps/web/src/lib/org-verification.ts` (Vietnamese
  10/13-digit MST & public FQDN normalizers blocking IPv4, hex-IPv4, IPv6,
  `localhost`, and internal TLDs; linear `O(n)` Vietnamese legal-name
  comparator `compareOrgLegalName()`; Zod schemas & license verification report
  builder `buildOrgLicenseVerificationReport()`) and `"server-only"` engines
  under `apps/web/src/server/org-verification/`: Layer 1 VietQR MST lookup
  (`tax-lookup.ts`, SSRF-locked, `redirect: "error"`, 6s timeout, `<= 64 KiB`
  bounded read), Layer 2A DNS TXT domain verifier (`domain-dns.ts`, CSPRNG
  `give-verify-<32-hex>`, `timingSafeEqual`, clean timer cleanup), and Layer 2B
  DOSafe GPKD/QĐTL forgery verifier (`license-verifier.ts`, `$0` AI Gateway
  spend, JPEG/PNG/WebP `<= 4 MB` magic-byte check before outbound request),
  backed by comprehensive unit tests (`org-verification.test.ts`,
  `tax-lookup.test.ts`, `domain-dns.test.ts`, `license-verifier.test.ts`;
  `7,007/7,007` Vitest tests across `594` files).
- Give v66 LIVE Docs Sync (`#1014` / `#1015`, `7d1788dd`): syncs `CHANGELOG.md`
  and `docs/Platform-Roadmap.md` through Give v66 (`PR #1008`, `8c883cd2`,
  Vercel `dpl_J6BNx4HcVPZP7FU3SmgEbkcSRHq8`) LIVE on Production
  (`https://give.vn`) and `#793` closed `done:`.
- Adopt `DOS/DOS.Me#3084` Self-Serve Gatekeeper & `#3083` Auto-Discovered pgTAP
  Workflow (`#1010` / `#1012`, `751599f8`): updates `AGENTS.md` and
  `docs/product-owner-config.md` (`check-config.mjs` valid) so `DOS/Give`
  agents can author and open product-scoped `give.*` migration PRs directly
  into `DOS/DOS.Me` `dev` with zero shared CI workflow edits while keeping
  `DOS.Me Product Owner` as sole DB & Security Gatekeeper merger and sole
  `DOS/DOS.Me` `dev -> main` Production promoter.
- Honest Vietnamese DOSafe Entity Labels & Noisy Free-Text Org Filter (`#1009`
  / `#1011`, `d92ee75e`): replaces the misleading green `safe` DOSafe badge on
  `/admin/ai-screening` and `/kiem-tra-ai` with neutral Vietnamese
  `Chưa thấy cảnh báo` (`dosafeVerdictBadgeTone()`,
  `formatDosafeVerdictLabelVi()`, `formatDosafeEntityTypeVi()`,
  `DOSAFE_ORGANIZATION_VERDICT_NOTE_VI` in
  `apps/web/src/lib/ai-screening/types.ts`), localizes all 8 DOSafe entity
  types, adds explicit MST/license caveat notes on `organization` verdicts,
  adds neutral `"info"` `SignalSeverity` for unverified `organization`
  profiles (and renders it accurately in `AiScreeningWorkbench`,
  `AiCheckerClient`, `AiPrecheckCard`, and `CampaignPreflightAssistant`), and
  skips noisy short/acronym free-text org lookups via
  `isScreenableFreeTextOrgName()` in `screening-engine.ts`.

### Give v66 (2026-12-20)

Changes on `dev` since Give v65 (`234643bd`, Vietnamese `/quan-ly/*`
localization of all 35 addressable `/me/*` dashboard routes with Edge HTTP `308`
permanent redirects, draft Decree 93/2021 replacement legal watch memo &
`docs/Give-Technical-Design.md` Section 9 cross-references, and Give v65 LIVE
docs sync — pure app-layer & docs release, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend, `6,968/6,968`
Vitest tests across `590` files):

- Vietnamese `/quan-ly/*` Dashboard Route Localization & Edge HTTP `308`
  Permanent Redirects (`#1006` / `#1007`, `e3e46019`): migrates all 35
  addressable `/me/*` organizer & supporter dashboard pages and export routes
  (46 files via `git mv`) to canonical Vietnamese `/quan-ly/*` paths
  (`/quan-ly`, `/quan-ly/tai-khoan`, `/quan-ly/chien-dich`,
  `/quan-ly/chien-dich/[id]` + nested `giai-ngan`, `giao-qua`,
  `giao-qua/phieu-dong-goi`, `giao-qua/khao-sat`, `nguoi-ung-ho`, `chua-khop`,
  `phan-tich/export`, `/quan-ly/sao-ke`, `/quan-ly/sao-ke/[batchId]`,
  `/quan-ly/dong-gop`, `/quan-ly/dong-gop/bao-cao`, `/quan-ly/ung-ho`,
  `/quan-ly/ung-ho/[code]`, `/quan-ly/dinh-ky`, `/quan-ly/theo-doi`,
  `/quan-ly/thong-bao`, `/quan-ly/dai-su`, `/quan-ly/dai-su/chung-nhan`, plus
  all `/export` endpoints); adds zero-import, prototype-safe, closed-allowlist
  `apps/web/src/lib/dashboard-routes.ts` and Edge `GET`/`HEAD`-only HTTP
  `308 Permanent Redirect` in `apps/web/src/proxy.ts` before OIDC cookie refresh
  (zero `Set-Cookie`, preserves query strings such as `?tingee=returned`, leaves
  `/api/me/*` and `POST` Server Actions completely untouched); updates
  `robots.ts` (disallows both `/quan-ly` and `/me`), `safeReturnPath()`,
  `buildTingeeReturnUrl()` (`/quan-ly/tai-khoan?tingee=returned`),
  `GA_SUPPRESSED_PATH_PREFIXES`, `SpeculationRules`, `/bao-mat`, `SiteHeader`,
  `SiteFooter`, `MePage`, `email/templates.ts`, and all internal
  links/`revalidatePath` calls; and adds comprehensive Vitest coverage
  (`dashboard-routes.test.ts` and `proxy.test.ts` 308 suites; `6,968/6,968`
  Vitest tests across `590` files).
- Draft Decree 93/2021 Replacement Legal Watch Memo (`#1002` / `#1005`,
  `74aeaa13`, Refs `#794`): adds `docs/research/decree-93-replacement-watch.md`
  tracking the Ministry of Finance's draft decree replacing Decree 93/2021/NĐ-CP
  (explicitly recorded as unissued/draft as of `2026-12-20` with a strict
  zero-app-code-change guardrail until formally signed and promulgated,
  plain-Vietnamese executive summary, 6-area comparison matrix, reproducible
  132-file codebase audit inventory, P2 fee prohibition mapping, and 10 numbered
  legal counsel questions) and adds Section 9 (`P2` and `P4`) cross-references
  in `docs/Give-Technical-Design.md`.
- Give v65 LIVE Docs Sync (`#1003` / `#1004`, `5c09bf71`): syncs `CHANGELOG.md`
  and `docs/Platform-Roadmap.md` through Give v65 (`PR #1001`, `3f430866`,
  Vercel `dpl_73D9zVQFLXyuVV5QJek5Gy8WyE8G`) LIVE on Production
  (`https://give.vn`).

### Give v65 (2026-12-20)

Changes on `dev` since Give v64 (`f669ef73`, Edge HTTP `308` permanent redirect
for legacy `/trai-nghiem?du-an=` URLs with zero `Set-Cookie`, recent-window Top
Supporters labeling in `FundingRailSupporters.tsx`, DOSafe
`referenceCodeMatches()` boundary hardening & explicit `"timeout"` service
status with degraded-state + pre-upstream rate-limit coverage, and Give v64 LIVE
docs sync — pure app-layer & docs release, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend, `6,920/6,920`
Vitest tests across `589` files):

- Tighten DOSafe Reference-Code Boundary Matching & Explicit `"timeout"` /
  Degraded-State Coverage (`#997` / `#1000`, `234643bd`, Refs `#985`): replaces
  loose one-directional `startsWith` in `evaluateReceiptValidity()`
  (`apps/web/src/lib/dosafe-doc-forgery.ts`) with exported linear `O(n)`
  `referenceCodeMatches()` preventing adjacent-code prefix collisions (`GV123`
  vs `GV1234`, `GV2026` vs `GV20261`, `GV2026ABCD` vs
  `GV2026ABCD2`/`GV2026ABCDA`) while supporting exact, separator-delimited, and
  concatenated Vietnamese bank memos (`GV2026ABCDUNGHO`); adds explicit
  `"timeout"` service status (`DOSAFE_DOC_FORGERY_SERVICE_STATUSES` and
  dedicated Vietnamese guidance in `apps/web/src/lib/dosafe-doc-forgery.ts`,
  plus `DosafeDocForgeryCallResult` and `isDosafeTimeoutError()` handling HTTP
  `408`/`504`, `TimeoutError`, and `timeoutSignal.aborted` while keeping caller
  `AbortSignal` aborts as `"unavailable"` in
  `apps/web/src/server/ai-screening/dosafe-client.ts`); documents the
  fail-closed pre-upstream rate-limit invariant in
  `apps/web/src/app/api/me/statements/verify-receipt/route.ts`; and expands
  Vitest coverage across `dosafe-doc-forgery.test.ts`, `dosafe-client.test.ts`,
  and `verify-receipt/route.test.ts` for `"unavailable"`, `"timeout"`, and
  `"rate_limited"` degraded responses (HTTP `200`, `Cache-Control: no-store`,
  clean Vietnamese guidance, zero PII leakage, and pre-upstream rate-limit
  consumption; `6,920/6,920` Vitest tests across `589` files).
- Edge HTTP `308` Redirect for Legacy `/trai-nghiem?du-an=` URLs & Recent-Window
  Top Supporters Labels (`#996` / `#999`, `02cb75d0`): extracts lightweight
  zero-import, prototype-safe slug catalog
  `apps/web/src/lib/demo-campaign-slugs.ts` (`DEMO_CAMPAIGN_SLUGS`,
  `LEGACY_DEMO_SLUG_ALIASES`, `resolveDemoCampaignSlug()`, `demoCampaignHref()`,
  re-exported by `demo-campaign.ts`); adds early-return Edge HTTP `308`
  Permanent Redirect in `apps/web/src/proxy.ts` for
  `/trai-nghiem?du-an=<slug-or-alias>` (and `/trai-nghiem/?du-an=...`) before
  OIDC cookie refresh so bots and browsers receive a true HTTP `308` with zero
  `Set-Cookie` (passing bare `/trai-nghiem` and unknown slugs through to
  `page.tsx`); clarifies right-rail Top Supporters copy in
  `apps/web/src/components/campaign/FundingRailSupporters.tsx` to
  `Lớn nhất gần đây` / `Top ủng hộ gần đây` ("Xếp hạng theo các lượt ủng hộ đối
  soát gần đây trên sao kê công khai.") so high-volume campaigns accurately
  reflect the recent public statement window; and adds unit tests in
  `proxy.test.ts`, `demo-campaign.test.ts`, and
  `FundingRailSupporters.test.ts`.
- Give v64 LIVE Docs Sync (`#995` / `#998`, `ba1de31e`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` through Give
  v64 (`PR #994`, `5ed8e7f6`, Vercel `dpl_BfVmZMUvhmj6MvrwzqaUP3smynYC`) LIVE on
  Production (`https://give.vn`).

### Give v64 (2026-12-20)

Changes on `dev` since Give v63 (`866d881d`, clean `/trai-nghiem/[slug]` demo
URLs & enriched Kickstarter/GoFundMe showcase content, DOSafe
`POST /v1/dosafe/detect-doc-forgery` receipt & bank voucher authenticity checks
across disbursement proofs and `/me/statements`, real public campaign
`/chien-dich/[slug]` Kickstarter/GoFundMe UX upgrade, and Give v63 LIVE docs
sync — pure app-layer & docs release, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend, `6,915/6,915`
Vitest tests across `589` files):

- Align `ReceiptValidityReportSchema.summaryVi` Limit with DOSafe `reasoningVi`
  (`#992` / `#993`, `f669ef73`): aligns `ReceiptValidityReportSchema.summaryVi`
  in `apps/web/src/lib/dosafe-doc-forgery.ts` from `.max(500)` to
  `.max(MAX_REASONING_VI_CHARS)` (`600`) to match
  `DosafeDocForgeryResultSchema.reasoningVi` and prevent client-side Zod
  validation failures when DOSafe returns 501–600-character Vietnamese
  explanations; defensively scrubs and clamps `dosafe.reasoningVi` inside
  `evaluateReceiptValidity()` (normalizing `report.dosafe.reasoningVi` and
  falling back to non-empty Vietnamese summaries on blank inputs); adds
  regression Vitest unit tests in
  `apps/web/src/lib/dosafe-doc-forgery.test.ts` covering 550-, 600-, and
  `>600`-character plus whitespace-only `reasoning_vi` values across
  `VerifyReceiptResponseSchema` and `DisbursementAiCheckResponseSchema`
  (`6,915/6,915` Vitest tests across `589` files).
- Real Public Campaign `/chien-dich/[slug]` Kickstarter & GoFundMe UX Upgrade
  (`#986` / `#989`, `c18d60c3`): adds linear `O(n)` Markdown heading extractor
  `apps/web/src/lib/story-toc.ts` (`cau-chuyen-` namespaced Vietnamese ASCII
  anchor IDs with 64-character cap), optional `enableHeadingIds` rehype plugin
  in `apps/web/src/components/Markdown.tsx`, and desktop sticky left TOC rail
  (`StoryWithToc.tsx` + `StoryTocNav.tsx` with `IntersectionObserver` active
  highlight and `motion-reduce:transition-none` when `>= 2` headings); adds
  right-rail Recent & Top Supporters card
  (`apps/web/src/components/campaign/FundingRailSupporters.tsx`, reusing the
  memoized `public_statement` query with `0` extra DB calls, showing up to 4
  recent reconciled donations, highlighted Top ủng hộ badge, `Xem tất cả` link
  to `/chien-dich/[slug]/sao-ke?filter=in`, and accessible Radix `Dialog` while
  strictly preserving donor anonymity and preview/halted guards); upgrades
  campaign `TabNav` (and streaming skeleton) to sticky navigation beneath the
  header (`sticky top-16 z-20`) with section counts including `Phần thưởng` for
  `back` campaigns; and enhances `CampaignUpdatesList.tsx` +
  `CampaignUpdatesModal.tsx` with a GoFundMe-style Updates quick-view Radix
  `Dialog` (`Mới nhất` badge, expandable long updates, in-page `#` link
  dismissal, direct `/chien-dich/[slug]/cap-nhat` link, and intact
  supporter-only locks).
- DOSafe `POST /v1/dosafe/detect-doc-forgery` Integration for Disbursement
  Proofs & Non-Tingee Bank Receipts (`#985` / `#991`, `c9d02558`): adds pure
  Zod parser, PII scrubber (CCCD/CMND, VN phone numbers, full bank accounts,
  emails, XML tags), and fail-closed `evaluateReceiptValidity()` reconciler in
  `apps/web/src/lib/dosafe-doc-forgery.ts` (exact `BigInt` VND amount checks
  with fixed `<= 50.000 ₫` minor tolerance, Vietnam `+07:00` date sanity,
  receiving bank/last-4 account & `GV...`/`XM...` reference cross-checks, and
  mandatory Decree 93/2021 disclaimer); adds `detectDosafeDocForgery()` in
  `apps/web/src/server/ai-screening/dosafe-client.ts` (SSRF-locked
  `https://*.dos.ai` via `resolveDosafeBaseUrl()`, `buildDosafeAuthHeaders()`,
  server-side JPEG/PNG/WebP magic-byte & `1 B – 10 MB` validation, 45 s timeout
  with caller `AbortSignal`, and graceful degradation `ok | rate_limited |
unavailable | skipped`); wires parallel DOSafe forgery verification into
  disbursement proof checking (`receipt-reader.ts`,
  `POST /api/campaigns/disbursement-ai-check`, `disbursement-receipt.ts`,
  `DisbursementEvidenceAiMasker.tsx`) returning `forgeryCheck` with `$0` Vercel
  AI Gateway spend even when Vision OCR is disabled; and adds non-Tingee bank
  receipt/voucher auto-verifier `POST /api/me/statements/verify-receipt`
  (same-origin CSRF guard, `getSession()`, 4 MB chunked-stream-safe bounded
  upload + magic-byte validation, caller-RLS `dbAs(session.accessToken)`
  ownership check with `0` `dbService()`, durable fail-closed per-user
  HMAC-SHA256 rate limiting `10 req / 15 min` + daily cap consumed post-RLS,
  `Cache-Control: no-store`) with `ReceiptForgeryVerifier.tsx` mounted on
  `/me/statements` using `DESIGN.md` semantic tokens, `shadcn/ui` primitives,
  and `<InfoTip>` progressive disclosure.
- Clean `/trai-nghiem/[slug]` Demo URLs & Rich Kickstarter/GoFundMe Showcase
  Content (`#984` / `#990`, `65962379`): creates
  `apps/web/src/app/trai-nghiem/[slug]/page.tsx` (+ `loading.tsx`) with
  `generateStaticParams()` for all 6 canonical slugs (`nuoc-sach-ban-may`,
  `bua-com-vung-cao`, `nhip-cau-dan-sinh`, `anh-sang-hoc-duong`,
  `ky-su-dai-viet`, `lang-gom-cham`), per-slug canonical metadata, HTTP `308`
  `permanentRedirect` for legacy aliases, and `notFound()` on unknown slugs;
  converts `apps/web/src/app/trai-nghiem/page.tsx` into a clean redirector
  (`permanentRedirect` for legacy `?du-an=<slug>` links, `redirect` to
  `/trai-nghiem/nuoc-sach-ban-may` otherwise) and updates `demoCampaignHref()`
  (`demo-campaign.ts`, `demo-campaign-cards.ts`) and `apps/web/src/app/sitemap.ts`
  to emit all 6 clean `/trai-nghiem/<slug>` URLs; enriches all 6 pure in-memory
  demo campaigns (`0` DB, `0` real banks, non-scannable QR, exact integer VND
  reconciliation) with distinct Vietnamese `storySections` + desktop Sticky TOC
  (`DemoStoryPanel`), timestamped `updates` + Radix `Dialog` (`DemoUpdatesPanel`),
  project-specific `faqs` (`DemoFaqPanel` Radix `Accordion`), `comments` with
  organizer replies (`DemoCommentsPanel`), and right-rail
  `DemoRecentDonorsCard` (Recent & Top Supporters synced live with client-side
  simulation/reset).
- Give v63 LIVE Docs Sync (`#987` / `#988`, `84d0efc4`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v63 (`PR #983`, `ff596c90`, Vercel
  `dpl_6FZvniysdwsL1ZDPmVEvWmXAYoug`) LIVE on Production (`https://give.vn`).

### Give v63 (2026-12-20)

Changes on `dev` since Give v62 (`6c0de11d`, unwrapping
`<untrusted_user_message>` priming envelope in `GET /api/assistant/events`
history and Give v62 LIVE + `#874` DOS Claw Production LIVE docs sync — pure
app-layer & docs release, `0` new database migrations, `0` new required
environment variables, `$0` Vercel AI Gateway spend, `6,844/6,844` Vitest tests
across `582` files):

- Unwrap `<untrusted_user_message>` Priming Envelope in
  `GET /api/assistant/events` History (`#979` / `#982`, `866d881d`): adds pure
  exported helper `unwrapPrimedUserMessage()` in
  `apps/web/src/server/dosclaw-chat/chat-service.ts` (re-exported via
  `apps/web/src/server/dosclaw-chat/index.ts`), sharing exact delimiter and
  primer constants (`UNTRUSTED_USER_MESSAGE_OPEN_TAG`,
  `UNTRUSTED_USER_MESSAGE_CLOSE_TAG`, `GIVE_ASSISTANT_PRIMER_LEAD`,
  `GIVE_ASSISTANT_PRIMER_GUARD`) with `buildDosClawFramedMessage` and using
  linear, non-backtracking boundary checks to unwrap both first-turn Vietnamese
  system-primed envelopes and follow-up `<untrusted_user_message>` envelopes
  without corrupting plain, spoofed, or adversarial user inputs; applies
  `unwrapPrimedUserMessage` strictly to `role === "user"` events in
  `listAssistantSessionEvents()` (skipping empty unwrapped messages while
  preserving `role === "assistant"` messages intact) so `/tro-ly` history reload
  never exposes internal priming instructions in API responses; adds
  comprehensive Vitest unit tests in
  `apps/web/src/server/dosclaw-chat/chat-service.test.ts` (`6,844/6,844` Vitest
  tests across `582` files).
- Give v62 LIVE & `#874` DOS Claw Production LIVE Docs Sync (`#980` / `#981`,
  `7a067fdb`): syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7) through Give v62 (`PR #978`,
  `b212fa16`, Vercel `dpl_AXBp4ak5c57idBb16KuRPwqDFYPR` → redeploy
  `dpl_B7wLcYdThC7v2889oT8WzXfRhMPe`) and `#874` DOS Claw Production LIVE
  (`Give Assistant` on `https://give.vn`).

### Give v62 (2026-12-20)

Changes on `dev` since Give v61 (`96668c45`, DOS Claw Direct Agent API Key
(`dos_ag_*`) support alongside `/v1/apps` ES256 OAuth, Give v61 LIVE docs sync,
and Production cutover activating DOS Claw Agent `Give Assistant` on
`https://give.vn` closing `#874` — `0` new database migrations, `$0` Vercel AI
Gateway spend, `6,842/6,842` Vitest tests across `582` files):

- DOS Claw Direct Agent API Key (`dos_ag_*`) Support Alongside `/v1/apps`
  OAuth (`#974` / `#977`, `6c0de11d`): upgrades
  `apps/web/src/server/ai-screening/dosclaw-client.ts` (re-exported in
  `apps/web/src/server/ai-screening/index.ts`) and
  `apps/web/src/server/dosclaw-chat/chat-service.ts` with a discriminated union
  `DosClawConfig` (`DosClawAgentApiKeyConfig` with `authMode: "agent_api_key"`
  vs. backwards-compatible `DosClawAppOAuthConfig` with
  `authMode: "app_oauth"`); validates `DOSCLAW_AGENT_API_KEY`
  (`isValidDosClawAgentApiKey`, strict `dos_ag_<16-hex>_<48-hex>`) +
  `DOSCLAW_AGENT_ID` (`isValidDosClawAgentUuid`, canonicalized to lowercase
  UUID) + SSRF-safe `https://*.dos.ai` base URL (`resolveDosClawBaseUrl` with
  `redirect: "error"`) fail-closed with explicit precedence for
  `DOSCLAW_AGENT_API_KEY` and zero fallback to OAuth or Vercel AI Gateway
  (`zeroAiGatewaySpend: true`); wires Direct Agent Chat API endpoints
  (`/v1/agent/:agent_id/{sessions,messages,events,interrupt}`) with per-user
  `"user"` isolation via HMAC `actorHash`, SSE streaming (`stream: true`) and
  synchronous JSON (`stream: false`), bounded reads, unanchored
  `SECRET_PREFIX_RE` scrubbing, Unicode control-character filtering on optional
  member/user identifiers, official upstream error envelope handling
  (`400`/`401`/`404`/`409`/`429`/`502`/`503`/`504`) with safe Vietnamese user
  messages, and `diagnoseDosClawReadiness()` reporting `authMode` without
  requiring OAuth env vars in `agent_api_key` mode; updates
  `apps/web/.env.example`, `README.md`, and Vitest suites (`6,842/6,842` tests
  across `582` files).
- Give v61 LIVE Docs Sync (`#975` / `#976`, `d9448fdf`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v61 (`PR #973`, `a182d71e`, Vercel
  `dpl_AbtQ6uhFNdZpYtX8gGYazThduqTm`) LIVE on Production (`https://give.vn`).

### Give v61 (2026-12-20)

Changes on `dev` since Give v60 (`07c96f61`, `/admin/emails` onboarding email
deliverability summary, 1-click kind filter chips & safe read-only template
preview, first-time organizer progressive-disclosure `<InfoTip>` polish on
`/tao-chien-dich` & `/me/accounts`, and Give v60 LIVE + `DOS/DOS.Me#3060` LIVE
docs sync — pure app-layer & docs release, `0` new database migrations, `0` new
required environment variables, `$0` Vercel AI Gateway spend, `6,829/6,829`
Vitest tests across `582` files):

- `/admin/emails` Onboarding Email Deliverability Summary, 1-Click Kind Filter
  Chips & Collapsible Read-Only Template Preview (`#968` / `#972`, `96668c45`):
  adds `ONBOARDING_EMAIL_KINDS`, `ONBOARDING_EMAIL_LABELS`, and
  `computeOnboardingEmailSummary()` in
  `apps/web/src/lib/admin-ops-health-workbench.ts` to aggregate `give_welcome`
  and `organizer_welcome` deliverability stats (`sent`, `pendingRetrying`,
  `held`, `retrying`, `dead`, `actionable`) strictly from already-fetched
  `workbench.items` (`0` extra database queries, with honest truncation
  indicators `≥ N` / `"Không có trong tập tải"` when queue loads are capped);
  adds `"server-only"` `apps/web/src/app/admin/emails/onboarding-preview.ts`
  (`buildOnboardingEmailPreviews`, `SAMPLE_ONBOARDING_DISPLAY_NAME`,
  `makePreviewHtmlReadOnly` disabling link clicks via CSS while preserving
  scrolling) rendering live `renderEmail()` output with fixed non-PII sample
  data and empty `to_email`; and updates `apps/web/src/app/admin/emails/page.tsx`
  and `AdminEmailsWorkbench.tsx` with onboarding summary cards, 1-click kind
  filter chips (`give_welcome` & `organizer_welcome`), and a collapsible
  read-only template preview (`<iframe sandbox="" srcDoc={...}
referrerPolicy="no-referrer" />` + collapsible plain text fallback) behind
  the existing strict `isAdminOnlyStrict(dbAs(session.accessToken))` RBAC gate
  (`0` `dbService()` calls before admin verification; `6,829/6,829` Vitest tests
  across `582` files).
- First-Time Organizer Progressive-Disclosure `<InfoTip>` Polish on
  `/tao-chien-dich` & `/me/accounts` (`#969` / `#971`, `c445cf7a`): adds
  `buildFirstAccountInfoCopy(realtimeSummary)` in
  `apps/web/src/app/me/accounts/AccountReadinessChecklist.tsx` (Safe-Mode clean,
  zero hardcoded bank counts, referencing runtime-enabled `<60s` banks and
  `BANKS.length` NAPAS banks alongside the one-time 3-step organizer welcome
  email from `Give <no-reply@give.vn>`) attached to Step 1 (`declare_account`)
  and reused beside the `"Khai báo tài khoản"` submit action in
  `apps/web/src/app/me/accounts/page.tsx`; and adds progressive-disclosure
  `<InfoTip>` copy beside the launch/submit actions in
  `apps/web/src/app/tao-chien-dich/PublicLaunchStepPreview.tsx`
  (`public_launch_next_steps_info`) and `StartCampaignForm.tsx`
  (`start_campaign_next_steps_info`) clarifying private draft mode and the
  one-time 3-step organizer guide email from `Give <no-reply@give.vn>` (separate
  from the DOS.ID registration email).
- Give v60 LIVE + `DOS/DOS.Me#3060` LIVE Docs Sync (`#967` / `#970`,
  `d8c03140`): syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7) through Give v60 (`PR #966`,
  `91217b2c`) and companion DB migration `DOS/DOS.Me#3060` (`PR #3063`,
  `d887471b`) LIVE on Production (`https://give.vn`).

### Give v60 (2026-12-19)

Changes on `dev` since Give v59 (`a6cfae6a`, dedicated Give.vn onboarding
emails `give_welcome` & `organizer_welcome` via `Give <no-reply@give.vn>` with
fail-open non-blocking Next.js 16 `after()` + `dbAs(token)` RPC triggers,
`proxy.test.ts` 15s timeout flake fix, and Give v59 LIVE docs sync — paired
with companion DB migration `DOS/DOS.Me#3060` / `PR #3061` `69a50ab7` →
isolated `selective-promotion` `PR #3063`, `DOS/DOS.Me` `main`
`d887471b5985e1af7766cf13199b28ab91bcbdd1`, migration
`20270120580000_give_welcome_emails.sql` + `give_welcome_emails.test.sql`, `39`
new pgTAP assertions, `5,099/5,099` total Give pgTAP tests across `69` suites,
`0` failures, `0` new required environment variables, `$0` Vercel AI Gateway
spend, `6,822/6,822` Vitest tests across `582` files):

- Dedicated Give.vn Onboarding Emails (`give_welcome` & `organizer_welcome`) &
  `proxy.test.ts` 15s Timeout Flake Fix (`#962` / `#965`, `07c96f61`, paired
  with `DOS/DOS.Me#3060` / `PR #3061` `69a50ab7` → `PR #3063`
  `d887471b5985e1af7766cf13199b28ab91bcbdd1`,
  `20270120580000_give_welcome_emails.sql` & `give_welcome_emails.test.sql`,
  `39` pgTAP assertions / `5,099/5,099` total Give pgTAP tests across `69`
  suites, `0` failures): adds `apps/web/src/server/email/onboarding.ts`
  (`scheduleGiveWelcomeEmail`, `scheduleOrganizerWelcomeEmail`,
  `ONBOARDING_RPC_TIMEOUT_MS = 3_000`) to schedule fail-open, non-blocking
  Next.js 16 `after()` calls invoking `give.enqueue_give_welcome_email()` and
  `give.enqueue_organizer_welcome_email()` (`SECURITY DEFINER`,
  `search_path=""`, `authenticated`-only, permanent idempotency surviving
  `purge_outbox`) under the caller's own verified JWT via `dbAs(token)` with
  silent tolerance for pre-migration `PGRST202` / `42883` errors; wires
  triggers into `apps/web/src/app/auth/callback/route.ts` (post-OIDC login),
  `apps/web/src/app/tao-chien-dich/actions.ts` (`createCampaign`), and
  `apps/web/src/app/me/accounts/actions.ts` (`registerAccount`); adds
  Vietnamese onboarding templates (`giveWelcome`, `organizerWelcome`, and
  `secondaryLinks` rendering) delivered from `Give <no-reply@give.vn>` in
  `apps/web/src/server/email/templates.ts` and outbox labels
  (`OUTBOX_KIND_LABELS`) in `apps/web/src/lib/email-outbox.ts`; and fixes a
  timeout flake in `apps/web/src/proxy.test.ts` (`{ timeout: 15_000 }` on
  `proxy matcher exclusions`) (`6,822/6,822` Vitest tests across `582` files).
- Give v59 LIVE Docs Sync (`#963` / `#964`, `e3117fd1`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v59 (`PR #961`, `0a41d8a1`) LIVE on Production
  (`https://give.vn`).

### Give v59 (2026-12-19)

Changes on `dev` since Give v58 (`cfc60bae`, Decree 93 dossier null/malformed
`remaining_cap_vnd` guard & unreconciled open-table footnote, `/admin/matches`
CSR badge parity, `BigInt` summary separation, priority/`verified_desc` sorting
& DDE-safe CSV export, and Give v58 LIVE docs sync — pure app-layer & docs
release, zero database migrations, zero new required environment variables,
`6,808/6,808` Vitest tests across `580` files):

- Align `/admin/matches` `SponsorMatchCard` & Workbench CSR Badges, `BigInt`
  Summary Separation, Sorting & DDE-Safe CSV (`#956` / `#959`, `a6cfae6a`):
  updates `apps/web/src/lib/admin-matches-workbench.ts` with nullable
  `remaining_cap_vnd` and strict `toNullableNonNegativeInt` /
  `toNonNegativeInt` / `toPositiveInt` parsers, shared predicates
  `isReconciledFulfilledAdminMatch`, `isUnreconciledFulfilledAdminMatch`,
  `isExhaustedActiveAdminMatch`, and `adminSponsorMatchStatusLabel()`, `BigInt`
  summary totals with `clampBigIntToSafeInt` plus `exhaustedActiveCount` and
  `unreconciledFulfilledCount` separation, `priority` sorting surfacing
  `closed_pending_transfer` > unreconciled-fulfilled > exhausted-active > active
  and `verified_desc` sorting gated on `isReconciledFulfilled`, and DDE-safe CSV
  export (`buildAdminMatchesCsv`) using canonical status labels while
  suppressing stray verified amounts on non-reconciled rows; updates
  `apps/web/src/app/admin/matches/SponsorMatchCard.tsx` with neutral
  `"Đã chạm trần đối ứng"` and warning `"Chờ đối soát"` badges
  (`data-admin-match-status-badge`) plus an unreconciled warning `<Callout>`
  while preserving explicit `0 ₫` reconciled settlements, null/malformed
  `remaining_cap_vnd` safety, the four-eyes guard, and caller-authenticated
  `dbAs()`; and updates `apps/web/src/app/admin/matches/AdminMatchesWorkbench.tsx`
  with KPI subtext for exhausted-active and unreconciled-fulfilled counts and a
  split `fulfilled` filter pill via `statusFilterLabel()` (`6,808/6,808` Vitest
  tests across `580` files).
- Harden Decree 93 Dossier Null `remaining_cap_vnd` Guard & Unreconciled
  Open-Table Footnote (`#955` / `#960`, `270ed405`): adds
  `remaining_cap_known?: boolean` in `apps/web/src/lib/sponsor-matching.ts`
  (`parsePublicSponsorMatchRow`, normalizing `-0` to `+0` while keeping
  `remaining_cap_vnd` fail-closed at `0` for donor flows without falsely marking
  unknown caps exhausted in dossier views); exports shared predicates
  `isReconciledSettledSponsorMatch`, `isUnreconciledFulfilledSponsorMatch`, and
  `isExhaustedActiveSponsorMatch` plus `DOSSIER_SPONSOR_OPEN_NOTE_PENDING` and
  `DOSSIER_SPONSOR_OPEN_NOTE_WITH_UNRECONCILED` in
  `apps/web/src/lib/campaign-dossier.ts`; and updates
  `apps/web/src/app/chien-dich/[slug]/bao-cao/page.tsx` and
  `apps/web/src/lib/decree-93-dossier-files.ts` (`02-bao-cao-minh-bach.md` in
  `.zip` export) to reuse the shared predicates and render the accurate
  open-table footnote whenever unreconciled `fulfilled` rows are present.
- Give v58 LIVE Docs Sync (`#957` / `#958`, `0f40f5e4`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v58 (`PR #954`, `53d25d4a`) LIVE on Production
  (`https://give.vn`) and `#874` unblocked status (`DOS/DOS.AI#10062` &
  `DOS/DOS.Me#2965`/`PR #3044` LIVE).

### Give v58 (2026-12-19)

Changes on `dev` since Give v57 (`970ecc30`, Decree 93 dossier
`/chien-dich/[slug]/bao-cao` & `.zip` export exhausted-cap &
unreconciled-fulfilled CSR badge parity with `/doanh-nghiep`,
`SponsorMatchCard`, and `/chien-dich/[slug]/doi-ung`, and Give v57 LIVE docs
sync — pure app-layer & docs release, zero database migrations, zero new
required environment variables, `6,795/6,795` Vitest tests across `579` files):

- Align Decree 93 Dossier (`/chien-dich/[slug]/bao-cao`) & `.zip` Export CSR
  Badges and Reconciliation Parity (`#950` / `#953`, `cfc60bae`): adds
  `safeNullableNonNegativeInt`, `statusTone`, `isExhaustedActive`, and
  `isUnreconciledFulfilled` in `apps/web/src/lib/campaign-dossier.ts` so
  `isFulfilled` strictly requires `status === "fulfilled"` with a non-null
  `verifiedAmountVnd` (preserving explicit `0 ₫` reconciled settlements while
  mapping unreconciled `fulfilled` rows to `"Chờ đối soát"` / `warning` and
  exhausted `active` rows with `remainingCapVnd <= 0` to
  `"Đã chạm trần đối ứng"` / `neutral`); updates
  `apps/web/src/app/chien-dich/[slug]/bao-cao/page.tsx` with dynamic
  `hasAccruingOpenSponsorMatch` heading/table labels, print-safe `<Badge>`
  status pills (`data-dossier-sponsor-status-badge`), and exhausted-cap /
  unreconciled-fulfilled disclosure copy while preserving exact `BigInt`
  Decree 93 ledger math; and updates
  `apps/web/src/lib/decree-93-dossier-files.ts`
  (`isReconciledSettledSponsorMatch`, `hasAccruingOpen`,
  `"Đã đối soát sao kê ngân hàng"` / `"Chờ chuyển khoản / Chờ đối soát sao kê"`,
  and `safeStatusLabel`) so the `.zip` dossier Markdown matches `/bao-cao`,
  `/doanh-nghiep`, `SponsorMatchCard`, and `/chien-dich/[slug]/doi-ung`
  (`6,795/6,795` Vitest tests across `579` files).
- Give v57 LIVE Docs Sync (`#951` / `#952`, `4dce71b9`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v57 (`PR #949`, `deb4e95b`) LIVE on Production
  (`https://give.vn`).

### Give v57 (2026-12-19)

Changes on `dev` since Give v56 (`c7640f65`, `/chien-dich/[slug]`
`TINGEE_ENABLED_BANKS` BIN enforcement via `getPublicTingeeRealtimeSummary()` +
`/me/campaigns/[id]` `bank_bin` trimming, `boundTingeeLink.bank_bin` cross-check
& non-crypto readiness hint guard, `SponsorMatchCard` &
`/chien-dich/[slug]/doi-ung` exhausted-cap & unreconciled-fulfilled badge parity
with `/doanh-nghiep`, and Give v56 LIVE docs sync — pure app-layer & docs
release, zero database migrations, zero new required environment variables,
`6,791/6,791` Vitest tests across `579` files):

- Enforce `TINGEE_ENABLED_BANKS` BIN Check on `/chien-dich/[slug]` & Harden
  `/me/campaigns/[id]` `bank_bin` Guards (`#943` / `#948`, `970ecc30`): updates
  `CampaignPage` (`/chien-dich/[slug]/page.tsx`) to compute
  `isRealtimeReconciled` through runtime `getPublicTingeeRealtimeSummary()`
  (`realtimeSummary.isRealtimeEnabled`, trimmed `account.bank_bin`, and
  `enabledRealtimeBins.has(accountBankBin)`) with zero extra database queries
  (closing the final public surface gap); hardens `EditCampaignPage`
  (`/me/campaigns/[id]/page.tsx`) by trimming `bound.bank_bin` and
  `boundTingeeLink.bank_bin`, cross-checking
  `boundTingeeLink.bank_bin === boundBankBin && enabledRealtimeBins.has(boundTingeeLinkBankBin)`
  for both `active` (`isOwnerAccountRealtimeReady`) and `pending`
  (`isOwnerAccountRealtimePending`) links, and guarding
  `readinessReconciliationHint` with `accounts.bound.channel !== "crypto"` while
  preserving caller-authenticated `dbAs()` and strict `#264` co-organizer
  isolation (`6,791/6,791` Vitest tests across `579` files).
- Align `SponsorMatchCard` & `/chien-dich/[slug]/doi-ung` Exhausted-Cap and
  Unreconciled-Fulfilled Badges with `/doanh-nghiep` (`#944` / `#947`,
  `79598be3`): adds `isReconciledFulfilledMatch`, `isOpenActiveMatch`, and
  `isExhaustedActiveMatch` in `SponsorMatchCard.tsx` so primary cards, `others`
  history rows, and footer disclosures render a neutral `"Đã chạm trần đối ứng"`
  badge (hiding `SponsorMatchCalculator` / CTA and displaying cap-exhausted
  copy) for `active` rounds with `remaining_cap_vnd <= 0` and a warning
  `"Chờ đối soát"` badge + `matched_commitment_vnd` disclosure (never showing
  `"Đã đối soát sao kê ngân hàng"` or `0 ₫` verified) for unreconciled
  `fulfilled` rows (`verified_amount_vnd === null`); and updates
  `/chien-dich/[slug]/doi-ung/page.tsx` (`loadCertificateData` and table rows)
  to align `"Đã chạm trần đối ứng"` (`neutral`) and `"Chờ đối soát"` (`warning`)
  while preserving exact `BigInt` A4/PDF totals and strict separation of
  bank-reconciled settled transfers.
- Give v56 LIVE Docs Sync (`#945` / `#946`, `b5707363`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v56 (`PR #942`, `d3640e7c`) LIVE on Production
  (`https://give.vn`).

### Give v56 (2026-12-19)

Changes on `dev` since Give v55 (`619b3097`, Tingee `TINGEE_ENABLED_BANKS` BIN
enforcement in `public-status.ts` + 4-state workbench `CampaignReadinessCard`
differentiation & `/donations/[code]` lookup guard, `/doanh-nghiep` CSR showcase
exhausted-cap & unreconciled-fulfilled badge alignment + `BigInt` totals &
open-active-first ordering, Give Back empty-ledger CTA/copy &
`encodeURIComponent(slug)` on `/chien-dich/[slug]/sao-ke`, and Give v55 LIVE
docs sync — pure app-layer & docs release, zero database migrations, zero new
required environment variables, `6,783/6,783` Vitest tests across `579` files):

- Enforce `TINGEE_ENABLED_BANKS` BIN Check in `public-status.ts`, 4-State
  Workbench `CampaignReadinessCard` & `/donations/[code]` Lookup Guard (`#934` /
  `#941`, `c7640f65`): updates `listRealtimeCampaignIds` and
  `hasCampaignRealtimeReconcile` (`public-status.ts`) to select
  `receiving_account_id, bank_bin` and verify `bank_bin` against runtime
  `getPublicTingeeRealtimeSummary()` / `enabledBankBins` (failing closed on
  Safe Mode, missing, or excluded BINs); extends `loadEditorAccounts`
  (`campaign-account.ts`) to return the highest-priority display link
  (`active` > `pending` > recent `failed`, passing only `active` links to
  `BoundAccountVietQrPreviewCard`) and updates `/me/campaigns/[id]` +
  `CampaignReadinessCard.tsx` to differentiate 4 owner-only reconciliation
  states (`realtime`, `realtime_pending`, `statement_upgradeable`,
  `statement_only`) using `isBankEligibleForRealtime` & `isRealtimePending`
  while preserving caller-authenticated `dbAs()` and strict `#264` co-organizer
  isolation; and guards the `/donations/[code]/page.tsx` realtime lookup to
  `isTingeeConfigured() && isPublicCampaign && (open || received)`
  (`6,783/6,783` Vitest tests across `579` files).
- Align `/doanh-nghiep` CSR Showcase Badges, `BigInt` Totals & Open-Active-First
  Ordering (`#935` / `#940`, `717a67cb`): updates `CsrShowcaseCampaignCard`
  (`/doanh-nghiep/page.tsx`) to render a neutral `"Đã chạm trần đối ứng"` badge
  for cap-exhausted active rounds (`remaining_cap_vnd <= 0`) and a warning
  `"Chờ đối soát"` badge + `matched_commitment_vnd` progress fallback for
  unreconciled `fulfilled` rows (`verified_amount_vnd === null`); converts
  `computePublicCsrShowcase` (`sponsor-matching.ts`) monetary aggregates to
  `BigInt` via `safeNonNegativeInt`; and updates `partitionSponsorMatches` &
  showcase sorting (`matchDisplayPriority`) to rank open active rounds
  (`remaining_cap_vnd > 0`) ahead of exhausted active, `paused`,
  `closed_pending_transfer`, and `fulfilled`.
- Tailor `/chien-dich/[slug]/sao-ke` Empty-Ledger CTA & Copy for Give Back and
  Encode Slug (`#936` / `#939`, `363bcebd`): differentiates Give Back (`back`)
  empty-ledger CTA (`"Về trang dự án để đồng hành →"`) and explanatory copy
  (target-met VietQR collection in `<60s` vs organizer statement upload) from
  charity (`give`) campaigns, and wraps the empty-state link with
  `encodeURIComponent(campaign.slug)`.
- Give v55 LIVE Docs Sync (`#937` / `#938`, `9961b464`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v55 (`PR #933`, `699a23b7`) LIVE on Production
  (`https://give.vn`).

### Give v55 (2026-12-19)

Changes on `dev` since Give v54 (`56433127`, Safe-Mode-aware `<60s` status &
outreach templates in `CampaignLaunchKitPanel` + owner-only reconciliation mode
guidance in `CampaignReadinessCard` on `/me/campaigns/[id]`, Give v54 P2
hardening across `/doanh-nghiep` active CSR cap accounting, `/me/accounts`
eligible-BIN link counting & `/trai-nghiem` Safe-Mode polish, public CSR 1:1
A4/PDF certificate cross-link & empty-ledger guidance on
`/chien-dich/[slug]/sao-ke`, Safe-Mode `<60s` auto-reconcile badge &
post-confirmation public ledger verification link on `/donations/[code]`, and
Give v54 LIVE docs sync — pure app-layer & docs release, zero database
migrations, zero new required environment variables, `6,778/6,778` Vitest tests
across `579` files):

- Safe-Mode `<60s` Status in Organizer Launch Kit (`#lan-toa`) & Readiness Card
  on `/me/campaigns/[id]` (`#925` / `#932`, `619b3097`): surfaces
  `RealtimeReconcileBadge` (`showInfoTip`) and `<60s`-aware outreach templates
  (`buildLaunchPostBody`, `buildStatementUpdateBody` in
  `organizer-launch-kit.ts`) inside `CampaignLaunchKitPanel` when the campaign
  has active Tingee realtime reconciliation, and adds an owner-only
  `CampaignReconciliationHint` (`realtime` / `statement_upgradeable` /
  `statement_only`) inside `CampaignReadinessCard` for editable campaigns with a
  bound usable account; owners derive realtime readiness strictly via
  caller-authenticated `dbAs()` (`loadEditorAccounts`, zero `dbService()`
  calls), while `#264` co-organizers see zero account/readiness hints and only a
  fail-closed public `<60s` boolean (`hasCampaignRealtimeReconcile`) on
  already-public campaigns (`6,778/6,778` Vitest tests across `579` files).
- Give v54 P2 Hardening — `/doanh-nghiep` Active CSR Cap Accounting,
  `/me/accounts` Eligible-BIN Link Counting & `/trai-nghiem` Safe-Mode Polish
  (`#923` / `#929`, `a66c2cef`): aligns `computePublicCsrShowcase`
  (`sponsor-matching.ts`) active campaign cap check to
  `match.status === "active" && match.remaining_cap_vnd > 0`; guards
  `realtimeLinkedAccounts` and `realtimePendingAccounts` on `/me/accounts` with
  `bankEligible` (`enabledRealtimeBins.has(item.account.bank_bin)`) so links on
  ineligible banks never inflate `<60s` readiness counts; polishes
  `/trai-nghiem` (`page.tsx`, `DemoShowcase.tsx`) Safe-Mode copy (`scopeShort`,
  gating `<60s` wording & icons when realtime is disabled); and hides the Tab 4
  CSR 1:1 Impact Certificate card on `back` projects.
- Public CSR 1:1 A4/PDF Certificate Cross-Link & Empty-Ledger Guidance on
  `/chien-dich/[slug]/sao-ke` (`#926` / `#930`, `478ed10a`): adds a
  `print:hidden`, `max-sm:min-h-11` `"Chứng nhận CSR 1:1 (A4/PDF)"` button
  linking to `/chien-dich/[slug]/doi-ung` on `give` campaigns with corporate
  sponsor matches (loaded via anonymous `dbAs()`
  `listPublicCampaignSponsorMatches`, fail-closed on RPC errors, omitted for
  `back` or zero-match campaigns), and adds `[data-statement-empty-state]`
  first-transfer empty-ledger guidance distinguishing `<60s` VietQR/GV
  auto-reconciliation from organizer statement uploads with a `live`-only
  `"Về trang chiến dịch để ủng hộ →"` CTA.
- Safe-Mode `<60s` Auto-Reconcile Status & Public Ledger Verify Link on
  `/donations/[code]` (`#924` / `#931`, `5561238a`): wires a parallel
  Safe-Mode-gated, fail-closed `hasCampaignRealtimeReconcile` lookup into
  `/donations/[code]/page.tsx` to render `RealtimeReconcileBadge` (`showInfoTip`,
  `print:hidden`) and truthful waiting copy in `DonationStatus.tsx` (`<60s`
  auto-reconcile vs organizer statement import), plus a post-confirmation
  `"Xem trên sao kê công khai →"` link (`min-h-11 print:hidden`) to
  `/chien-dich/<slug>/sao-ke?q=<code>` gated by `isPublicCampaign` and
  `isSafePublicStatementHref` (`SLUG_PATTERN`), preserving guest zero-PII and
  A4 receipt print isolation.
- Give v54 LIVE Docs Sync (`#927` / `#928`, `b097b180`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v54 (`PR #922`, `6f024aed`) LIVE on Production
  (`https://give.vn`).

### Give v54 (2026-12-19)

Changes on `dev` since Give v53 (`b7ccd0bd`, interactive client-only `<60s`
auto-reconcile & CSR 1:1 walkthrough on `/trai-nghiem`, 4-step organizer launch
readiness strip on `/don-vi-to-chuc` & Safe-Mode-aware `<60s` bank compatibility
preview on `/tao-chien-dich`, Give v53 P2 CSR ledger accounting / strict
`/doi-ung` error boundary / active `1:1` badge gating, enhanced 4-step
`AccountReadinessChecklist` with Safe-Mode `<60s` guidance & campaign CTAs on
`/me/accounts`, and Give v53 LIVE docs sync — pure app-layer & docs release,
zero database migrations, zero new required environment variables, `6,758/6,758`
Vitest tests across `579` files):

- Interactive Client-Only `<60s` Auto-Reconcile & CSR 1:1 Walkthrough on
  `/trai-nghiem` (`#912` / `#921`, `56433127`): upgrades `/trai-nghiem` with a
  100% in-browser simulation engine (`createInitialDemoSimulationState`,
  `simulateDemoContribution`, `resetDemoSimulationState` in `demo-campaign.ts`)
  using exact `BigInt`/safe-integer VND arithmetic, synthetic
  `GV-DEMO-901`..`920` statement rows, `<60s` latency values, visible
  `"Dữ liệu mẫu minh họa"` badges, zero double-counting of unsettled 1:1
  commitments, zero network calls, non-scannable QR invariants,
  `prefers-reduced-motion` support, `aria-live="polite"` announcements, and
  keyboard-focus-safe one-click reset; wires runtime Safe-Mode-gated
  `getPublicTingeeRealtimeSummary()` (zero hardcoded bank counts, zero leaked
  `9704xx` BINs) into `/trai-nghiem` and `generateMetadata()`, and adds Tab 4
  Dossier Section 4 highlighting the standalone A4/PDF CSR 1:1 Impact
  Certificate (`/doi-ung`) and Embed Widget 2.0 (`/embed`) (`6,758/6,758`
  Vitest tests across `579` files).
- Enhanced 4-Step `AccountReadinessChecklist` with Safe-Mode `<60s` Guidance &
  Contextual Campaign CTAs on `/me/accounts` (`#915` / `#920`, `5671f23a`):
  wires Safe-Mode-gated `getPublicTingeeRealtimeSummary()` (falling back to
  `SAFE_MODE_TINGEE_SUMMARY` when Tingee UI linking is disabled) and live
  organizer `AccountReadinessMetrics` from `/me/accounts/page.tsx` into
  `AccountReadinessChecklist.tsx` (`buildOrganizerReadinessPlan` 4-step
  declare -> verify -> reconcile -> launch progression, dynamic `<InfoTip>`
  direct vs VA & 47-bank NAPAS fallback via `buildReconciliationInfoCopy`,
  contextual `/tao-chien-dich`, `/me/campaigns`, `#new-account-heading`, and
  `#accounts-heading` CTAs, and progressive-disclosure `<details>` for Decree 93
  advisory self-checks) while preserving caller-authenticated `dbAs` RLS, zero
  `dbService()`, and the `#880` grouped bank selector.
- Give v53 P2 CSR Ledger Accounting Alignment, Strict `/doi-ung` Error Boundary
  & Active `1:1` Badge Gating (`#914` / `#918`, `bed50a42`): aligns
  `computePublicCsrShowcase` with `/doi-ung`'s `isReconciledSettled` rule so
  malformed `fulfilled` rows with `verified_amount_vnd === null` route into
  open-commitment totals instead of silently vanishing; exports
  `fetchPublicCampaignSponsorMatchesStrict` from `sponsor-matching.server.ts`
  (preserving `import "server-only"`, anonymous `dbAs()`, zero `dbService()`)
  and wires `/chien-dich/[slug]/doi-ung/page.tsx` so transient DB/RPC failures
  propagate to `error.tsx` retry UI (with fail-closed `generateMetadata()`
  returning `noindex, nofollow`) instead of misreporting `404`; and tightens
  `summarizeCampaignSponsorMatchBadge` (`remaining_cap_vnd > 0`) and
  `CampaignCard` (`isGive && campaign.status === "live" && (days === null || days > 0)`)
  so exhausted, ended, or expired campaigns never show an active `"Đối ứng 1:1"`
  discovery badge.
- 4-Step Organizer Launch Readiness Strip & Safe-Mode `<60s` Bank Compatibility
  Preview (`#913` / `#919`, `193cd8b8`): adds a scannable 4-step launch
  readiness roadmap (`#lo-trinh`, `buildLaunchRoadmapSteps`, borderless
  `bg-surface` CSS subgrid panels, `<InfoTip>`, `min-h-11` links) on
  `/don-vi-to-chuc` and a zero-network `<details>` bank-readiness preview
  (`[data-bank-readiness-preview]`, `BankReadinessPreview`) on
  `/tao-chien-dich` Step 1 `PublicLaunchStepPreview` powered dynamically by
  `getPublicTingeeRealtimeSummary()` (direct vs VA `<60s` banks plus 47-bank
  NAPAS statement import fallback, fail-closed to `SAFE_MODE_TINGEE_SUMMARY`,
  preserving `sessionStorage` draft handoff without `?title=` in URLs).
- Give v53 LIVE Docs Sync (`#916` / `#917`, `f8ed33d8`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v53 (`PR #911`, `3ef6f8bd`) LIVE on Production
  (`https://give.vn`).

### Give v53 (2026-12-18)

Changes on `dev` since Give v52 (`86d72afd`, CSR 1:1 discovery badges on `/` &
`/chien-dich` + live public-ledger CSR showcase on `/doanh-nghiep`, standalone
A4/PDF CSR 1:1 Impact Certificate on `/chien-dich/[slug]/doi-ung`, Embed Widget
2.0 trust signals & lazy live `<iframe>` previews, Give v52 Opus P2 hardening on
`/admin/inbound` & `/api/pledges/[code]/status`, and Give v52 LIVE docs sync —
pure app-layer & docs release, zero database migrations, zero new environment
variables, `6,740/6,740` Vitest tests across `578` files):

- CSR 1:1 Discovery Badges on `/` & `/chien-dich` + Live Public-Ledger CSR
  Showcase on `/doanh-nghiep` (`#901` / `#910`, `b7ccd0bd`): surfaces active
  corporate 1:1 sponsor-match badges on `CampaignCard` across `/` and
  `/chien-dich` and adds a live public-ledger CSR showcase
  (`#chien-dich-doi-ung`) on `/doanh-nghiep` strictly via anonymous `dbAs()`
  calls to `give.list_public_campaign_sponsor_matches` (zero `dbService()`,
  never mutating community raised totals); splits server-only Next.js cache and
  DB loaders into `apps/web/src/lib/sponsor-matching.server.ts` guarded with
  `import "server-only"` (keeping `sponsor-matching.ts` pure and
  client-bundle-safe), preserves caller display order before capping
  `maxIds = 48`, bounds RPC concurrency to `SPONSOR_MATCH_BATCH_CONCURRENCY = 6`
  with sibling worker short-circuiting on first DB error, caches via
  `unstable_cache` with 180s TTL and canonical SHA-256 key digests over sorted
  IDs (throwing transient errors out of cache), and uses valid `<dd>` elements
  inside `<dl>` with status-specific showcase progress copy (`6,740/6,740`
  Vitest tests across `578` files).
- Embed Widget 2.0 Trust Signals, Lazy Live `<iframe>` Previews & `#lan-toa`
  Integration (`#903` / `#909`, `d8f065ca`): upgrades `/embed/[slug]` with a
  Safe-Mode-gated `<60s` `RealtimeReconcileBadge`, an active `Đối ứng` 1:1
  sponsor-match badge chip (shown only for live, non-paused campaigns with
  remaining cap and active payments), and an outbound `"Sao kê công khai"`
  button with `@container/card` wrap safety while preserving clickjacking-safe
  read-only invariants (zero cookies/GA4/forms, pre-launch `approved` teasers
  issuing zero totals/realtime/match queries); adds hydration-safe lazy live
  `<iframe>` previews in `EmbedWidgetPanel`, `OrganizerEmbedDisclosure`, and
  `#lan-toa` (`CampaignLaunchKitPanel`).
- Standalone A4/PDF CSR 1:1 Impact Certificate (`/chien-dich/[slug]/doi-ung`) &
  `/bao-cao` Cross-Link (`#902` / `#908`, `5fe4201c`): adds a public,
  printer-ready A4/PDF CSR 1:1 Impact Certificate route at
  `/chien-dich/[slug]/doi-ung` (with `PrintCertificateButton` using
  `resolveDisplayOrigin`, `error.tsx`, and `not-found.tsx`) featuring dual SSR
  vector ledger verification QRs, exact `BigInt` separation of committed cap /
  eligible community volume / open commitments (distinguishing accruing vs
  awaiting-transfer) / bank-reconciled settled VND, dynamic single-ratio vs
  mixed-ratio headlines, malformed fulfilled-row badge downgrade when
  `verified_amount_vnd` is null, `maskDecree13Text` in `generateMetadata`,
  honest zero-custody & non-tax-invoice disclaimers, `robots: noindex, nofollow`,
  and a `print:hidden` cross-link from `/chien-dich/[slug]/bao-cao`.
- Give v52 Opus P2 Hardening on `/admin/inbound` & `/api/pledges/[code]/status`
  (`#904` / `#907`, `a52bff08`): parallelizes ID-chunk queries inside
  `apps/web/src/server/channels/tingee/sla-metrics.ts` with bounded concurrency
  (`TINGEE_SLA_BATCH_CONCURRENCY = 4`), deduplicates the `isFinanceOrAdminStrict`
  RBAC round-trip on `/admin/inbound` via a fail-closed default-`false`
  `verifiedFinanceOrAdmin` option, and renames `paidAt` -> `lastUpdatedAt` on
  `GET /api/pledges/[code]/status` & `PledgeLiveStatus.tsx` to honestly reflect
  row-level `contributions.updated_at`.
- Give v52 LIVE Docs Sync (`#905` / `#906`, `6ad5d79f`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v52 (`PR #900`, `86d72afd`) LIVE on Production
  (`https://give.vn`).

### Give v52 (2026-12-18)

Changes on `dev` since Give v51.1 (`8f161c70`, M2 Tingee live SLA health panel &
CSV export on `/admin/inbound`, public `<60s` M2 realtime campaign coverage on
`/minh-bach` & `ledger.json` + `@vercel/functions` Custom Metrics, Give Back
live `<60s` pledge status polling & instant receipt reveal on
`/me/pledges/[code]`, Stretch Goal momentum progress card & `<60s` pledge signal
on `/dong-hanh`, and Give v51–v51.1 docs sync — pure app-layer & docs release,
zero database migrations, zero new required environment variables, `6,694/6,694`
Vitest tests across `576` files):

- Give Back Live `<60s` Payment Status Polling & Instant Receipt Reveal on
  `/me/pledges/[code]` (`#894` / `#899`, `2f9bf67b`): adds caller-authenticated,
  owner-only `GET /api/pledges/[code]/status` (`dbAs(session.accessToken)` under
  RLS, zero `dbService()`, strict `isDonationCode(code)` validation, explicit
  `contributor_user_id` check returning `401`/`404` without leaking existence,
  minimal non-PII payload, `Cache-Control: no-store, private`) and
  visibility-aware client watcher `PledgeLiveStatus.tsx` (intentionally omitted
  in `nothing_due` view to preserve honest statement-reconciliation copy when no
  transfer is expected, and skipping `<60s` realtime checks for overdue or
  payment-stopped pledges) that automatically triggers `router.refresh()` to
  reveal the verified receipt and `#khao-sat` survey once payment settles
  (`6,694/6,694` Vitest tests across `576` files).
- M2 Tingee Live SLA Health Panel & CSV Export on `/admin/inbound` (`#892` /
  `#898`, `f28c2ae7`): adds caller-authenticated `dbAs` SLA metrics aggregator
  `apps/web/src/server/channels/tingee/sla-metrics.ts` (unconditional
  `isFinanceOrAdminStrict` RBAC enforcement, zero `dbService()`, zero PII,
  bounded pagination under PostgREST's 1,000-row cap with explicit `isTruncated`
  flags, rethrowing expired JWT `PGRST301`/`PGRST303`, and fail-closed
  `safe_mode` / `schema_unavailable` / `error` degradation), interactive 7d/30d
  `TingeeSlaPanel.tsx` on `/admin/inbound` (link status by `real_account` / `va`
  mode, auto-match rate, p50/p95 confirmation latency vs `<60s` SLA target,
  source coverage, open alert severity), and DDE-neutralized UTF-8 BOM CSV
  export (`tingee-sla-csv.ts`).
- Public `<60s` M2 Realtime Campaign Coverage on `/minh-bach` & `ledger.json` +
  Vercel Custom Metrics (`#893` / `#897`, `c6fe84e8`): publishes public M2
  `<60s` live campaign coverage strip (`RealtimeCoverageStrip`) on `/minh-bach`
  and strictly additive `realtime_reconciliation` fields (`enabled`,
  `coverage_status: "available" | "unavailable" | "disabled"`, `sla_seconds`,
  enabled bank counts/list, live campaign coverage counts & share) on
  `/minh-bach/ledger.json` (zero PII, `0` `dbService()` calls in Safe Mode,
  24-char SHA-256 `unstable_cache` key that throws transient DB errors out of
  cache so failures surface as `coverage_status: "unavailable"` with `null`
  counts instead of caching a false `0%`), and instruments
  `POST /api/webhooks/tingee` & `GET /api/cron/reconcile-accounts` with
  low-cardinality `@vercel/functions@^4.0.4` Custom Metrics
  (`tingee.webhook.processed`, `tingee.webhook.duration_ms`,
  `tingee.reconcile.run`, `tingee.reconcile.duration_ms`,
  `tingee.reconcile.matched`, `tingee.reconcile.alerts`).
- Give Back Stretch Goal Momentum Progress Card & `<60s` Pledge Signal on
  `/dong-hanh` (`#895` / `#896`, `a630312c`): adds `StretchGoalProgressCard.tsx`
  (`computeStretchGoalState` with `preview` / `active` / `reached` phases,
  `DESIGN.md` v2 semantic tokens, accessible Radix `<Progress>`, plain-Vietnamese
  `<InfoTip>`) on `/chien-dich/[slug]` and Safe-Mode-gated
  `RealtimeReconcileBadge` on `/chien-dich/[slug]/dong-hanh` and
  `PublicPledgePreview.tsx`.
- Give v51 & v51.1 Docs Sync (`#890` / `#891`, `46fc90be`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v51 (`PR #887`, `6b61c904`) and Give v51.1 (`PR #889`,
  `8f161c70`) LIVE on Production (`https://give.vn`).

### Give v51.1 (2026-12-18)

Changes on `dev` since Give v51 (`6b61c904`, runtime-driven single-source-of-truth
Tingee public bank copy & dynamic `generateMetadata()` — pure app-layer release,
zero database migrations, zero new environment variables, `6,624/6,624` Vitest
tests across `571` files):

- Runtime-Driven Tingee Public Bank Copy & Dynamic `generateMetadata()` (`#886` /
  `#888`, `1a4f71a0`): replaces all hardcoded `"15 ngân hàng"` strings and
  hand-copied bank lists across public pages, SEO metadata, FAQs, and `/tro-ly`
  assistant surfaces with a single source of truth derived strictly from
  `TINGEE_BANKS` filtered by runtime `isTingeeConfigured()` and
  `loadTingeeConfig().enabledBankBins` (`apps/web/src/lib/tingee-public-copy.ts`
  pure client/server-safe formatter +
  `apps/web/src/server/channels/tingee/public-copy.ts` `server-only` reader,
  failing closed to Safe Mode `0` banks when unconfigured or invalid); handles
  Safe Mode (`0` banks), ACB-only (`1` bank), partial, and full 15-bank
  (4 real-account + 11 VA) rollouts truthfully without overclaiming unenabled
  banks or VA flows; converts static `metadata` exports to dynamic
  `generateMetadata()` on `/`, `/don-vi-to-chuc`, `/gioi-thieu`, `/minh-bach`,
  and `/tro-ly` so runtime env drives SEO metadata without build-time staleness;
  wires runtime env into DOS Claw Turn-1 knowledge primer (`chat-service.ts`)
  and deterministic Vietnamese fallback responses (`guided-fallback.ts`)
  (`6,624/6,624` Vitest tests across `571` files).

### Give v51 (2026-12-18)

Changes on `dev` since Give v50 (`f66433cc`, 15-bank realtime GTM public copy &
`/tro-ly`, `"Đối soát tự động <60 giây"` campaign trust badges, grouped 15-bank
selector on `/me/accounts`, and Give v49–v50 docs sync — pure app-layer & docs
release, zero database migrations, zero new environment variables, `6,605/6,605`
Vitest tests across `569` files):

- 15-Bank Realtime Reconciliation GTM Public Copy & `/tro-ly` (`#878` / `#885`,
  `ccd69781`): highlights Give's 2-layer reconciliation model — automatic `<60s`
  reconciliation across 15 Tingee banks (4 real-account: ACB, TPBank, PGBank,
  Co-opBank; 11 VA: MBBank, BIDV, Vietcombank personal, OCB, VPBank personal,
  Sacombank, Agribank, VIB, MSB, HDBank, ShinhanBank; excluding Bảo Kim per D3
  zero-custody) alongside 47-bank NAPAS CSV/Excel/PDF statements & cross-channel
  deduplication — on `/`, `/don-vi-to-chuc` (`PartnerFaqAccordion`),
  `/gioi-thieu`, `/minh-bach`, and `/tro-ly` (`AssistantPageClient.tsx`,
  `chat-service.ts`, `guided-fallback.ts`), using `<InfoTip>` progressive
  disclosure, plain natural Vietnamese (scrubbing raw engineering jargon), and
  preserving Decree 93/13 disclosures (subsequently upgraded to runtime-driven
  config in Give v51.1 `#886`).
- `"Đối soát tự động <60 giây"` Trust Badge on Public Campaign Surfaces (`#879` /
  `#884`, `c25de451`): adds server-only zero-PII lookup helper
  `apps/web/src/server/channels/tingee/public-status.ts`
  (`listRealtimeCampaignIds`, `hasCampaignRealtimeReconcile` querying minimal
  columns on `give.account_bindings` `released_at IS NULL` & `give.tingee_links`
  `status = 'active'` in 100-item chunks, failing closed on Safe Mode,
  pre-migration `42P01`/`PGRST205`, or DB errors) and reusable
  `RealtimeReconcileBadge.tsx` (`<Badge tone="brand">`, semantic tokens only)
  rendered on `/chien-dich` cards (non-interactive inside clickable `<Link>`,
  preserving 5-track CSS subgrid), `/chien-dich/[slug]` (`TransparencySummaryBox`
  with zero extra DB calls reusing `payment_account()`), and
  `/chien-dich/[slug]/sao-ke` (`print:hidden`, `<InfoTip>` with 44×44px target).
- Grouped 15-Bank Selector on `/me/accounts` (`#880` / `#883`, `41bc9877`): adds
  pure deterministic `apps/web/src/app/me/accounts/bank-select-groups.ts`
  partitioning `BANKS` via `tingeeUiConfig.enabledBankBins` & `TINGEE_BANKS`
  into up to 3 `<optgroup>` sections (real-account `<60s`, VA `<60s` with
  dynamic `(chỉ TK cá nhân)` annotation from `allowedAccountTypes`, and
  CSV/Excel NAPAS banks) plus a single plain-Vietnamese `<InfoTip>`, enforcing
  exact partition (`sum === BANKS.length`) and Safe Mode flat `<option>`
  fallback invariants.
- Give v49–v50 Docs Sync (`#881` / `#882`, `6a6a5c21`): syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7)
  through Give v49–v50 LIVE on Production (`https://give.vn`), `#94` closed
  (`done:`), and `#874` DOS Claw Production pre-staging.

### Give v50 (2026-12-18)

Changes on `dev` since Give v49 (`cc8fc6a0`, concurrent `createMerchant`
double-click race guard, caller-authenticated `resume_link:<uuid>`
paused-account display & redaction on `/admin/inbound`, and SHA-pinned
`actions/setup-python` CI bump — pure app-layer & CI release, zero database
migrations, zero new environment variables, `6,580/6,580` Vitest tests across
`566` files):

- Concurrent `createMerchant` Double-Click Race Guard & `/admin/inbound`
  Paused-Account Display (`#875` / `#876`, `e34d6ef0`): re-checks
  `findOrganizerTingeeMerchantId` right before throwing
  `TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT` when post-`createMerchant`
  `getVaPaging` detects existing VAs (reusing `created.merchantId` and skipping
  redundant `setOrganizerTingeeMerchantId` on match; failing closed on `null`,
  mismatch, or DB error) and documents the Tingee `/v1/merchant/create`
  empty-sub-merchant API boundary in `client.ts`; resolves `resume_link:<uuid>`
  alert reasons on `/admin/inbound` via caller-authenticated `dbAs`
  (`listTingeeReconcileResumeLinks` — zero `dbService()`, never selects
  `session_nonce`, rethrows expired JWT `PGRST301`/`PGRST303`, degrades cleanly
  on missing table/lookup errors) to render plain-Vietnamese masked paused
  receiving accounts (`Tạm dừng tại tài khoản: <bank> · ****1234 · <name>`,
  `tabular-nums`, semantic tokens only) with safe fallback to short link ID and
  redaction of raw stack traces, PII, and `>= 6`-digit runs (`6,580/6,580`
  Vitest tests).
- CI Action Dependency Update (`#873`, `0b51680c`, Dependabot): bumps
  SHA-pinned `actions/setup-python` from `7.0.0` to `7.1.0`
  (`6d4fd22b20465ccc0f7354476588e8df7c9ca0e0`) in
  `.github/workflows/deploy-vercel-prebuilt.yml`.

### Give v49 (2026-12-18)

Changes on `dev` since Give v48 (`b2db8936`, Give v47–v48 docs sync + Tingee
Production 7 public webhook sender IPs and 3 Opus P2 hardening items — pure
app-layer & docs release, zero database migrations, zero new environment
variables):

- Tingee Opus P2 Hardening — Reconcile Deadline Anchoring & Counters, Bare-Nonce
  `bank-link` Allowlist & Cross-Product Sub-Merchant Guard (`#869` / `#871`,
  `f1ab173a`): anchors `reconcile_deadline_exceeded` alerts in `reconcile.ts`
  and `/api/cron/reconcile-accounts` to the sweep's daily pivot link across
  continuation hops (`nextCursor = <pivotId>:<resumeId>`, non-colliding
  `dedupeRef` `link:<scopeId>:deadline:<vietnamToday>`, always populating
  `reason: "resume_link:<resumeLink.id>"`) and adds explicit
  `alertsAlreadyDismissed` accounting; aligns the bare-nonce `bank-link`
  pre-insert allowlist in `apps/web/src/app/api/webhooks/tingee/route.ts` with
  `findPendingTingeeLinkByNonce` (preserving signature-first verification,
  fail-open on transient DB lookup error, silent
  `200 {"code":"00","message":"Success"}` drop with zero DB writes for
  unmatched/foreign traffic); adds a post-`createMerchant` / pre-persist
  `getVaPaging` cross-product conflict guard in `links.ts` &
  `me/accounts/actions.ts` failing closed with
  `TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT` (plain-Vietnamese user copy) before
  `setOrganizerTingeeMerchantId` and failing closed on transient `getVaPaging`
  errors while remaining retry-safe after transient persist failure.
- Give v47–v48 Docs Sync & Tingee Production Webhook Sender IPs (`#868` /
  `#870`, `cf252bc8`): syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`,
  `docs/Give-Technical-Design.md` (Sections 5.3 & 7), and
  `docs/research/tingee.md` (Section 11 with the 7 public Production webhook
  sender IPs from `baas.tingee.vn/webhook`) through Give v47–v48 LIVE on
  Production (`https://give.vn`).

### Give v48 (2026-12-18)

Changes on `dev` since Give v47 (`8d77747f`, Per-Organizer Tingee Sub-Merchant
Auto-Provisioning, Multi-Tenant Webhook Allowlist & 15-Bank Tingee Expansion
with VA VietQR, paired with `DOS/DOS.Me#2943` / `PR #2949`, `3f60a6ae`,
`20270120000000_give_tingee_submerchant_and_va.sql`, `58` new pgTAP tests,
`5,060/5,060` total across `68` suites):

- Multi-Tenant Tingee Webhook Allowlist & Per-Organizer Sub-Merchant
  Auto-Provisioning (`#862` / `#864` `82050cb4` + promo hardening `#866`
  `889d59b2`, paired with `DOS/DOS.Me#2943` / `PR #2949` `3f60a6ae`,
  `20270120000000_give_tingee_submerchant_and_va.sql`): adds pre-insert
  multi-tenant webhook allowlist on `POST /api/webhooks/tingee` (HMAC-SHA512
  verified first; silently drops unknown or non-Give Master Merchant payment,
  `bank-link`, and `bank-delete-va` events with `200 {"code":"00","message":"Success"}`
  and zero writes to `give.inbound_events`, while preserving active/pending
  link races and failing open on transient DB errors); adds automatic
  per-organizer Tingee sub-merchant provisioning (`POST /v1/merchant/create`)
  gated behind explicit opt-in (`TINGEE_AUTO_PROVISION_SUB_MERCHANT=true`,
  fail-closed default `false`) with strong generated passwords,
  `+84` → `0xxxxxxxxx` phone normalization, fail-closed pre-call DB schema
  probe (`isSubMerchantSchemaReady`), and cross-organizer
  `GIVE_TINGEE_MERCHANT_ID_IN_USE` collision guard.
- 15-Bank Tingee Expansion & Automatic VA VietQR Rendering (`#863` / `#865`,
  `2fd27f11`, paired with `20270120000000_give_tingee_submerchant_and_va.sql`):
  expands supported Tingee banks (`TINGEE_ENABLED_BANKS`) to 15 banks — 4
  real-account banks (ACB `970416`, TPBank `970423`, PGBank `970430`,
  Co-opBank `970446`) and 11 VA-backed banks (MBBank `970422`, BIDV `970418`,
  Vietcombank `970436` personal-only, OCB `970448`, VPBank `970432`
  personal-only, Sacombank `970403`, Agribank `970405`, VIB `970441`, MSB
  `970426`, HDBank `970437`, ShinhanBank `970424`) — while explicitly excluding
  VietinBank `970415` (omits transfer content until Dynamic QR/`billId`
  matching exists), Techcombank `970407` (remains on `statement_import`), and
  Bảo Kim e-wallet (zero-custody invariant D3); renders VA-backed VietQR and
  transfer instructions automatically via `give.payment_account()` and
  `resolvePayableBankAccount()` on `/donations/[code]`, `/me/pledges/[code]`,
  and `/me/campaigns/[id]` with plain-Vietnamese `<InfoTip>` disclosures
  (static printable posters stay on real bank accounts).

### Give v47 (2026-12-18)

Changes on `dev` since Give v46 (`c5109d8f`, durable Tingee reconciliation staff
alerts surfaced on `/admin/inbound` and Give v46 docs sync, paired with
`DOS/DOS.Me#2938`, `30eb5849`, closing `DOS/DOS.Me#2926`,
`20270119000000_give_tingee_reconcile_alerts.sql`):

- Durable Tingee Reconcile Staff Alerts on `/admin/inbound` (`#855` / `#858`,
  `99f0e5fd`, paired with `DOS/DOS.Me#2926` / `PR #2927` + `PR #2930`, promoted
  via `DOS/DOS.Me#2938` `30eb5849`,
  `20270119000000_give_tingee_reconcile_alerts.sql`): persists all 13
  DB-allowlisted operational alert codes emitted by `reconcileTingeeAccounts`
  into `give.tingee_reconcile_alerts` via `give.record_tingee_reconcile_alert`
  with deterministic `dedupeRef`, strict operational metadata sanitization
  (`<= 4096` bytes, allowlisted scalars only, zero raw payloads/PII/tokens), a
  bounded `7s` alert-flush budget decoupled from the `43s` sweep deadline
  (leaving headroom for `after()` cursor continuation inside `maxDuration = 60`s),
  severity/scope-prioritized `100`-write run cap, structured cron persistence
  metrics, and pre-migration safe degradation (`42P01`/`PGRST205`/`42883`/`PGRST202`);
  surfaces open alerts on `/admin/inbound` (`TingeeReconcileAlertsSection`,
  caller-authenticated `dbAs` reads, plain-Vietnamese labels, truncation notice)
  with finance/admin `dismissTingeeReconcileAlert` (`give.dismiss_tingee_reconcile_alert`,
  required `1..1000`-char audit note recorded as `tingee_reconcile_alert.dismiss`
  in `give.audit_log`).
- Give v46 Docs Sync: syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7) through Give v46 (`PR #857`,
  `c5109d8f`) and `#855` (`#859` / `#860`, `c596ba11`).

### Give v46 (2026-12-17)

Changes on `dev` since Give v45 (`3a4041ef`, Production Safe Mode — M2 Tingee
Auto-Reconciliation `#24`, `#25`, `#29`, `#57`, Safe-Mode `/me/accounts`
hardening `#856`, security lockfile bump `#846`, and Give v45 docs sync `#847`,
paired with 4 additive DB migrations in `DOS/DOS.Me#2920`:
`20270118100000_give_tingee_channels.sql`,
`20270118150000_give_tingee_channels_p1_hardening.sql`,
`20270118160000_give_cross_channel_pairing.sql`,
`20270118190000_give_tingee_batch3b_p1_hardening.sql`):

- Safe-Mode & Pre-Migration `/me/accounts` Tingee Guard: hides
  `TingeeLinkPanel` and suppresses `?tingee=returned` on `/me/accounts` when
  `isTingeeConfigured()` is `false` (Production Safe Mode with `0` `TINGEE_*`
  env vars), and degrades `listTingeeLinks` cleanly on `42P01`/`PGRST205`
  pre-migration deploys (`#25` / `#856`, `9b7c9f5b`).
- Cross-Channel Tingee ↔ Statement-Import Pairing & Upload UI: allows
  Tingee-linked receiving accounts to upload fallback bank statements on
  `/me/statements`, pairs statement-import rows against Tingee webhook/reconcile
  transactions via `give.bank_transaction_sources` (`DOS/DOS.Me#2906` / `#2920`,
  `20270118160000_give_cross_channel_pairing.sql`) without double-counting the
  ledger, aligns `override_candidate` checks on `/admin/statements`, and adds
  duplicate confirmation & Tingee transaction labels (`#57` / `#854`,
  `ad9cf878`).
- Tingee 2-Key Unsigned URL-Validation Challenge & Reconcile Mock Alignment:
  supports Tingee UAT unsigned 2-key `url-validation` webhook challenges gated
  behind an isolated verification secret and explicit
  `TINGEE_WEBHOOK_VERIFY_CLIENT_ID` while preserving signed body-only challenges
  and updating `reconcile.test.ts` `TingeeClient` mocks (`#25` / `#853`,
  `843189f3`).
- Tingee Bank Link SDK, Bank-Link Webhook Activation & Organizer Settings UI
  (Phase 2): integrates Tingee `create-bank-link-session` Bank Link SDK flow,
  bank-link webhook activation with nonce/merchant parity, pending-link reuse,
  post-unlink webhook drop, and organizer `TingeeLinkPanel` on `/me/accounts`
  with bank eligibility differentiation (ACB vs non-supported banks) (`#25` /
  `#851`, `c4a2ad98`).
- Realtime `<60s` Donor Confirmation & Daily `reconcile-accounts` Cron: adds
  `GET /api/donations/[code]/status` and `DonationStatus` live polling (including
  post-expiry confirmations) for `<60s` donor feedback, plus daily
  `GET /api/cron/reconcile-accounts` (`reconcileTingeeAccounts` with
  low-discrepancy daily link rotation, bounded concurrency, 10-day outage
  auto-backfill, bounded `after()` cursor continuation, fail-closed `401`
  without `CRON_SECRET`, and Safe-Mode `200 { ok: true, skipped: "tingee_not_configured" }`)
  (`#29` / `#852`, `d3467bf2`).
- M2 Tingee Core Channel, Open API Client, HMAC-SHA512 Verifier & Webhook Route:
  adds the `tingee` channel adapter (`apps/web/src/server/channels/tingee/`),
  Open API client, HMAC-SHA512 signature verifier, `POST /api/webhooks/tingee`
  (failing closed with `503` when unconfigured), inbound processor & `reprocess-inbound`
  wiring, backed by `give.tingee_links`, `give.tingee_credentials` (Vault
  isolation), and `give.tingee_bank_id_rules` (`#24` / `#25` / `#850`,
  `60429ffc`, `DOS/DOS.Me#2886` / `#2907` / `#2918` / `#2920`).
- Security Lockfile Hygiene: bumps `vite` to `8.4.4` and `semver` to `7.8.6` in
  `pnpm-lock.yaml` (`#846` / `#848`, `87e37904`).
- Give v45 Docs Sync: syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7 only) through Give v45 (`PR #845`,
  `3a4041ef`) (`#847` / `#849`, `c626d9a8`).

### Give v45 (2026-12-17)

Changes on `dev` since Give v44 (`67d0bf84`, Backer Pledge, Monthly Plan &
Campaign Launch VND Input Fix + `<InfoTip>` Progressive Disclosure Parity,
Privacy Policy `/bao-mat` & `/tro-ly` `"AI Gateway"` Removal, Decree 93 Article
8.2 Alignment, Plain Vietnamese Copy & HTTP 301 Legal Aliases, Source-Truth
Plain Vietnamese in Statement Export & Public Jargon Cleanup, Expired-Live
Campaign Defense, Poster Share OpenGraph & 44px Mobile Touch Targets, and Give
v44 Docs Sync — 100% App & Docs release, zero database schema changes, zero new
npm dependencies):

- Backer Pledge, Monthly Plan & Campaign Launch VND Input Fix + `<InfoTip>`
  Progressive Disclosure Parity: extends `VndAmountField` with
  `CAMPAIGN_GOAL_PRESETS` (`10tr`–`200tr`), controlled `value`/`syncKey`
  updates, `44px` mobile preset touch targets, and `<Field info>` forwarding,
  adopts `VndAmountField` in `PledgeForm` (preserving Early Bird badges) and
  `StartCampaignForm` for live Vietnamese dot formatting, `VND`/`VNĐ`/`₫` paste
  sanitization, and clean integer hidden submission, moves multi-sentence
  helper paragraphs on `PledgeForm` and `MonthlyForm` into accessible
  `<InfoTip>` disclosures matching `DonateForm` and `DESIGN.md` Rule 4, and
  replaces `"Zero-Custody"` with `"Give không giữ tiền"` on
  `PublicLaunchStepPreview` (`#837` / `#842`, `5d31fc95`).
- Privacy Policy `/bao-mat` (`17/12/2026`) & `/tro-ly` `"AI Gateway"` Removal,
  Decree 93 Article 8.2 Alignment, Plain Vietnamese Legal Copy & HTTP 301 Legal
  Aliases: removes obsolete `"AI Gateway"` claims from `/bao-mat` and live
  `/tro-ly` (`guided-fallback.ts`) in favor of truthful `DOSafe` + `DOS Claw` +
  deterministic local fallback AI architecture and Decree 13/2023/NĐ-CP
  disclosures (100% browser-local tools vs ephemeral non-stored server
  processing), aligns `/tro-ly` and `dosclaw-chat` 90-day guidance with
  `Khoản 2 Điều 8` Nghị định 93/2021/NĐ-CP (disaster, epidemic, and incident
  campaigns with contributor-commitment exception, `Khoản 2 Điều 17` individual
  notice rules, and Articles 22–24 serious-illness / non-Decree-93 exclusions),
  replaces remaining engineering jargon across `/bao-mat`, `/dieu-khoan`,
  `/tro-ly`, `/nghi-dinh-93`, `decree-93-checklist.ts`, and `budget-planner.ts`
  with natural Vietnamese, and adds 3 root-only permanent HTTP 301 legal
  aliases (`/quyen-rieng-tu` -> `/bao-mat`, `/chinh-sach-bao-mat` ->
  `/bao-mat`, `/dieu-khoan-su-dung` -> `/dieu-khoan`) (`#838` / `#843`,
  `18e130d3`).
- Source-Truth Plain Vietnamese in Statement Export & Public Jargon Cleanup:
  emits plain-Vietnamese `"Nội dung đã che dữ liệu cá nhân"` CSV headers and A4
  print verification model labels directly from `statement-checker/export.ts`
  (deleting the `toPlainVietnamesePrintModel` UI post-processor in
  `StatementCheckerClient.tsx`), and removes remaining engineering jargon
  across `/minh-bach` (`DossierIntegrityVerifier.tsx`), Decree 93 dossier
  exports (`decree-93-dossier-files.ts`, `dossier-manifest.ts`), `/kiem-tra-ai`
  (`ImageDropzoneScanner.tsx`), and `og-cards.ts` (`#839` / `#844`,
  `a7b586da`).
- Expired-Live Campaign Defense, Dynamic Poster Share OpenGraph & 44px Mobile
  Touch Targets: adds defense-in-depth `ends_at` filtering across `/`,
  `/danh-muc/[slug]`, and `/u/[handle]` so `status = "live"` rows past
  `ends_at` before the 5-minute `finalize-ended` cron tick move out of active
  lists into `"Đã kết thúc"` with synchronized organizer scorecard counts, adds
  dynamic campaign OpenGraph and Twitter share metadata on
  `/chien-dich/[slug]/ap-phich`, and enforces `44px` (`max-sm:min-h-11`) mobile
  touch targets on `/danh-muc/[slug]` and `/donations/[code]` (`#840` / `#841`,
  `e0a1161c`).
- Give v44 Docs Sync: syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7 only) through Give v44 (`PR #834`,
  `67d0bf84`) (`#835` / `#836`, `ac1d7d29`).

### Give v44 (2026-12-17)

Changes on `dev` since Give v43 (`30c98e0a`, Decree 93/2021 Article 8.2
Citation & 90-Day Disaster/Epidemic/Incident Statutory Scope Fix across
`/tao-poster-qr`, `/nghi-dinh-93`, `/de-xuat-csr` & `campaign-preflight.ts`,
Plain Vietnamese Jargon Cleanup on `/kiem-tra-sao-ke` with Truthful Decree 13
Disclosures, and Give v43 Docs Sync — 100% App & Docs release, zero database
schema changes, zero new npm dependencies):

- Decree 93/2021 Article 8.2 (`Khoản 2 Điều 8`) Citation, 90-Day Statutory Scope
  & UI Jargon Cleanup: replaces `Điều 7` / `Điều 17` 90-day receiving-limit
  citations with `Khoản 2 Điều 8` Nghị định 93/2021/NĐ-CP across Poster Studio
  (`/tao-poster-qr`, `vietqr-poster.ts`), the Decree 93 checklist
  (`/nghi-dinh-93`, `decree-93-checklist.ts`), and the CSR 1:1 proposal builder
  (`/de-xuat-csr`, `csr-proposal.ts`), scopes the 90-day statutory cap to
  organizations campaigning for natural disasters, epidemics, and incidents
  (with contributor-commitment exception, Appendix notice form &
  `Khoản 2 Điều 17` guidance for individuals, and no 90-day statutory cap for
  serious-illness patient campaigns under Articles 22–24 or non-Decree-93
  charity causes), stops stamping `>90 ngày` warning badges onto donor-facing
  SVG/PNG posters and social captions, and removes remaining `Zero-Custody` and
  `(RAM)` jargon on `/tao-poster-qr` and `/de-xuat-csr` (`#795` / `#830`,
  `ea585835`).
- `campaign-preflight.ts` & AI Preflight Coach Decree 93 Article 8.2 Alignment:
  aligns preflight timeline checks, deterministic story outline, FAQ #3, the
  Decree 93 disclosure snippet, and AI coach prompt guidance
  (`preflight-service.ts`) from `Khoản 2 Điều 17` to `Khoản 2 Điều 8` with
  accurate disaster, epidemic, and incident scoping while citing
  `Khoản 1 & 2 Điều 17` alongside `Khoản 5 Điều 6`, `Khoản 7 Điều 9`, and
  `Khoản 2 Điều 8` on receiving-timeline commitments (`#831` / `#833`,
  `2c8e5930`).
- Plain Vietnamese Copy & Truthful Decree 13 Disclosures on `/kiem-tra-sao-ke`:
  eliminates remaining user-facing `BigInt`, `RAM`, `PII`, `Web Crypto`,
  `64 ký tự hex`, `byte gốc`, and `digital PDF` engineering jargon across
  rendered UI copy, `<InfoTip>` disclosures, `aria-live` announcements, the A4
  print verification view-model (`toPlainVietnamesePrintModel`), metadata, and
  `FAQPage` JSON-LD on `/kiem-tra-sao-ke` while preserving 100% accurate Decree
  13/2023/NĐ-CP disclosures for browser-local statement parsing on
  `/kiem-tra-sao-ke` and ephemeral non-stored AI Vision analysis on
  `/kiem-tra-ai` (`#828` / `#832`, `d04e08e2`).
- Give v43 Docs Sync: syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7 only) through Give v43 (`PR #826`,
  `30c98e0a`) (`#827` / `#829`, `d58d7cec`).

### Give v43 (2026-12-17)

Changes on `dev` since Give v42 (`78547d51`, `/kiem-tra-sao-ke` O(n) Date
Extraction & Decree 13 Privacy Hardening, Browser-Local `sessionStorage` Launch
Draft Handoff & Dotted-Phone Date Bypass Fix, Public Backer Pledge Preview &
Dynamic Campaign OG on `/chien-dich/[slug]/dong-hanh`, Sitewide
`/kiem-tra-sao-ke` Discovery, Plain-Language Trust Polish, 44px Mobile Toolbars
& Vietnamese 301 Aliases, and Give v42 Docs Sync — 100% App & Docs release,
zero database schema changes, zero new npm dependencies):

- `/kiem-tra-sao-ke` O(n) Single-Pass Date Extraction & Decree 13 Privacy
  Hardening: optimizes CSV export date extraction and A4 print preparation to
  single-pass `O(n)`, enforces strict `GV-DEMO-` boundaries closing glued phone,
  CCCD, and bank-account PII leaks across `privacy-masker.ts`,
  `reconciliation-matcher.ts`, and CSV exports, enforces checksum-valid mod-31
  `GV` codes on local-file exports, converts valid ISO 8601 `±HH` offsets to
  Vietnam `UTC+7` while failing closed on truncated offsets, clarifies Zero-Memo
  and conditional sample A4 QR copy, and reuses Firefox-safe
  `triggerBlobDownload` (`#818` / `#822`, `d5718348`).
- Zero-PII Browser-Local `sessionStorage` Launch Draft Handoff & Dotted-Phone
  Date Bypass Fix: moves pre-launch campaign draft title handoff from
  `/nghi-dinh-93` and `/du-toan` into `/tao-chien-dich` to same-tab
  browser-local `sessionStorage` (`writeLaunchDraftSession`,
  `readLaunchDraftSession`, `clearLaunchDraftSession` with 2-hour TTL and
  hydration-safe `useSyncExternalStore`, zero `?title=` in generated
  `/tao-chien-dich` or `/auth/login?return_path=` URLs, and legacy `?title=` URL
  scrubbing via `history.replaceState`), and tightens `SAFE_CALENDAR_DATE_RE`
  boundaries in `Decree93ChecklistClient` so dotted/dashed/spaced phone numbers
  cannot bypass PII scrubbing (`#819` / `#823`, `8760c6cc`).
- Public Backer Pledge Preview & Dynamic Campaign OpenGraph Metadata on
  `/chien-dich/[slug]/dong-hanh`: serves HTTP 200 `PublicPledgePreview`
  (`PublicPledgePreview.tsx`) to unauthenticated visitors on public `back`
  campaigns with truthful status and reward-tier summaries, `0 ₫` upfront
  guarantee `<InfoTip>` progressive disclosure, and safe DOS.Me login
  `return_path` (preserving open `?tier=` and DB-verified `?ref=`), adds dynamic
  campaign OpenGraph/Twitter metadata (`robots: noindex, nofollow`), and
  enforces strict fail-closed privacy and campaign-kind boundaries for private,
  draft, `give`, or closed campaigns (`#820` / `#824`, `9f34b26c`).
- Sitewide `/kiem-tra-sao-ke` Discovery, Plain-Language Trust Polish, 44px
  Mobile Toolbars & Vietnamese 301 Aliases: links `/kiem-tra-sao-ke` across
  `SiteFooter`, `/minh-bach`, and `/chien-dich/[slug]/sao-ke`, removes remaining
  engineering jargon across `/doanh-nghiep`, `/minh-bach`, and `/gioi-thieu`
  (with truthful Decree 13 ephemeral AI Vision analysis disclosure for
  `/kiem-tra-ai`), enforces `44px` (`max-sm:min-h-11`) mobile toolbar touch
  targets, polishes `/to-chuc` card hover states and bottom bridge, and adds 4
  root-only Vietnamese HTTP 301 aliases (`/ve-give`, `/sao-ke`, `/huong-dan`,
  `/dong-hanh`) (`#821` / `#825`, `60a64b7e`).
- Give v42 Docs Sync: syncs `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7 only) through Give v42 (`PR #815`,
  `78547d51`) (`#816` / `#817`, `c85e08ab`).

### Give v42 (2026-12-17)

Changes on `dev` since Give v41 (`ec98652d`, `/kiem-tra-sao-ke` Decree 13
Export & A4 Print Hardening, Unified Firefox-Safe Downloads & 1-Tap Mobile Web
Share Level 2, `/don-vi-to-chuc` Plain-Language Copy & Zero-PII `/nghi-dinh-93`
Launch Bridges, `?ref=` Match Attribution & Funnel Sanitizer Fixes, and Give
v40.3/v41 Docs Sync — 100% App & Docs release, zero database schema changes,
zero new npm dependencies):

- `/kiem-tra-sao-ke` Decree 13 Export Hardening & Truthful A4 Verification Print
  Sheet: enforces canonical `DD/MM/YYYY` date-only emission with Vietnam `UTC+7`
  offset conversion (preventing mis-mapped text-column leaks and UTC off-by-one
  calendar shifts), masks glued labeled IDs (`SDT09...`, `STK1903...`, `TK...`,
  `CCCD...`) with sliding-window mod-31 `GV` checksum protection, adds an opt-in
  Strict Zero-Memo CSV toggle with `<InfoTip>`, renders a single-QR truthful
  independent-checker A4 verification card, captures synchronous `flushSync` +
  `beforeprint` print timestamps, and binds the Web Crypto SHA-256 fingerprint
  atomically to the active reconciliation result (`#807` / `#814`, `68fd83b9`).
- Unified Firefox-Safe DOM-Attached Downloads & 1-Tap Mobile Web Share Level 2:
  centralizes Firefox-safe DOM-attached blob downloads in
  `apps/web/src/lib/client-download.ts` and upgrades viral cards and posters
  with hydration-safe 1-tap mobile Web Share Level 2
  (`navigator.canShare({ files })`, `AbortError`-safe) across `SaveQrButton`,
  `canvas-cards`, `ThankYouCardButton`, `QrPosterModal`, `PosterStudioClient`
  (PNG + SVG), and `VerificationCardModal` (`#808` / `#811`, `2708f24a`).
- `/don-vi-to-chuc` Plain-Language Copy & Zero-PII `/nghi-dinh-93` Launch
  Bridges: removes raw engineering jargon from `/don-vi-to-chuc` and
  `PartnerFaqAccordion` per `DESIGN.md` v2, connects the
  `OrganizerFeeComparison` selected goal directly to `/tao-chien-dich` and
  `/du-toan`, adds a zero-PII launch bridge on `/nghi-dinh-93` (preserving bare
  VND amounts while scrubbing labeled 6+ digit accounts, glued IDs, phones, and
  emails, and excluding organizer or bank PII from URLs), and adds a
  `/nghi-dinh-93` shortcut to `/tao-chien-dich` `SupportToolsBar` (`#809` /
  `#812`, `f12ecb04`).
- `?ref=` Match Chip Attribution, 13-Digit Donation Bound, PII Sanitizer
  Hardening & Deadline-Aware Launch Kit: preserves `?ref=` ambassador
  attribution on `SponsorMatchCard` chips without SSR hydration mismatch, aligns
  13-digit `MAX_DONATION` (`1_000_000_000_000`) in `DonateForm`, scrubs glued
  bank-account digits in `/du-toan` and launch-kit prefills, blocks formatted
  international phone numbers in `csr-funnel.ts`, prevents false error clearing
  in `PilotInquiryFormClient`, and makes `organizer-launch-kit.ts` deadline- and
  `payments_stopped_at`-aware (`#810` / `#813`, `3e95f10b`).
- Give v40.3 & Give v41 Docs Sync: syncs `CHANGELOG.md`,
  `docs/Platform-Roadmap.md`, and `docs/Give-Technical-Design.md` (Section 7
  only) through Give v40.3 (`PR #792`, `0b883e8c`) and Give v41 (`PR #804`,
  `ec98652d`) (`#805` / `#806`, `f0af15fb`).

### Give v41 (2026-12-16)

Changes on `dev` since Give v40.3 (`0b883e8c`, 1:1 Sponsor Match -> `DonateForm`
Live Impact Bridge & Mobile Native VietQR Share, `/kiem-tra-sao-ke` Web Crypto
SHA-256 + Decree 13 PII-Redacted CSV + Decree 93 A4 Print Certificate,
`/du-toan` -> `/tao-chien-dich` Budget Bridge & `#lan-toa` Campaign Launch Kit,
and Zero-PII CSR 1:1 Funnel + `/u/[handle]` Share Bar + 8-Surface Custom-Host
Origin Normalization — 100% App-only release, zero database schema changes, zero
new npm dependencies):

- 1:1 Sponsor Match -> `DonateForm` Bridge, Live Impact Preview, Progressive
  `<InfoTip>` Copy & Mobile Native VietQR Share: connects the `SponsorMatchCard`
  1:1 matching calculator CTA directly to `DonateForm` via sanitized
  `?amount=<vnd>#ung-ho` and a same-page `give:prefill-donate-amount` custom
  event without reload, renders a calm 1-line `aria-live="polite"` 1:1 sponsor
  match and non-double-counted milestone impact preview above the submit CTA,
  moves multi-sentence anonymous and message helper paragraphs into progressive
  `<InfoTip>` / `<Field info>` disclosures, upgrades `SaveQrButton` with mobile
  native Web Share Level 2 VietQR PNG sharing (`navigator.canShare({ files })`)
  with `AbortError`-safe cancellation and PNG download fallback, and adds a
  1-tap `"Sao chép đủ thông tin"` action in `TransferDetails` (`#796` / `#802`,
  `c7f0f0b3`).
- `/kiem-tra-sao-ke` Offline Web Crypto SHA-256 Fingerprint, Decree 13
  PII-Redacted CSV Export & Decree 93 A4 Portrait Print Certificate: computes an
  offline Web Crypto SHA-256 reconciliation fingerprint without blocking initial
  ledger rendering, adds a Decree 13 PII-redacted UTF-8 BOM CSV export with Blob
  URL cleanup on unmount, and injects route-scoped monochrome-friendly Decree
  93/13 A4 portrait print rules (`DECREE_93_A4_PRINT_CSS`,
  `decree93-report-root`, `VerificationQrCard`) on `/kiem-tra-sao-ke` (`#797` /
  `#803`, `e6f21a54`).
- `/du-toan` -> `/tao-chien-dich` Budget Bridge & In-Workbench Campaign Launch
  Kit (`#lan-toa`): bridges `BudgetPlannerClient` on `/du-toan` directly into
  `/tao-chien-dich` via `buildLaunchReturnPath` (prefilling campaign kind,
  PII-scrubbed title, and exact VND goal alongside 1-click Markdown budget
  copy), adds `CampaignLaunchKitPanel` (`#lan-toa`) on `/me/campaigns/[id]` for
  public campaigns with strict `#264` `content_only` co-organizer safety,
  `isPrintablePosterEligible` and `/sao-ke` gating, `resolveDisplayOrigin`
  canonical URLs, and 3 Vietnamese outreach templates, and links `AnalyticsTab`
  `GoalPacingCard` (`needs_push`) directly to `/me/campaigns/[id]#lan-toa`
  (`#798` / `#800`, `5c566cd1`).
- Zero-PII CSR 1:1 Scenario Funnel, `/u/[handle]` Share Bar & 8-Surface
  Custom-Host Origin Normalization: connects the zero-PII CSR 1:1 scenario
  funnel across `/doanh-nghiep` (`SponsorMatchCalculator` ↔
  `PilotInquiryFormClient` `#dang-ky`) and `/de-xuat-csr` (`CsrProposalClient`)
  under a strict 6-key Decree 13 non-PII allowlist (`sector`, `cap`, `goal`,
  `ratio`, `title`, `days`), renders `ShareButtons` on `/u/[handle]` with a
  zero-PII scorecard summary and allowlisted `organizer_profile` GA4 share
  surface, and standardizes hydration-safe `resolveDisplayOrigin` +
  `useSyncExternalStore` across all 8 remaining client share, embed, poster, and
  invite components (`ShareButtons`, `EmbedWidgetPanel`,
  `OrganizerEmbedDisclosure`, `QrPosterModal`, `AmbassadorLinkDialog`,
  `MyAmbassadorLinksSection`, `CampaignUpdatePermalinkButton`,
  `CreateInviteForm`) (`#799` / `#801`, `be4bfec3`).

### Give v40.3 (2026-12-16)

Changes on `dev` since Give v40.2 (`91d99c3b`, Custom-Host Receipt/Tracking
Origin Normalization, Campaign Detail Modal & Organizer AI Coach Bundle
Code-Splitting, and Give v40.2 / `#254` SES Prod / `#23` Beta M1 E2E Docs Sync —
100% App & Docs release, zero database schema changes, zero new npm
dependencies):

- Custom-Host Origin Normalization on Verified Receipts & Tracking Links: adds
  `resolveDisplayOrigin` (`apps/web/src/lib/auth/origin.ts`) paired with
  hydration-safe client upgrades on `VerifiedReceiptCard`,
  `VerifiedPledgeReceiptCard`, `TrackingLinkButton`, and `ThankYouCardButton` so
  active custom hosts (such as `https://beta.give.vn` and `https://give.vn`) win
  over `*.vercel.app` preview aliases (`#785` / `#789`, `26513778`).
- Campaign Detail Modal & Organizer AI Coach Bundle Code-Splitting (`>330 KB`):
  code-splits `QrPosterModal`, `AmbassadorLinkDialog`, `EmbedWidgetPanel`, and
  signed-in `ReportCampaignForm` via `next/dynamic` (`ssr: false`) with direct
  hover/focus `import()` preloading and zero-JS static `<details>` for
  signed-out guests on `/chien-dich/[slug]`, isolates the 3 organizer AI Coaches
  (`>330 KB`: `CampaignPreflightAssistant`, `CampaignUpdateAssistant`,
  `ClosingImpactAssistant`) behind `LazyOrganizerCoaches` on
  `/me/campaigns/[id]`, and tightens `SampleProjectCover` responsive `sizes`
  (`#786` / `#790`, `2ebd8860`).
- Give v40.2, `#254` AWS SES Production & `#23` Beta M1 E2E Docs Sync: syncs
  `CHANGELOG.md`, `docs/Platform-Roadmap.md`, and
  `docs/Give-Technical-Design.md` (Section 7) through Give v40.2 (`91d99c3b`),
  `#254` AWS SES Production live delivery closure, and `#23` Beta M1 automated
  E2E acceptance verification (`#787` / `#788`, `e9f4d41b`).

### Give v40.2 (2026-12-16)

Changes on `dev` since Give v40.1 (`1166552c`, Core Web Vitals Font/Bundle/INP
Optimization, Server DB Waterfalls & Public OG CDN Cache Fixes, Public SEO
301s/Sitemap/JSON-LD/Hero LCP & Give v40.1 Docs Sync — 100% App & Docs release,
zero database schema changes, zero new npm dependencies):

- CWV Font Preload Removal, 80 KB Homepage Bundle Trim & 5K-Row Search INP:
  sets `preload: false` on `Be_Vietnam_Pro` in `apps/web/src/app/layout.tsx`
  (eliminating 8 competing `.woff2` `Link` preloads ahead of Hero LCP images
  while preserving `display: "swap"` and metric-adjusted fallback), extracts
  slim `demo-campaign-cards.ts` (`~3.4 KB`) so `SampleShowcaseStrip` and
  `SampleCampaignCard` no longer pull the `82.6 KB` `demo-campaign.ts` dataset
  into the `/` client bundle, precomputes Decree 13 masked descriptions and NFD
  search haystacks once during `analyzeStatementGrid` paired with
  `useDeferredValue(searchQuery)` in `StatementCheckerClient.tsx` for responsive
  5,000-row typing, adds matching hero `<ViewTransition>` on `/trai-nghiem`,
  narrows eager LCP priority on `/u/[handle]` to `index === 0`, and lazy-loads
  `Markdown` preview via `next/dynamic` (`ssr: false`) in
  `MarkdownEditorField.tsx` (`#776` / `#781`, `7e727e3c`).
- Server DB Waterfalls (`5 -> 2` Hops), 300s Cached Categories & 4 Public OG CDN
  Bypass Fixes: parallelizes chunked `campaigns` `CARD_COLUMNS` reads and
  `listCampaignOrganizers` via `Promise.all` inside `listPublicCampaigns()`,
  adds zero-cookie 300s `unstable_cache` `loadCachedPublicCategories()`
  (`give-public-categories-v1`, rethrowing DB errors so failed reads are never
  cached) across `/chien-dich`, `/danh-muc`, and `/danh-muc/[slug]`, runs
  category and campaign discovery concurrently on default `/chien-dich` landing
  (`5 -> 2` DB hops) with single-card `priority={index === 0}`, and exempts
  `/chien-dich/opengraph-image`, `/danh-muc/opengraph-image`,
  `/danh-muc/[slug]/opengraph-image`, and `/to-chuc/opengraph-image` in
  `apps/web/src/proxy.ts` so public OpenGraph routes bypass session rotation and
  emit zero `Set-Cookie` headers (`#777` / `#782`, `6205439b`).
- Legacy `/kham-pha` 301s, Complete Dossier Sitemap, `/tao-chien-dich` OG,
  `Organization`/`Project` JSON-LD & Hero LCP/ViewTransition: adds permanent
  HTTP `301` redirects from `/kham-pha` and `/explore` to `/chien-dich` in
  `apps/web/next.config.ts`, expands `sitemap.ts` with
  `/chien-dich/<slug>/cap-nhat`, `/chien-dich/<slug>/bao-cao`
  (`isPublicStatus`), and `/u/<handle>/report` (verified handles), exports
  Vietnamese OpenGraph/Twitter share metadata on ungated `/tao-chien-dich`
  (preserving `robots: { index: false }`), emits `Organization` JSON-LD on `/`
  and Decree 13-safe zero-PII `WebPage`/`Project` JSON-LD on
  `/chien-dich/[slug]` via `safeJsonLd`, and isolates `FeaturedReceipt` as sole
  LCP priority on `/` while adding `fetchPriority="high"`, matching hero
  `<ViewTransition>`, and `<ImpactReportSkeleton />` CLS protection above
  `#sao-ke` on `/chien-dich/[slug]` (`#778` / `#783`, `9065e58a`).
- Give v39B–v40.1 Changelog, Roadmap & Living Architecture Sync: syncs
  `CHANGELOG.md`, `docs/Platform-Roadmap.md`, `docs/Give-Technical-Design.md`
  (Sections 1, 6, 7, and 9, keeping money/ledger/RLS Sections 2–5 and Section 8
  untouched), and `README.md` through Give v40.1 (`1166552c`) (`#779` / `#780`,
  `ca4b508a`).
- M1 Beta Automated End-to-End Acceptance Walkthrough Verified (`#23`):
  verified live on `https://beta.give.vn` (`6205439b`, Supabase Beta
  `oyajkbadsykigtfrpdpg`) with `0` console/HTTP errors across anonymous guest
  donation `GVX7SRUTY` (`50.000 ₫`) -> first-party inline SVG VietQR ->
  `mbbank_csv` statement import (`imported: 1`) -> automatic reference match
  (`auto_reference`, ledger entry `#82`) -> `/donations/GVX7SRUTY` `Đã nhận`
  receipt -> `/chien-dich/xay-diem-truong-ban-dao-ha-giang/sao-ke` totals
  (`351.000.000 ₫ -> 351.050.000 ₫`) -> closed-campaign WebP disbursement
  evidence -> live PostgREST `listUnmatched` embedded filter verification
  (`#23` remains open strictly for JOY's real Techcombank Business sample
  `#17` / `#46`).

### Give v40.1 (2026-12-16)

Changes on `dev` since Give v40 (`a4e27651`, Vercel Singapore `sin1` Region TTFB
Optimization, Homepage Waterfall Removal & Free Deterministic Statement Summary
Degradation — 100% App-only release, zero database schema changes, zero new npm
dependencies):

- Pin Vercel Functions to Singapore (`sin1`) & Remove Homepage Categories
  Waterfall: pins `"regions": ["sin1"]` in `apps/web/vercel.json` (co-located
  with Production Supabase in `ap-southeast-1`), eliminates the sequential
  `listCategories` query before parallel discovery RPCs on `/`, and removes
  dead `export const revalidate = 300` exports on dynamic pages (`/danh-muc`,
  `/danh-muc/[slug]`, `/minh-bach`, `/to-chuc`) while preserving data-layer
  `unstable_cache` caches and all 11 cron schedules (`#766` / `#774`,
  `e1066481`).
- Free Deterministic Statement Summary Degradation on Global Cap or Store Error:
  updates `POST /api/statement-checker/ai-summary` and
  `statement-summary-service.ts` so unconfigured DOS Claw skips the 300/day
  global AI cap (`includeGlobalCap: false`), and `global` cap exhaustion or
  `store_unavailable` degrades gracefully to the free deterministic Vietnamese
  summary engine (`HTTP 200`, `provider: "deterministic"`, `$0` Vercel AI
  Gateway spend) while preserving per-client `429` abuse protection (`#767` /
  `#773`, `0f381a65`).

### Give v40 (2026-12-16)

Changes on `dev` since Give v39B (`d907fd5c`, Two-Stage GCP `dos-ci` Prebuilt
Vercel Pipeline, `DESIGN.md` v2 5-Wave Modern UI/UX Overhaul, Decree 93 A4
Print/PDF QR Letterhead & Decree 13 Allowlisted GA4 Public Events — 100% App &
CI release, zero database schema changes, zero new npm dependencies):

- Two-Stage GCP `dos-ci` Prebuilt Vercel Pipeline & Branch Whitelist: adds
  `.github/workflows/deploy-vercel-prebuilt.yml` and
  `scripts/vercel_prebuilt.py` (zero-secret Stage 1 `vercel build --standalone`
  on GCP `dos-ci` runners → protected-environment Stage 2
  `vercel deploy --prebuilt` on `dev`/`main` pushes and `workflow_dispatch`
  only) and enforces `"git.deploymentEnabled"` branch whitelisting (`main` and
  `dev` only) in `apps/web/vercel.json` (`#747` / `#749`, `de25c30a`).
- Wave 1A — `DESIGN.md` v2, Modern CSS Motion Foundation & Responsive
  Bottom-Sheet: upgrades `DESIGN.md` to v2 with semantic motion and elevation
  tokens (`--ease-out-quart`, `linear()` spring,
  `interpolate-size: allow-keywords`, smooth `details::details-content`,
  Vietnamese-diacritic-safe underlines, directional shimmer skeletons,
  `Textarea` `field-sizing: content`, and `prefers-reduced-motion` /
  `@media print` hard-off safeguards) and adds responsive mobile bottom-sheet
  presentation on `Dialog` / `ModalDialog` (`#750` / `#752`, `29b403a1`).
- Wave 1B — Mobile Header/Search Drawers, Tab Edge-Fades, Card Elevation &
  `dvh`/Print Hygiene: fixes mobile `SiteHeader` / `Disclosure` menu and search
  drawers (`bg-bg` + `backdrop-blur-xl` + ref-counted body scroll lock), adds
  horizontal edge-fades on `ScrollRow` / `Tabs`, restores Tailwind v4
  `focus-visible:outline-solid` rings, refines `CampaignCard` hover depth, and
  enforces `min-h-dvh`, `tabular-nums`, and print layout hygiene (`#751` /
  `#753`, `7e98d60b`).
- Wave 2A — `<Suspense>` Below-Fold Campaign Streaming & Conservative Public
  `SpeculationRules`: extracts below-the-fold `/chien-dich/[slug]` data
  fetching into lazily-memoized `CampaignBelowFoldSections.tsx` (11
  `<Suspense>` shimmer boundaries breaking the 29-query waterfall with
  rejection-safe single-flight loaders) and adds conservative public-only
  `SpeculationRules` (omitted on `/embed/*` and excluding private, export,
  report, and API routes) (`#758` / `#764`, `ef05fa3d`).
- Wave 2B — Instant Shimmer Route Skeletons & `<16ms` `useOptimistic`
  Wish/Follow: adds 7 pure Server Component shimmer `loading.tsx` route
  skeletons and upgrades `WishHeartButton` and `FollowButton` with instant
  `<16ms` React 19 `useOptimistic` feedback (`#754` / `#756`, `84ae8393`).
- Wave 3 — React 19 `<ViewTransition>` Morphs, Scroll-Driven Header &
  `@container/card` Cards: adds Next.js 16.5 native React 19.3
  `<ViewTransition>` shared-element morphs across `CampaignCard`,
  `SampleCampaignCard`, `CampaignGallery`, and `TabNav`, pure-CSS
  `@supports (animation-timeline: scroll())` translucent `SiteHeader` elevation
  and 2px `ReadingProgress`, smooth 500ms `Progress` indicator transitions, and
  `@container/card` responsive card/embed queries preserving
  `grid-rows-subgrid` (`#759` / `#763`, `6e28e70d`).
- Wave 4A — Above-the-Fold `/kiem-tra-sao-ke` Dropzone & 9 Bank Quick-Chips:
  elevates the browser-local statement dropzone and 9 NAPAS bank quick-chips
  above the fold on `/kiem-tra-sao-ke`, removes premature pre-dropzone share
  chrome and repeated copy walls, and consolidates Decree 13 disclosures into
  compact `<InfoTip>` triggers (`#755` / `#757`, `72a94a63`).
- Wave 4B — Homepage Hero & Money-Flow Overhaul and `/chien-dich` Consolidated
  Filter Bar: upgrades `/` Hero with 16:9 editorial photography inside
  `FeaturedReceipt` and a 3-step `MoneyFlowDiagram`, consolidates `/chien-dich`
  filters into a single desktop row paired with a mobile `ExploreFilterSheet`
  bottom sheet, and hardens `"Đang gây quỹ"` `ends_at` filtering + top-up
  pagination (`#760` / `#762`, `ee3f7476`).
- Wave 4C — `/trai-nghiem` Sticky Fundraising Layout & Ungated `/tao-chien-dich`
  Step 1 Public Preview: overhauls `/trai-nghiem` with an 8/4 sticky
  fundraising layout, `DemoMobileActionBar`, and dynamic `?du-an=...`
  `generateMetadata` titles, and ungates `/tao-chien-dich` Step 1 for public
  preview before DOS.Me OAuth sign-in with validated `buildLaunchReturnPath`
  handoff (`#761` / `#765`, `0e6fe3d8`).
- Wave 5A — Decree 93/2021 A4 Print/PDF Upgrade & SVG QR Verification
  Letterhead: adds shared pure-SSR `PrintVerificationHeader` with crisp vector
  verification QR, official Decree 93 document headers, sanitized canonical
  origins, and range-safe `maskDecree13Text` PII scrubbing across
  `/chien-dich/[slug]/sao-ke` and `/chien-dich/[slug]/bao-cao` (`#768` /
  `#770`, `2610b5cb`).
- Wave 5B — Decree 13 Allowlisted GA4 Public Events: adds `recordGaPublicEvent`
  emitting strictly allowlisted, zero-PII GA4 interaction events across
  `ShareButtons`, `ReportToolbar` / `PrintStatementButton`,
  `ExploreFilterSheet`, and `StatementCheckerClient`, strictly suppressed
  outside Production and on `/embed/*`, `/me/*`, `/admin/*`, `/auth/*`,
  `/donations/*`, and `/invites/*` (`#769` / `#771`, `8da3b2fe`).

### Give v39B (2026-12-15)

Changes on `dev` since Give v39A (`c8acd655`, 1-Click Zero-PII AI Statement
Summary, Pre-Submission AI Campaign Coach, DOS Claw Readiness Diagnostics,
Privacy-Hardened Production GA4 & Sample Card Meta Polish — 100% App & Docs
release, zero database schema changes, zero new npm dependencies):

- 1-Click Zero-PII AI Statement Summary Card: adds
  `POST /api/statement-checker/ai-summary`, `statement-summary-service.ts`, and
  `StatementAiSummaryCard.tsx` on `/chien-dich/[slug]/sao-ke` (server-fetched
  authoritative `MoneyTotals` and breakdowns) and `/kiem-tra-sao-ke` (strictly
  zero-PII client aggregates with forbidden-PII key rejection), routed through
  DOS Claw with `$0` deterministic Vietnamese fallback (`#738` / `#743`,
  `361463ba`).
- Pre-Submission AI Campaign Coach 1-Tap FAQ Drafts, Decree 93 Disclosure
  Snippet & Editor Bridge: extends `POST /api/campaigns/ai-preflight`
  (`faqCount` clamping, `suggestedFaqs`, `decree93DisclosureSnippetVi`), adds
  1-tap FAQ prefill and non-destructive Decree 93 disclosure append with
  duplicate guard + Undo in `CampaignPreflightAssistant.tsx`, and wires an
  editor bridge CTA from `AiPrecheckCard.tsx` to `#campaign-preflight-assistant`
  on `/me/campaigns/[id]` (`#739` / `#742`, `ddc28766`).
- Zero-Secret DOS Claw Production Cutover Diagnostics & Give v38.1–v39A Docs
  Sync: adds pure `diagnoseDosClawReadiness` in
  `apps/web/src/server/ai-screening/dosclaw-client.ts` (validating all 6
  `DOSCLAW_*` vars and `GIVE_ASSISTANT_SESSION_SECRET` with single-line `\n`
  PEM normalization and zero secret leakage) and syncs `CHANGELOG.md` and
  `docs/Platform-Roadmap.md` through Give v38.1–v39A (`#740` / `#741`,
  `559ca601`).
- Privacy-Hardened Production-Only Google Analytics 4 (GA4): adds
  `GoogleAnalytics.tsx` (`NEXT_PUBLIC_GA_MEASUREMENT_ID`) restricted strictly
  to Production with `anonymize_ip`, disabled Google Signals and ad
  personalization, query-string stripping, full suppression on `/embed/*`,
  `/donations/*`, `/invites/*`, `/me/*`, `/admin/*`, and `/auth/*`, and updated
  Decree 13 disclosures on `/bao-mat` (`#744` / `#745`, `ecb13570`).
- Sample Campaign Card Metadata Deduplication: deduplicates
  `"Đã tổng kết NĐ93"` card metadata and sets `daysRemainingLabel` on sample
  project `anh-sang-hoc-duong` (`#736` / `#746`, `c802d58b`).

### Give v39A (2026-12-15)

Changes on `dev` since Give v38.1 (`23b15f80`, Organizer `/me/statements`
47-Bank NAPAS Auto-Detection & Preflight Preview, 1-Click Zalo/Copy Share Bar &
100% Public Route OpenGraph Coverage, and 3-Step `/tao-chien-dich` Launch
Stepper + 4-Stage Readiness & Live VietQR Donor Card Preview — 100% App-only
release, zero database schema changes, zero new npm dependencies):

- 3-Step Campaign Launch Stepper on `/tao-chien-dich`, 4-Stage Readiness Card &
  Live VietQR Donor Card Preview on `/me/campaigns/[id]`: adds a 3-step visual
  launch stepper on `/tao-chien-dich`, upgrades `campaign-readiness.ts` and
  `CampaignReadinessCard.tsx` into a 4-stage progression with refined profile
  stage detection and `#264` co-organizer stage-4 label awareness, and renders a
  live VietQR donor card preview (`buildDonationPayload`) inside
  `/me/campaigns/[id]` (`#732` / `#734`, `cfa7682c`).
- Organizer `/me/statements` 47-Bank NAPAS Auto-Detection, Dropzone & Preflight
  Preview: upgrades `/me/statements` (`UploadForm.tsx`, `actions.ts`, `page.tsx`)
  and `server/channels/statement-import/pipeline.ts` + `registry.ts` with
  client-side 47-bank NAPAS auto-detection on file selection, drag-and-drop
  statement dropzone, preflight row and running-balance preview before upload,
  automatic reset of manual bank override on receiving-account switch, and
  server-side cross-bank mismatch guards (`#730` / `#733`, `d7a546f3`).
- 1-Click Zalo / Copy Link Share Bar & 100% Public Route OpenGraph Coverage:
  upgrades `ShareButtons.tsx` with 1-click Zalo share, Facebook share, Web Share
  API, and instant copy-link feedback across public campaign, statement,
  transparency report, organizer portfolio, and `/kiem-tra-sao-ke` surfaces, and
  adds dynamic 1200×630 PNG `opengraph-image.tsx` routes and `og-cards.ts`
  models for `/chien-dich`, `/danh-muc`, `/danh-muc/[slug]`, and `/to-chuc` plus
  canonical `openGraph` metadata across `/bao-mat`, `/dieu-khoan`, `/lien-he`,
  `/chien-dich/[slug]/sao-ke`, `/chien-dich/[slug]/bao-cao`, and
  `/u/[handle]/report` (`#731` / `#735`, `e4aef20d`).

### Give v38.1 (2026-12-15)

Changes on `dev` since Give v38 (`eacd3d12`, Transfer Instructions Vietnamese
Bank Name Display & Give v38 Release Changelog Sync — 100% App & Docs release,
zero database schema changes):

- Transfer Instructions Bank Name Display & Changelog Sync: displays
  human-readable Vietnamese bank names via `bankLabel(bankBin)` alongside the
  NAPAS BIN in `TransferDetails.tsx` with a safe fallback for unknown BINs, and
  syncs `CHANGELOG.md` through Give v38 on Production (`#727`, `#17` / `#728`,
  `bd894a65`).

### Give v38 (2026-12-15)

Changes on `dev` since Give v37A (`85f84ae2`, Public `README.md` Visual Overhaul
& Live DOS Claw `Give AI Beta` Timeout / Knowledge Tuning — 100% App & Docs
release, zero database schema changes, zero new npm dependencies):

- Public `README.md` Visual Overhaul & GitHub Repository Info Refresh: revamps
  `README.md` into a concise visual product showcase featuring a dark-emerald
  Hero Banner (`docs/assets/banner.jpg`) and 4 live `https://give.vn`
  screenshots (`docs/assets/home-hero.jpg`, `docs/assets/campaigns-grid.jpg`,
  `docs/assets/statement-checker.jpg`, `docs/assets/ai-trust-checker.jpg`),
  shields.io status/stack badges, a Mermaid zero-custody architecture diagram,
  Quick Start, and collapsible env/docs references linking full release history
  to `CHANGELOG.md`, paired with a GitHub repository description/topics/homepage
  update (`#722` / `#725`, `e6313d3f`).
- Live DOS Claw (`Give AI Beta`) 60s Buffered Timeout, `maxDuration = 90`,
  Vietnamese Knowledge Primer & Cross-Lambda Session Secret: raises the buffered
  DOS Claw turn timeout to 60s (`DOSCLAW_BUFFERED_TURN_TIMEOUT_MS`), exports
  `maxDuration = 90` across all 7 AI API routes and 3 AI Server-Action pages
  (`/kiem-tra-ai`, `/me/campaigns/[id]`, `/admin/ai-screening`), adds factual
  Vietnamese `GIVE_KNOWLEDGE_PRIMER_VI` grounding in
  `apps/web/src/server/dosclaw-chat/chat-service.ts`, and configures/documents
  cross-Lambda `GIVE_ASSISTANT_SESSION_SECRET` and `DOSCLAW_*` env vars in
  `apps/web/.env.example` (`#723` / `#724`, `7d404ce0`).

### Give v37A (2026-12-15)

Changes on `dev` since Give v36 (`f1eb6adc`, Durable Cross-Instance AI Rate
Limiting, Global Daily Caps, 4 Vercel Edge WAF `429` Rules & `$0` Vercel AI
Gateway Spend):

- Shared Durable Cross-Instance AI Rate Limiter, Global Daily Caps & Public AI
  Hardening: adds `apps/web/src/server/rate-limit/ai-rate-limit.ts` backed by
  paired `DOS/DOS.Me#2739` / PR `#2740` migration
  `20270112020000_give_ai_rate_limit_rpc.sql` (atomic
  `give.consume_ai_rate_limit` RPC and HMAC-hashed `give.rate_limit_counters`),
  unifies HMAC secret resolution with fail-closed `503` in Production/Preview,
  hardens all 4 anonymous AI entry points (`/api/ai-checker/scan-image`,
  `/api/statement-checker/ai-map-columns`, `/kiem-tra-ai`,
  `/api/assistant/sessions` & `/api/assistant/messages`) with per-client probe
  throttling that does not burn the global daily cap, and pairs with 4 Vercel
  Edge Firewall WAF `429` rate-limit rules on `metados/give` (`#685` / `#717`,
  `0924d6b1`).
- Authenticated Organizer & Staff AI Endpoints Migration to Shared Durable
  Limiter & Daily Caps: migrates all 4 authenticated AI endpoints
  (`/api/campaigns/ai-preflight`, `/api/campaigns/disbursement-ai-check`,
  `/api/campaigns/update-ai-check`, `/api/campaigns/impact-report-ai-check`) and
  admin/precheck actions onto the shared durable limiter with two-phase `dryRun`
  and PostgREST JWT verification before quota consumption, env-backed daily
  caps, and server-provided Vietnamese `429`/`503` message propagation across
  all 4 assistant UIs (`#716` / `#719`, `7670e055`).
- Zero Vercel AI Gateway Spend (`$0` Vercel AI Gateway): removes automatic
  Vercel AI Gateway (`VERCEL_OIDC_TOKEN` / `AI_GATEWAY_API_KEY`) fallback across
  all 7 AI modules (`ai-auditor.ts`, `image-scanner.ts`, `screening-engine.ts`,
  `preflight-service.ts`, `update-coach.ts`, `impact-coach.ts`,
  `receipt-reader.ts`, `ai-column-mapper.ts`), routing strictly through DOS Claw
  or deterministic local fallback (`#718` / `#720`, `ea5ed0f5`).

### Give v36 (2026-12-14)

Changes on `dev` since Give v35 (`3a8f3a81`, 1-Click Decree 93 Audit Dossier
`.zip` Archive + SHA-256 `MANIFEST.txt` & Browser-Local Integrity Verifier on
`/minh-bach#kiem-chung-ho-so` — 100% App-only release, zero database schema
changes, zero new npm dependencies, strict anonymous CDN boundary, and Give v35
`InfoTip (i)/(?)` compliance):

- Zero-Dependency PKZIP `STORE`/`DEFLATE` Engine & Web Crypto SHA-256
  `MANIFEST.txt` Verifier Core: adds client-safe `apps/web/src/lib/zip-store.ts`
  (IEEE 802.3 `crc32`, deterministic PKZIP Method 0 `STORE` writer with UTF-8
  flag bit 11, UTC DOS timestamps, and PKZIP cap clamps; hardened `STORE` +
  streaming `DecompressionStream("deflate-raw")` reader with 50 MB archive /
  50 MB entry / 100 MB cumulative / 100-entry ZIP-bomb aborts, byte-for-byte
  LFH-vs-CD filename polyglot validation, Unix symlink/encryption/ZIP64/
  multi-disk/traversal/duplicate rejections, OS junk filtering, and 1-level
  common root directory unwrap) and `apps/web/src/lib/dossier-manifest.ts`
  (Web Crypto `sha256Hex`, GNU `sha256sum`/`shasum -a 256`-compatible
  `buildDossierManifest` & strict `parseDossierManifest`, anti-phishing
  `resolveSafeCampaignCrossCheckPaths` validating `SLUG_PATTERN` & `<= 80` chars
  while ignoring arbitrary manifest URLs, `verifyDossierFiles`/`verifyDossierZip`,
  and deterministic zero-PII `buildSampleDossierZip("valid" | "tampered")`)
  (`#706` / `#711`).
- Zero-PII `BigInt` Decree 93 Dossier Serializers & Anonymous Public Statement
  Snapshot Helper: adds client-safe
  `apps/web/src/lib/decree-93-dossier-files.ts` (deterministic builders for
  `01-tom-tat-nghi-dinh-93.json`, `02-bao-cao-minh-bach.md`,
  `04-phan-bo-giai-ngan.csv`, conditional published `05-bao-cao-tong-ket.md`,
  and `README.txt` with exact `BigInt` VND/non-VND formatting, strict `<= 99%`
  honesty cap + non-finite guard, GFM backslash-before-pipe table escaping,
  UTF-8 BOM + CSV DDE formula neutralization, zero-PII whitelisting, and `+07:00`
  ZIP filenames) and `server-only`
  `apps/web/src/server/decree-93-report/statement-snapshot.ts` (strictly
  anonymous `dbAs()` bounded keyset-paginated `public_statement` CSV snapshot
  with cursor stagnation guard, cross-page deduplication, 100-row returned-pair
  chunking, and fail-closed DB error propagation) (`#707` / `#710`).
- Anonymous Decree 93 Dossier `.zip` Route (`/chien-dich/[slug]/bao-cao/export`),
  CDN `Set-Cookie` Proxy Exemption & 1-Click Download UI: adds
  `apps/web/src/app/chien-dich/[slug]/bao-cao/export/route.ts` (strictly
  anonymous `dbAs()` atomic snapshot, fail-closed `404`/`503` with
  `Cache-Control: no-store`, `Content-Type: application/zip`, CDN
  `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`,
  `X-Dossier-Manifest-Sha256`, conditional `X-Statement-Truncated: true`, and
  zero `Set-Cookie`), exempts exact lowercase `/chien-dich/[a-z0-9-]+/bao-cao/export`
  from OIDC token refresh in `apps/web/src/proxy.ts`, wires 1-click
  `Tải trọn bộ hồ sơ (.zip + SHA-256)` + compact `<InfoTip>` into
  `ReportToolbar.tsx` and Section 6 `/minh-bach#kiem-chung-ho-so` link on
  `/chien-dich/[slug]/bao-cao/page.tsx`, and adds public-status organizer
  quick-download `Tải hồ sơ NĐ 93 (.zip)` on `/me/campaigns/[id]/page.tsx`
  (`#708` / `#712`).
- Browser-Local SHA-256 Dossier Integrity Verifier on
  `/minh-bach#kiem-chung-ho-so`: adds `"use client"`
  `apps/web/src/app/minh-bach/DossierIntegrityVerifier.tsx` (100% browser-local
  Web Crypto verification for `.zip` archives and loose dossier files with
  pre-read memory/count guards, monotonic run-ID race protection, 1-click valid
  & 1-character tampered sample demos, copyable `MANIFEST.txt` SHA-256 digest
  with Vietnamese fallback, anti-phishing `crossCheckPaths`-only links,
  accessible `@/components/ui/Table` per-file digest breakdown, Give v35
  `<InfoTip>` disclosures, semantic Give tokens only, valid HTML5 DOM nesting,
  and zero `<details>`), mounts it in `<section id="kiem-chung-ho-so">` right
  after `#kiem-chung` on `/minh-bach/page.tsx` preserving all existing FAQ/step
  invariants, and cross-links `/minh-bach#kiem-chung-ho-so` from
  `decree-93-checklist.ts` and `guided-fallback.ts` (`#709` / `#713`).

### Give v35 (2026-12-14)

Changes on `dev` since Give v34 (`71b8a53d`, Site-Wide UI Declutter, Progressive
Disclosure & `InfoTip (i)/(?)` Standardization per `modern-web-guidance` — 100%
App-only release, zero database schema changes, zero new npm dependencies):

- `InfoTip ((i)/(?))` Popover Primitive, `Field` Integration, Icons &
  Progressive-Disclosure Rules: adds `InfoIcon` and `HelpCircleIcon` to
  `apps/web/src/components/ui/icons.tsx`, introduces `"use client"`
  `apps/web/src/components/ui/InfoTip.tsx` using native `popover="auto"` +
  `popoverTarget` (`role="tooltip"`, `aria-expanded` synced via `onToggle`,
  compact `size-5` trigger with 44×44px invisible `::before` hit area, strictly
  `@supports (position-area: block-end)`-gated CSS Anchor Positioning with
  viewport-clamped JS fallback, `@supports not selector(:popover-open)` fallback
  gating, `prefers-reduced-motion`, and `@media print` hiding in `globals.css`),
  wires optional `info`/`infoLabel`/`infoVariant`/`infoId` + `aria-describedby`
  into `Field.tsx` with 100% backwards-compatible default DOM, and codifies Rule
  4 (Progressive disclosure, zero text walls) in `DESIGN.md` and `AGENTS.md`
  (`#696` / `#700`).
- Flagship `/tao-poster-qr` Studio Declutter: eliminates 6× repeated Decree 13
  / Zero-Custody walls down to a 1-line compact `[data-privacy-notice]` bar +
  `<InfoTip>`, removes 4 duplicate Hero navigation links, slims the 4 preset
  cards into compact chips, converts all 9 static form field hints into inline
  `<Field info=...>` `(i)`/`(?)` triggers (0 static `.hint` paragraphs on
  default mount while keeping live `/25 ký tự` & Decree 93 warnings inline),
  and tightens preview footer, caption tabs, and Trust Pillars (`#697` /
  `#701`).
- Core Public Tools Declutter (`/kiem-tra-sao-ke`, `/du-toan`,
  `/nghi-dinh-93`): slims Hero framing and compresses `/kiem-tra-sao-ke`
  `[data-privacy-guarantee]` and 9-bank enumeration into 1-line bars +
  `<InfoTip>`; compacts `/du-toan` preset chips and privacy/section notices;
  breaks up `/nghi-dinh-93` 92-word Pillar 3 and 104-word bottom strip using
  native `<details>` + 44px `<summary>` controls (preserving the 4-track CSS
  subgrid) and separates concise 1-sentence checklist `<InfoTip>` explanations
  from `<details>` `"Cách Give.vn tự động hóa"` disclosures (`#698` / `#702`).
- Remaining Tools & Forms Declutter (`/de-xuat-csr`, `/kiem-tra-ai`,
  `/tao-chien-dich`, `/me/campaigns/[id]/unmatched`): compacts CSR sector
  preset chips and moves ratio rationales & legal/privacy prose into `<InfoTip>`
  with valid sibling HTML nesting; removes repetitive `"(không bắt buộc)"`
  suffixes and trims `/kiem-tra-ai` form/banner walls; compacts `/tao-chien-dich`
  helper bar, template cards, and 7 static field hints into `<Field info=...>`
  preserving `aria-describedby` and uncontrolled pre-hydration edits; replaces
  the 6-line `PageHeader` wall on `/me/campaigns/[id]/unmatched` with 1 crisp
  sentence + `<InfoTip variant="help">` and removes the duplicate audit-log
  subtitle (`#699` / `#703`).

### Give v34 (2026-12-14)

Changes on `dev` since Give v33 (`fe8fd6e8`, Smart Unmatched Transaction
Reconciliation Assistant on `/me/campaigns/[id]/unmatched` — 100% App-only
release, zero database schema changes, 100% `BigInt` VND arithmetic, strict
`dbAs` `#264` owner-only & `#199` self-review isolation, and Decree 13/2023 PII
protection):

- Pure Smart Unmatched Matching Engine & Decree 13 Memo Redactor: adds
  `apps/web/src/lib/unmatched-assistant.ts` and unit tests with 100% `BigInt`
  remaining-due/delta/near-amount arithmetic (zero floating-point drift),
  upgraded `GV` code matching (Damerau-Levenshtein adjacent transpositions,
  7-group OCR confusable normalization, separator bridging, bounded compact
  glued-code extraction, and mod-31 single-char checksum repair), bounded 2–3
  transaction `split_cluster` detection, 1-to-1 `candidateCollision` detection,
  strict `batchEligible` gating (positive exact VND + strong code/identity
  signal + unambiguous runner-up + non-colliding + non-blocked), Decree 13 memo
  redaction (`redactUnmatchedMemo`), Vietnamese labels, and RSC/JSON-safe
  serializers (`#686` / `#691`).
- Paginated Match Candidate Loader & Owner-Verified Batch Match Server Action:
  adds `apps/web/src/lib/unmatched-candidates.ts` (`PGRST103`-safe deterministic
  `.range()` pagination up to 1,000 candidates over `dbAs` with `#93`
  fail-closed refunds check and `#199` self-review/`guest_email` stripping) and
  `apps/web/src/app/me/campaigns/[id]/unmatched/batch-actions.ts`
  (`batchMatchTransactions`, max 20 pairs/batch, explicit `confirmed === "true"`
  gate, `#264` owner-only check via `dbAs`, `#119`/`#148` mismatch & `#199`
  per-pair re-verification, `try/catch` partial-failure resilient sequential
  `match_transaction` RPC calls, `BigInt` VND totals & `paidUnchanged` check,
  non-VND asset formatting, and single 5-path `revalidatePath`), leaving shared
  `actions.ts` and `/admin/unmatched` untouched (`#687` / `#690`).
- Smart Reconciliation Queue UI, 1-Click Radix Confirmation Modal & Decree 13
  Masked Memos: adds `SmartReconcileQueue.tsx` (`Table.tsx` with `regionLabel`
  & `tabular-nums`, 44px `Checkbox.tsx`, max-20 `BigInt` total batch Radix
  `ModalDialog`, session-local dismiss/restore, zero auto-commit), upgrades
  `UnmatchedWorkbenchCard.tsx` (Decree 13 masked memos sanitized at the RSC
  boundary, `deltaVnd`/split-cluster/scoped 1-to-1 collision warnings, 1-click
  2-column Radix `ModalDialog` quick-match replacing `window.confirm` while
  keeping the manual fallback form), and wires `page.tsx` with single-pass
  smart ranking and >1,000-candidate truncation notice (`#688` / `#693`).
- Sync KPI Health Strip & Zero-PII Audit CSV Export: delegates
  `rankCandidatesForTransaction` and `buildUnmatchedWorkbenchItems` in
  `apps/web/src/lib/unmatched-workbench.ts` to `buildSmartUnmatchedSuggestions`
  with 100% backward-compatible RSC-safe exports, exact KPI parity, and
  defense-in-depth `exportMinimal: true` PII stripping in
  `paginateUnmatchedBranch` (`#689` / `#692`).

### Give v33 (2026-12-14)

Changes on `dev` since Give v32B (`41d9d1ab`, Site-Wide UI/UX, Mobile 390px,
`DESIGN.md` & `modern-web-guidance` Standardization — 100% App-only release,
zero database schema changes):

- Responsive Data Tables & Accessible 390px Scroll Regions: upgrades
  `apps/web/src/components/ui/Table.tsx` with `print:overflow-visible`,
  semantic-token pure-CSS scroll-edge cues (`print:[background-image:none]`),
  and optional mobile `scrollHint` (`md:hidden print:hidden`), and migrates all
  remaining raw `<table>` elements onto `@/components/ui/Table` (`role="region"`,
  `tabIndex={0}`, Vietnamese `regionLabel`, right-aligned `numeric`
  `tabular-nums` columns) across `/chien-dich/[slug]/bao-cao` (all 5 Decree 93
  tables), `/me/statements`, `/me/statements/[batchId]`,
  `OpenLedgerSection.tsx`, `/me/contributions/report`,
  `/me/ambassadors/certificate`, `/me/campaigns/[id]/fulfillment/packing-slips`,
  and `AnalyticsTab.tsx` while preserving all A4 `@media print` contracts
  (`#675` / `#682`).
- Mobile 44px Touch Targets, Summary Disclosures & `:user-invalid` Form
  Feedback: upgrades `@utility field` in `apps/web/src/app/globals.css` with
  `:user-invalid`, `[aria-invalid="true"]` danger border/ring, and
  `motion-reduce:transition-none` matching `FIELD_CONTROL_CLASS`; raises mobile
  touch targets to `>= 44px` (`min-h-11` / `min-w-11`) across `SiteFooter`,
  `/du-toan` `BudgetPlannerClient`, `/nghi-dinh-93` `Decree93ChecklistClient`
  (stretched clickable label row with safe `z-10` checkbox layering),
  `TransparencySummaryBox`, `EmbedWidgetDisclosure`,
  `OrganizerEmbedDisclosure`, `AmbassadorKitCard`, and `/admin/audit`
  `<summary>` disclosures with `focus-visible` outlines (`#676` / `#680`).
- Composited Motion Hygiene, Progress Primitives & `DESIGN.md` Shape
  Compliance: removes `rounded-full` pills and layout-animating
  `transition-[width]` across `SponsorMatchCard`, `/me/campaigns/[id]/fulfillment`,
  `DonorImpactCard`, `MilestoneExecutionTracker`, and `CampaignUpdatesTimeline`,
  standardizing on Give's accessible 4px `<Progress>` primitive, `rounded`
  markers, and `motion-reduce:transition-none` (`#677` / `#679`).
- Typography `text-balance` Headings & VND `tabular-nums` Alignment: applies
  `text-balance` to short display/section headings in `PageHeader`, `/`,
  `/chien-dich/[slug]`, `/gioi-thieu`, `/bao-mat`, `/dieu-khoan`,
  `/doanh-nghiep`, `/de-xuat-csr`, `/don-vi-to-chuc`, `/kiem-tra-ai`,
  `/kiem-tra-sao-ke`, and `/minh-bach`, and adds `tabular-nums` to VND/percent
  figures in `/embed/[slug]`, `StatementPreview`, and `FeaturedReceipt` (`#678`
  / `#681`).

### Give v32B (2026-12-14)

Changes on `dev` since Give v32A (`6d127a0e`, Sample Project UI Cleanup &
Authentic Editorial Cover Photography — 100% App-only release, zero database
schema changes):

- Clean Sample Project UI (`(Dự án mẫu)` in Titles Only) & Real Editorial Cover
  Photography: replaces the 6 inline cartoon SVG covers in
  `SampleProjectCover.tsx` with 6 authentic Vietnamese editorial photographs in
  `apps/web/public/images/demo/*.jpg` served via `next/image` (`fill`,
  responsive `sizes`, `priority` / `fetchPriority="high"` for above-the-fold
  LCP, lazy loading below the fold, and `{ pathname: "/images/demo/**", search: "" }`
  in `apps/web/next.config.ts`); appends `(Dự án mẫu)` cleanly to the end of all
  6 sample projects' `title` and `shortTitle` while stripping `"Chiến dịch mẫu:"`
  / `"Dự án mẫu:"` prefixes, `(Tổ chức mẫu)` / `(Nhóm sáng tạo mẫu)` /
  `(Địa danh minh họa)` / `(Minh họa)` metadata clutter, `"Mẫu minh họa"`
  warning badges, and yellow disclaimer callouts across `/`, `/chien-dich`, and
  `/trai-nghiem`; preserves 5-track `grid-rows-subgrid` horizontal progress-bar
  alignment and the non-scannable QR / simulated transfer safety invariants
  (`DEMO-93-GIVE-2026`, `MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN`) (`#671` / `#672`).

### Give v32A (2026-12-14)

Changes on `dev` since Give v31C (`5b6ab42c`, Closing Impact Report AI Coach,
Browser-Local Decree 13/2023 PII Guard & `BigInt` Ledger Reconciliation on
`/me/campaigns/[id]#impact-report` — 100% App-only release, zero database
schema changes, strict `dbAs` `#264` isolation & exact `BigInt` VND arithmetic):

- Pure `BigInt` Closing Impact Report Reconciliation, Decree 13 PII Guard &
  Opt-In AI Coach API (`POST /api/campaigns/impact-report-ai-check`): adds
  client-safe `apps/web/src/lib/closing-impact-assistant.ts` (reusing
  `computeDecree93LedgerBigInt` / `formatVndBigInt` for exact integer VND math
  with `99%` unexplained-outgoing cap & explicit non-VND guard, decimal-string
  JSON serialization, ReDoS-safe Decree 13 PII detection & VND/date/URL/
  `@give.vn`-safe auto-masking across `summary` and every `highlights[i]`
  label/value, 0–100 5-check closing readiness scorer with honest `#264`
  `content_only` scope, PII-safe `formatShareableThankYouSummary` with
  canonical `/chien-dich/[slug]` & `/chien-dich/[slug]/bao-cao` links, and
  zero-fabrication deterministic fallback, verified under
  `client-boundary.test.ts`), plus `server-only`
  `apps/web/src/server/closing-impact-ai/impact-coach.ts` and
  `apps/web/src/app/api/campaigns/impact-report-ai-check/route.ts` enforcing
  same-origin CSRF (`403`), auth (`401`), `application/json` + 16 KiB streaming
  cap (`415`/`413`), Zod validation (`400`), split read-only pre-check +
  post-authz HMAC-SHA256 rate limiting (`10 req / 15 min`, `429` +
  `Retry-After`), strict `dbAs` authz before status lock check (`403` vs
  `400 CAMPAIGN_LOCKED`), 7-column whitelisted owner public ledger query with
  zero `public_campaigns`/money queries for `#264` editors, pre/post-LLM PII
  scrubbing across 3 tiers (`dosclaw` → `ai-gateway` → `deterministic`), and
  `Cache-Control: no-store` + `X-Content-Type-Options: nosniff` (`#663` /
  `#667`).
- `ClosingImpactAssistant` Browser-Local PII Guard, `BigInt` Reconciliation &
  AI Coach UI on `/me/campaigns/[id]#impact-report`: adds
  `apps/web/src/components/campaign/ClosingImpactAssistant.tsx` and integrates
  it into `ImpactReportSection.tsx` & `/me/campaigns/[id]/page.tsx` strictly
  when `canEditImpactReport(campaign.status)` (`closed`/`succeeded`/`settling`),
  providing zero-network browser-local Decree 13 PII warnings & 1-click masking
  preserving oversized tails beyond `20_000`/`120` chars + per-field
  manual-edit-safe Undo across `summary` and individual highlight rows, dual
  Vietnamese Telex/VNI IME composition guard, owner-only verified `BigInt`
  closing reconciliation strip & `/chien-dich/[slug]/bao-cao` link while
  keeping `totals` strictly `isOwner`-gated (`#264` `content_only` defense in
  depth), explicit opt-in AI Coach (`AbortController`, monotonic
  `requestSeqRef`, `safeParse`, independent Apply/Undo), and 1-click Shareable
  Thank-You Summary copy with safe fallback & `aria-live="polite"` while
  upholding all `ImpactReportSection` DOM contracts & `DESIGN.md` semantic
  tokens (`#664` / `#668`).
- Closing Impact Report AI Privacy Truthfulness, Decree 93 Legal Hub & Scoped
  DOS Claw Routing: updates `/bao-mat` (`#an-danh-sao-ke` & `#xu-ly-cuc-bo`),
  `/nghi-dinh-93` + `decree-93-checklist.ts` (preserving 10-item 3/3/4
  checklist & 6-question `FAQPage` JSON-LD), `/don-vi-to-chuc` +
  `PartnerFaqAccordion.tsx` (preserving 8-question `FAQPage` JSON-LD & 6
  toolkit items), and scoped DOS Claw `guided-fallback.ts`
  `matchesClosingImpactReportCoach` intent routing with non-collision tests
  across v30/v31A/v31B/v31C and `#264` isolation (`#665` / `#666`).

### Give v31C (2026-12-14)

Changes on `dev` since Give v31B (`fd7c0940`, Campaign Update AI Coach &
Pre-Publish Decree 13/2023 PII Guard on `/me/campaigns/[id]` — 100% App-only
release, zero database schema changes, strict `dbAs` `#264` `content_only`
isolation & browser-local Decree 13 PII masking):

- Pure Decree 13 Update PII Guard, Transparency Scorer & Opt-In AI Coach API
  (`POST /api/campaigns/update-ai-check`): adds client-safe
  `apps/web/src/lib/campaign-update-assistant.ts` (ReDoS-safe browser-local
  detector & VND/date/URL/`@give.vn`-safe auto-masker for VN phones,
  CCCD/CMND, bank accounts, personal emails, beneficiary sensitive IDs, and
  off-platform solicitation warnings; deterministic 0–100 5-check progress
  update transparency scorer with Decree 93 Art. 19 visibility honesty nudge
  and `<= 79` high-risk PII cap; shared Zod v4 request/response schemas and
  zero-fabrication Vietnamese fallback coach, clean under
  `client-boundary.test.ts`), plus `server-only`
  `apps/web/src/server/campaign-update-ai/update-coach.ts` and
  `apps/web/src/app/api/campaigns/update-ai-check/route.ts` enforcing
  same-origin CSRF (`403`), auth (`401`), strict `application/json` + 16 KiB
  streaming body cap (`415`/`413`), Zod validation (`400`), split read-only
  pre-check + post-authz per-user HMAC-SHA256 rate limiting (`10 req / 15 min`,
  `429` + `Retry-After`), strict `dbAs` `content_only` `#264` isolation (zero
  `dbService()`, zero financial/organizer/donor queries), XML-isolated prompt
  envelopes, URL/VND/date/Markdown-safe pre-LLM & post-LLM cross-newline PII
  scrubbing across all 3 tiers (`dosclaw`, `ai-gateway`, `deterministic`), and
  `Cache-Control: no-store` + `X-Content-Type-Options: nosniff` (`#655` /
  `#659`).
- `CampaignUpdateAssistant` Browser-Local PII Masker & Opt-In AI Coach UI on
  `/me/campaigns/[id]`: adds `apps/web/src/components/campaign/CampaignUpdateAssistant.tsx`
  and mounts it inside `<Panel id="updates">` right above `<ActionForm>` for
  owners & accepted `#264` co-organizer editors across `draft`/`in_review`/
  `live` (hidden on `suspended`/`cancelled`), providing zero-network instant
  Decree 13 masked-only warnings, 1-click browser-local PII masking syncing
  `MarkdownEditorField` Preview tab + per-field manual-edit-safe Undo +
  oversized tail preservation, Vietnamese Telex/VNI IME composition guard,
  `ActionForm` reset cleanup, Decree 93 Art. 19 visibility nudge, collapsible
  `button[aria-expanded]` 5-item checklist, and explicit opt-in AI coaching
  (`AbortController`, monotonic `requestSeqRef`, `safeParse`, `401`/`403`/
  `413`/`429 Retry-After` handling, independent title/body/visibility
  Apply/Undo) while upholding every `#updates` DOM contract & `DESIGN.md` token
  rule (`#656` / `#660`).
- Campaign Update PII Guard Privacy Truthfulness, Discoverability & Scoped DOS
  Claw Guidance: updates `/bao-mat`, `/nghi-dinh-93` +
  `decree-93-checklist.ts`, `/don-vi-to-chuc` + `PartnerFaqAccordion.tsx`
  (preserving 6-question `/nghi-dinh-93` & 8-question `/don-vi-to-chuc`
  `FAQPage` JSON-LD counts and v31A/v31B guarantees), and scoped DOS Claw
  `guided-fallback.ts` intent routing with negative regression tests confirming
  zero hijacking of Decree 93, disbursement redaction, statement-checker,
  scam-check, or admin audit queries (`#657` / `#658`).

### Give v31B (2026-12-13)

Changes on `dev` since Give v31A (`b49c656f`, Decree 93 Financial Transparency
Report — Printable A4 & Browser-Local PDF Export with Live Vector Verification
QR on `/chien-dich/[slug]/bao-cao` — 100% App-only release, zero database schema
changes, strict anonymous RLS, `#264` co-organizer isolation & Decree 13/2023
PII protection):

- Pure `BigInt` Decree 93 Report Aggregator, Vector Verification QR &
  Public-Safe Loader: adds client-safe `apps/web/src/lib/decree-93-report.ts`
  (exact `BigInt` VND accounting with non-tautological `isReconciled` checks
  covering unclamped bounds, outflow balance, and malformed inputs; exact
  `disbursementsExplainedPercent` capped at `99%` whenever any outgoing
  transaction or VND remains unexplained; non-VND / multi-asset guard; hardened
  origin/URL validation rejecting embedded credentials, control chars, and
  oversized hostnames/URLs; deterministic `uqr` vector SVG QR descriptors;
  zero-PII Decree 13 summary JSON exporter & `+07:00`-safe filename builder;
  route-scoped `DECREE_93_A4_PRINT_CSS` unclipping multi-page tables) and
  `server-only` `apps/web/src/server/decree-93-report/loader.ts` using strictly
  anonymous `dbAs()` (zero `dbService()`, zero cookies/session, fail-closed on
  invalid slugs & all 6 non-public statuses, zero private column selection,
  stripping unpublished impact reports) (`#647` / `#650`).
- Printable A4 Decree 93 Report Upgrade, Vector QR Card, Browser-Local Toolbar &
  Entry Points: adds SSR-safe zero-JS `VerificationQrCard.tsx` (dual vector
  `<svg shapeRendering="crispEdges">` QR codes with hardcoded `#ffffff`/`#111318`
  dark-mode-safe contrast, `+07:00` snapshot timestamp & non-payment notice) and
  screen-only `ReportToolbar.tsx` (`print:hidden`, `role="group"`, `window.print()`
  A4 PDF, CSV download, browser-local JSON `Blob` download with deferred
  `revokeObjectURL` cleanup & clipboard copy with `aria-live="polite"`),
  upgrades `/chien-dich/[slug]/bao-cao/page.tsx` (removes `.card` clipping on
  long sections, adds `overflow-x-auto print:overflow-visible decree93-table-wrap`
  on all 5 table wrappers, renders `BigInt` VND metrics + `Tỷ lệ chi đã giải
trình (%)`, Decree 13 privacy guarantee, print-only Article 19 archiving &
  signature footer, `robots: noindex` on 404 & full `openGraph` on public
  dossiers), and wires entry points across `TransparencySummaryBox`,
  `/chien-dich/[slug]/sao-ke`, `/me/campaigns/[id]/disbursements` &
  `/me/campaigns/[id]` (strictly gated on `isPublicStatus` preserving `#264`),
  plus `/trai-nghiem` Tab 4 print preview & non-payment illustrative QR stamped
  `MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN` (`#648` / `#652`).
- Decree 93 A4/PDF & Live QR Discoverability, Privacy Copy & Scoped DOS Claw
  Guidance: refreshes `/nghi-dinh-93` & `decree-93-checklist.ts`,
  `/don-vi-to-chuc` & `PartnerFaqAccordion.tsx` (preserving 6-item 3×2 toolkit
  grid & `FAQPage` JSON-LD counts), `/bao-mat` (documenting 100% browser-local
  A4 PDF / zero-PII JSON generation with zero server PDF storage & public-URL-only
  QR codes while preserving all v31A guarantees), and scoped DOS Claw
  `guided-fallback.ts` guidance respecting `#264` `content_only` isolation and
  hardening `che mờ` regex matching with negative regression tests proving zero
  hijacking of statement-checker, scam-check, campaign-creation, disbursement
  redaction, or violation-report intents (`#649` / `#651`).

### Give v31A (2026-12-13)

Changes on `dev` since Give v30 (`314c1546`, AI Disbursement Receipt Reader,
`BigInt` Reconciliation & Browser-Local Decree 13 PII Redaction Tool on
`/me/campaigns/[id]/disbursements` — 100% App-only release, zero database schema
changes, strict `#264` owner-only isolation & Decree 13/2023 PII protection):

- Pure Disbursement Receipt Reconciliation, Canvas 2D PII Redaction Engine &
  Owner-Only Vision API (`POST /api/campaigns/disbursement-ai-check`): adds
  client-safe `apps/web/src/lib/disbursement-receipt.ts` (exact `BigInt` VND
  reconciliation with non-VND `txAsset` guard, strict `ISO_OFFSET_DATETIME_RE`
  Vietnam `+07:00` date reconciliation, deterministic zero-raw-PII
  `DetectedPiiRiskItem` schema & clamped `[0, 1]` bounding boxes) and
  `apps/web/src/lib/pii-redaction-canvas.ts` (normalized drag-rect geometry,
  `IoU` hint deduplication, `pixelateRgbaBuffer`, and browser-local Canvas 2D
  `renderRedactedImageBlob` with EXIF stripping and WebP/PNG fallback, clean
  under `client-boundary.test.ts`), plus `server-only`
  `apps/web/src/server/disbursement-ai/receipt-reader.ts` and
  `apps/web/src/app/api/campaigns/disbursement-ai-check/route.ts` enforcing
  same-origin CSRF (`403`), auth (`401`), multipart check (`415`), preliminary
  `Content-Length` (`413`), split read-only pre-check + post-auth per-user
  HMAC-SHA256 rate limiting (`10 req / 15 min`, `429` + `Retry-After`),
  streaming 4 MB + 64 KiB cap (`413`), magic-bytes JPEG/PNG/WebP sniffing
  (`415`), strict `dbAs` owner-only `#264` isolation (zero `dbService()`),
  `<untrusted_campaign_context>` + `<untrusted_proof_image>` prompt-injection
  envelopes, whitespace-collapsed Decree 13 PII scrubbing, zero PII logging, and
  `Cache-Control: no-store` (`#639` / `#643`).
- `/me/campaigns/[id]/disbursements` Browser-Local PII Redaction Modal & Opt-In
  AI Receipt Assistant UI: adds `PiiRedactionModal.tsx` (Radix `ModalDialog`,
  Pointer Events `<canvas>` with 1:1 portrait/landscape coordinate mapping and
  aspect-fit defense, solid/pixelate modes, Undo/Clear/keyboard box removal,
  explicit 1-tap AI hint adoption, Strict-Mode `mountedRef` guard, zero network
  calls) and `DisbursementEvidenceAiMasker.tsx` (preserves native `<input
type="file">` and zero-JS submission via `DataTransfer` sync with truthful
  download fallback, `ActionForm` reset cleanup, object-URL revocation, opt-in
  1-click AI check with `AbortController`/stale guard/`429 Retry-After` +
  `DisbursementAiCheckResponseSchema.safeParse`, post-redaction PII banner
  update, manual-edit-safe Apply/Undo, and strict `explainSchema` refund-mode
  milestone auto-clear), wired into `/me/campaigns/[id]/disbursements/page.tsx`
  with zero `dbService()`, `#264` co-organizer `404`, and zero forms on
  `#returned-heading` cards (`#640` / `#644`).
- Decree 13 Evidence Privacy Copy, FAQ JSON-LD & DOS Claw Guidance: refreshes
  `/bao-mat` (`#an-danh-sao-ke` & `#xu-ly-cuc-bo` clearly separating
  browser-local Canvas 2D redaction from opt-in ephemeral server-RAM AI),
  `/nghi-dinh-93` + `decree-93-checklist.ts` (criterion #9 & Article 19 +
  Decree 13 FAQ), `/don-vi-to-chuc` (`#bo-cong-cu` balanced 6-item 3×2 subgrid &
  `ORGANIZER_FAQS` `FAQPage` JSON-LD), and narrowly scoped DOS Claw
  `guided-fallback.ts` guidance respecting `#264` editor isolation with negative
  regression tests proving zero hijacking of `/kiem-tra-sao-ke`, `/kiem-tra-ai`,
  `/tao-chien-dich`, or violation-report flows (`#641` / `#642`).

### Give v30 (2026-12-13)

Changes on `dev` since Give v29 (`d9185932`, AI Campaign Writing Assistant &
Decree 93 + DOSafe Pre-Flight on `/tao-chien-dich` & `/me/campaigns/[id]` — 100%
App-only release, zero database schema changes, strict `#264` co-organizer
isolation & Decree 13/2023 PII protection):

- Pure Decree 93 / Transparency Pre-Flight Scorer & Authenticated API
  (`POST /api/campaigns/ai-preflight`): adds client-safe pure scorer
  `apps/web/src/lib/campaign-preflight.ts` (0–100 readiness score across `give`
  Decree 93 & `back` crowdfunding modes, exact-sum `BigInt` 3-milestone drafts,
  deterministic Vietnamese coaching fallback, clean under
  `client-boundary.test.ts`) and `server-only` orchestrator
  `apps/web/src/server/campaign-preflight/preflight-service.ts` +
  `apps/web/src/app/api/campaigns/ai-preflight/route.ts` combining live DOSafe
  (47 NAPAS banks & phone) + Give DB cross-check + 4 deterministic screening
  layers + single AI Campaign Coach turn (**DOS Claw** -> **Vercel AI Gateway**
  `google/gemini-2.5-flash` -> deterministic fallback). Enforces strict RLS via
  `dbAs(session.accessToken)` only (zero `dbService()`), `#264` co-organizer
  editor isolation (`content_only` — never reads owner phone, legal name, or
  receiving accounts), same-origin CSRF (`403`), auth (`401`), streaming 24 KiB
  body cap (`413`), per-user HMAC-SHA256 rate limiting (8 req / 15 min, `429` +
  `Retry-After`), `<untrusted_campaign_draft>` prompt-injection isolation after
  `redactPiiForLlm()`, ReDoS-safe VND-preserving Decree 13 PII scrubbing (never
  transmitting or echoing natural-person `organizer.legal_name`), exact `BigInt`
  milestone reconciliation, zero PII logging, and `Cache-Control: no-store`
  (`#631` / `#635`).
- `/tao-chien-dich` & `/me/campaigns/[id]` AI Campaign Assistant & Decree 93
  Pre-Flight UI: adds reusable `CampaignPreflightAssistant.tsx` with instant
  zero-network local 0–100 readiness scoring while typing, opt-in 1-click deep
  AI & DOSafe verification (`AbortController` + monotonic stale-response guard +
  cancel button + `429 Retry-After` handling + Vietnamese IME guard), and
  explicit 1-tap `"Áp dụng"` / `"Hoàn tác"` (never silently overwrites user
  text, guards against manual edits after Apply, syncs `MarkdownEditorField`
  live preview on `#story`, populates milestones with exact VND formatting).
  Wired into `/tao-chien-dich` (`StartCampaignForm.tsx`, keeping uncontrolled
  inputs, zero-JS submission & RAM-only optional DOSafe inputs) and
  `/me/campaigns/[id]` (`page.tsx`, passing deterministic SSR `nowMs` and
  strictly enforcing `#264` `isOwner` vs `editor` isolation) (`#632` / `#636`).
- Organizer Pre-Flight OG Card, Decree 13 FAQ JSON-LD, Cross-Links & DOS Claw
  Guidance: refreshes `/don-vi-to-chuc` `#bo-cong-cu` toolkit & `ORGANIZER_FAQS`
  (`FAQPage` JSON-LD), `/don-vi-to-chuc` OG card (`buildOrganizerLandingOgCardModel`
  within `BRAND_OG_LIMITS`), `/gioi-thieu` `#cong-cu-minh-bach` (balanced 3×2
  subgrid), and `/nghi-dinh-93` + `/du-toan` `/tao-chien-dich` CTAs; adds
  narrowly scoped organizer pre-flight guidance in DOS Claw `guided-fallback.ts`
  with negative regression tests ensuring zero hijack of `/kiem-tra-sao-ke`,
  `/kiem-tra-ai`, or violation-report queries (`#633` / `#634`).

### Give v29 (2026-12-13)

Changes on `dev` since Give v28 (`721d6109`, Browser-Local Vietnamese Bank
Statement PDF Verification on `/kiem-tra-sao-ke` — 100% App-only release, zero
database schema changes, zero external network fetches, verified in Desktop
1440×900 & Mobile 390×844 browsers with real 2-page Vietcombank & scanned PDFs):

- Browser-Local PDF Statement Extraction Engine & 47-Bank Integration: adds
  pinned `pdfjs-dist@6.5.438` loaded strictly via lazy dynamic `import()` on
  `.pdf` files (`apps/web/src/lib/statement-checker/pdf-parser.ts`) using a
  same-origin Next.js 16 Turbopack ESM Web Worker (zero CDN, zero `eval()`,
  `isEvalSupported: false`, `useWorkerFetch: false`, `disableAutoFetch: true`,
  `disableFontFace: true`, `enableXfa: false`) and a pure deterministic
  geometry-to-grid reconstructor (`pdf-table-extractor.ts`) supporting Y-axis
  line clustering, X-axis fragment merging, 1-line & unparenthesized 2-line
  bilingual headers (VCB, BIDV, Techcombank, VietinBank, MB, Agribank),
  multi-line wrapped descriptions (`MAX_CONTINUATION_LINES = 12`), split
  date+time/doc-code rows, repeated page-2+ header/footer deduplication, 15 MB /
  150-page / 5,000-row / 4096-bin / 400k-fragment DoS caps, `%PDF-` magic-bytes
  validation, post-read byte-length enforcement, `PDF_ENCRYPTED`,
  `PDF_SCANNED_NO_TEXT`, `ABORTED`, shared `extractLocalStatementGrid()`, and
  headerless foreign-currency preamble enforcement (`#623` / `#627`).
- `/kiem-tra-sao-ke` PDF Dropzone UX, Real-Time Page Progress + Cancel,
  Diagnostics & Zero-Re-Parse Opt-In AI Column Mapping: upgrades
  `StatementCheckerClient.tsx` to accept `.pdf` (15 MB · 150 pages) alongside
  CSV/TSV/Excel `.xlsx` (5 MB) while preserving the v27 dropzone-first layout,
  adds accessible `role="progressbar"` page-by-page extraction progress +
  `AbortController` `Hủy` cancel button with zero error flash and staleness
  guards, renders `PDF · X trang · xử lý cục bộ` metadata badges & 150-page
  truncation callouts, displays honest diagnostic callouts for scanned PDFs
  (`data-pdf-scanned-callout` with `/kiem-tra-ai` CTA) and password-protected
  PDFs (`data-pdf-encrypted-callout`) without offering AI column mapping, and
  reuses cached extracted grids for exotic PDFs with strictly `<= 8,192`-byte
  UTF-8 PII-masked opt-in AI column mapping (`#624` / `#628`).
- `/kiem-tra-sao-ke` PDF OG Card, Decree 13 FAQ JSON-LD, Trust Copy Refresh &
  DOS Claw Guidance: refreshes `/kiem-tra-sao-ke` metadata, hero highlights, OG
  card (`og-cards.ts`), and adds a 4-question Decree 13 & PDF FAQ Accordion
  (`forceMount` + `FAQPage` JSON-LD); refreshes trust/partner copy across
  `/bao-mat`, `/gioi-thieu`, `/don-vi-to-chuc`, `/nghi-dinh-93`,
  `PartnerFaqAccordion`, and `decree-93-checklist`; and adds statement/bank-scoped
  PDF guidance to DOS Claw `guided-fallback.ts` (`#625` / `#626`).

### Give v28 (2026-12-12)

Changes on `dev` since Give v27 (`151ec16c`, `/kiem-tra-ai` Vision Screenshot
Scanner, Automatic 47-Bank DOSafe & DOS Claw Audit & Shareable Decree 13
Verification Card — 100% App-only release, zero database schema changes,
verified in real Desktop 1440×900 & Mobile 390×844 browsers):

- Ephemeral Vision Screenshot Scanner API (`POST /api/ai-checker/scan-image`):
  adds `apps/web/src/server/ai-screening/image-scanner.ts` and
  `apps/web/src/server/ai-screening/image-scanner-types.ts` using Vercel AI
  Gateway (`google/gemini-2.5-flash` via AI SDK `generateText` + `Output.object`)
  with `<untrusted_proof_image>` prompt-injection isolation to extract phone
  numbers, bank accounts (normalized across all 47 NAPAS banks via
  `@/lib/banks`), organizer names, and Vietnamese appeal copy from screenshots
  of social posts or transfer receipts, then chains directly into
  `runTrustScreening` (Phone + Bank + DOSafe + Organizer + DOS Claw Content
  Auditor). Enforces same-origin CSRF (`403`), streaming 4.5 MB + 64 KB
  early-abort cap (`413`), magic-bytes JPEG/PNG/WebP sniffing (`415`), HMAC 5
  req / 15 min IP rate limiting (`429` + `Retry-After`), RAM-only ephemeral
  processing (zero storage/DB/PII logs), and `Cache-Control: no-store`
  (`#615` / `#619`).
- 3-Tab `/kiem-tra-ai` Screenshot Dropzone/Paste Scanner & Browser-Local
  Shareable Decree 13 Verification Card: upgrades `/kiem-tra-ai` to a 3-tab
  flow (`Quét ảnh bài đăng / chứng từ`, `Kiểm tra chiến dịch Give`,
  `Nhập SĐT / STK / nội dung`) with `ImageDropzoneScanner.tsx` (`Ctrl+V`/`Cmd+V`
  clipboard paste, drag-and-drop, file picker, Decree 13 RAM-only privacy
  banner, best-effort >1600 px client downscaler, revocable object URLs,
  `AbortController`, masked extraction summary & 1-tap RAM manual prefill) and
  pure browser-local `verification-card.ts` + `VerificationCardModal.tsx`
  generating Square `1080×1080` (Zalo/Facebook) and Story `1080×1920`
  (Story/Reels) XSS-escaped SVG + Canvas 2D PNG cards and copyable captions with
  strict Decree 13 PII masking (`09****678`, `****1234`) and the mandatory
  non-custody disclaimer (`#616` / `#620`).
- `/kiem-tra-ai` OG Card, Decree 13 Image Privacy FAQ, `/kiem-tra-sao-ke`
  Cross-Link & DOS Claw Guidance: updates `/kiem-tra-ai` OG card model
  (`og-cards.ts`), SEO metadata, 4 hero badges, and SSR Accordion + `FAQPage`
  JSON-LD FAQ covering RAM-only image processing and PII-masked sharing; adds a
  contextual `<aside data-ai-image-crosslink>` below the dropzone on
  `/kiem-tra-sao-ke` (preserving v27 dropzone-first layout); and updates DOS
  Claw `guided-fallback.ts` safety guidance (`#617` / `#618`).

### Give v27 (2026-12-12)

Changes on `dev` since Give v26 (`19932ffb`, Dropzone-First `/kiem-tra-sao-ke`
UX, 47-Bank NAPAS Auto-Detection, Opt-In DOS Claw AI Column Mapper & Universal
47-Bank Production Statement Parser — 100% App-only release, zero database
schema changes, verified in real Desktop 1440×900 & Mobile 390×844 browsers):

- Dropzone-First `/kiem-tra-sao-ke` UX, 47-Bank Auto-Detection & Deterministic
  Mathematical Column Inference: flips `/kiem-tra-sao-ke` so the local file
  dropzone appears FIRST at the top of the card (removing all `"Bước 1"` /
  `"Bước 2"` step labels and moving the 9 one-tap demo presets into a compact
  strip below), expands auto-detection across all 47 Vietnamese NAPAS banks from
  `@/lib/banks` with word-boundary collision guards while preserving top
  priority for the 9 dedicated bank templates, adds bounded `BigInt`
  content-based mathematical column inference (`B[i] === B[i-1] + C[i] - D[i]`
  chronological & newest-first reverse across >= 3 consecutive transitions for
  headerless/abbreviated exports), and adds validated `overrideLayout` + Decree
  13 `extractAnonymizedPreview` (`#607` / `#610`).
- Privacy-Safe Opt-In AI Column Mapper (DOS Claw + Vercel AI Gateway Fallback):
  adds `POST /api/statement-checker/ai-map-columns` backed by
  `apps/web/src/server/statement-checker/ai-column-mapper.ts` (DOS Claw primary
  via `invokeDosClawBufferedTurn` -> Vercel AI Gateway `google/gemini-2.5-flash`
  fallback) with client+server Decree 13 double-scrubbing (phones, CCCD,
  accounts `****XXXX`, emails, XML/control chars), `<untrusted_statement_preview>`
  prompt-injection isolation, strict Zod/bounds/non-overlapping column & 47-bank
  NAPAS BIN validation (zero financial math by AI), same-origin CSRF guard,
  8,192-byte header+streaming cap, HMAC 5 req / 15 min IP rate limiting, and
  `Cache-Control: no-store`. Strictly 100% opt-in on `/kiem-tra-sao-ke` (zero
  network requests on default file drop) — appears only when local column
  detection fails, then runs deterministic local `BigInt` reconciliation on the
  AI-mapped layout (`#608` / `#612`).
- Production Universal 47-Bank Mathematical Statement Parser (`universal-vn`) &
  Smart `/me/statements` Auto-Selection: adds `universal-vn` registered across
  all 47 NAPAS BINs (after the 9 dedicated parsers so those remain default for
  their banks while unlocking Vietnam's other 38 banks with zero DB migrations),
  combining bilingual VN/EN headers + bounded Pass 2 `BigInt` running-balance
  inference, continuous running-balance verification, opening/closing balance
  checks, foreign-currency refusal, end-to-end production cross-bank banner
  refusal via `pipeline.ts` `{ bankBin: account.bank_bin }`, and Decree 13
  `****XXXX` scrubbing across `counterpartyAccount`, `counterpartyName`,
  `description`, and raw cells, plus seamless auto-selection in
  `/me/statements/UploadForm.tsx` (`#609` / `#611`).

### Give v26 (2026-12-12)

Changes on `dev` since Give v25 (`fbffd2c3`, CSS Subgrid Card Alignment &
Site-Wide `modern-web-guidance` UI/UX Standardization — 100% App-only release,
zero database schema changes, verified in real Desktop 1440×900 & Mobile 390×844
browsers with `0px` alignment delta):

- 5-Track CSS Subgrid Campaign Card Alignment: upgrades both `CampaignCard.tsx`
  and `SampleCampaignCard.tsx` to `row-span-5 grid-rows-subgrid gap-y-0` across
  5 discrete tracks (Cover, Header, ProgressBar with `aria-hidden` slot for
  `prelaunch`/`progress_bar === false`, Figures, Meta) and removes redundant
  intermediate `<div>` wrappers across all 7 parent grids (`/`, `/chien-dich`
  live & sample fallback, `/danh-muc/[slug]`, `/u/[handle]`,
  `RelatedCampaignsSection`, `SampleShowcaseStrip`), locking every progress bar,
  figure, and card footer onto the exact same horizontal baseline (`0px` delta)
  while preserving stretched-link & `[data-organizer-link]` `relative z-10`
  usability (`#601` / `#603`).
- Site-Wide `modern-web-guidance` CSS Typography, Scrollbar Stability &
  Secondary Subgrids: adds Baseline `scrollbar-gutter: stable` on `html`,
  `overflow-wrap: break-word` on `body`, `h1..h6 { text-wrap: balance }`, and
  `p, blockquote { text-wrap: pretty }` in `globals.css` (preserving
  `--color-*: initial`, sticky-safe `overflow-x: clip`, `@starting-style`, and
  print styles) with `globals.css.test.ts`, and upgrades multi-column card grids
  to `gap-y-0` CSS subgrids across `/to-chuc` (`OrganizerDirectoryCard`),
  `/danh-muc` (`CategoryHubCard` with explicit `row-start-3` footer anchor),
  `/don-vi-to-chuc`, `/doanh-nghiep`, `/gioi-thieu`, `/minh-bach`,
  `/nghi-dinh-93`, and `/tro-ly` (`#602` / `#604`).

### Give v25 (2026-12-12)

Changes on `dev` since Give v24 (`61cccb7c`, Expand Bank Statement Parsers &
Browser-Local Statement Checker to 9 Major Vietnamese Banks — 100% App-only
release, zero database schema changes, shaped by Modern Web Guidance):

- Production Bank Statement Parsers for 4 Additional Vietnamese Banks: adds
  CSV and XLSX parsers for **VPBank** (`vpbank`, NAPAS BIN `970432`),
  **TPBank** (`tpbank`, `970423`), **VietinBank** (`vietinbank`, `970415`), and
  **Sacombank** (`sacombank`, `970403`) registered alongside Techcombank, MB
  Bank, Vietcombank, BIDV, and ACB (9 production parsers total in
  `statementParsers`), with exact `BigInt` VND arithmetic, Vietnamese &
  bilingual header folding, continuous running-balance & ambiguity validation,
  strict Decree 13 `****XXXX` counterparty account masking & `raw` cell
  scrubbing, English/Vietnamese `BANK_BANNERS` cross-bank refusal (including
  `techcombank-business` pre/post-table banner check), and a full 9×9 CSV +
  XLSX cross-bank refusal matrix (`#593` / `#597`).
- Browser-Local `/kiem-tra-sao-ke` Checker & 1-Tap Bank Samples Upgrade to 9
  Banks: expands `SampleBankId`/`BankId`, bilingual `COLUMN_ALIASES`, and
  disambiguated `BANK_SIGNALS` across all 9 Vietnamese banks, adds 4 synthetic
  (zero real PII) 1-tap presets for VPBank, TPBank, VietinBank (newest-first
  chain), and Sacombank with valid Base32 mod-31 `GV` checksums, continuous
  `BigInt` running-balance verification, and instant Decree 13 phone/CCCD/account
  masking, and updates `StatementCheckerClient.tsx` with 9 responsive `min-h-11`
  `aria-pressed` bank pills using strict semantic tokens and zero server or
  storage writes (`#594` / `#596`).
- Public Copy, OpenGraph Card, FAQ & Cross-Links Refresh (5 -> 9 Banks):
  updates `/kiem-tra-sao-ke` OG card (`"9 ngân hàng VN"` stat pill & 127-char
  all-9-banks subtitle, 0 outbound fetches), `/kiem-tra-sao-ke` metadata & hero,
  `SUPPORTED_BANKS` on `/gioi-thieu`, plus `/don-vi-to-chuc`, `/lien-he`,
  `/bao-mat`, `/nghi-dinh-93`, `PartnerFaqAccordion`, and `decree-93-checklist`
  so zero stale 5-bank copy remains across `apps/web/src/` (`#595` / `#598`).

### Give v24 (2026-12-12)

Changes on `dev` since Give v23 (`8e582261`, Free Browser-Local Transparent
VietQR Poster Generator & Zalo/Facebook Caption Kit at `/tao-poster-qr` — 100%
App-only release, zero database schema changes, shaped by Modern Web Guidance):

- Pure Browser-Local VietQR Poster, Canvas/SVG & Caption Engine: adds zero-dep
  browser-safe EMVCo VietQR encoder (`apps/web/src/lib/vietqr-poster.ts`,
  byte-for-byte parity with `@/server/vietqr/payload`, zero `server-only`,
  storage, or network calls), exact `BigInt` VND arithmetic (`<= 13` digits),
  Vietnamese-diacritic-to-ASCII transfer note normalizer (`<= 25` chars), Decree
  93/2021 Art. 7 >90-day & past-deadline diagnostics, 4 synthetic demo presets
  (`0000000000` with mandatory `"MẪU MINH HỌA — KHÔNG CHUYỂN TIỀN"` stamp), 3
  aspect ratios (`feed_4x5` 1080×1350, `story_9x16` 1080×1920, `square_1x1`
  1080×1080), 3 `DESIGN.md` themes, XSS-escaped vector SVG & 1080px Canvas 2D
  renderers with zero-custody footer, and plain-text Facebook/Zalo/Short caption
  templates (`#585` / `#588`).
- Browser-Local Transparent VietQR Poster Studio (`/tao-poster-qr`): adds
  `apps/web/src/app/tao-poster-qr/page.tsx` and `PosterStudioClient.tsx` with
  strict Decree 13 RAM-only state (zero `localStorage`/`sessionStorage`/`fetch`
  writes), `[data-privacy-notice]` banner + one-tap `"Xóa sạch thông tin"` wipe,
  47-bank NAPAS selector, dynamic `[data-demo-warning]`, XSS-safe SVG `<img>`
  preview (zero `dangerouslySetInnerHTML`), single `.btn-primary` PNG export +
  SVG download + clean `@media print` A4 sheet, W3C accessible keyboard-navigable
  caption tablist with `CopyButton`, and `FAQPage` `safeJsonLd` (`#586` /
  `#590`).
- `/tao-poster-qr` OpenGraph Card, Proxy Exemption, Footer, Cross-links, HTTP
  301 Redirects & Sitemap: adds `buildPosterStudioOgCardModel()` & 1200×630 PNG
  OG route (`/tao-poster-qr/opengraph-image`, bundled Be Vietnam Pro TTFs, zero
  outbound fetches, `PUBLIC_COVER_CACHE` + `nosniff`), dual-synced `proxy.ts`
  CDN exemption, `SiteFooter.tsx` link preserving strictly 3 `<nav>` landmarks,
  contextual cross-links on `/du-toan`, `/nghi-dinh-93`, `/tao-chien-dich`,
  `/tro-ly`, and `/kiem-tra-sao-ke`, 3 explicit `statusCode: 301` redirects
  (`/qr-poster`, `/poster-qr`, `/vietqr-poster` -> `/tao-poster-qr`; 44 total),
  and `sitemap.ts` registration (19 static entries) (`#587` / `#589`).

### Give v23 (2026-12-12)

Changes on `dev` since Give v22 (`081d57d2`, DOS Claw Multi-Turn Streaming AI
Assistant across Public `/tro-ly`, Organizer Campaign Editor
`/me/campaigns/[id]`, and Admin AI Screening `/admin/ai-screening` — 100%
App-only release, zero database schema changes, shaped by Modern Web Guidance):

- DOS Claw Multi-Turn Streaming Backend & Stateless Session Binding: extends
  `server-only` DOS Claw RFC 7523 ES256 client with multi-turn session
  creation (`createDosClawSession`), raw SSE pass-through streaming
  (`streamDosClawTurn`), replay (`getDosClawSessionEvents`), and run
  interruption (`interruptDosClawRun`) with `member` token cache isolation
  (`dosclaw-client.ts`), adds HMAC-SHA256 stateless session tokens with
  `timingSafeEqual` & 12h TTL (`session-token.ts`), Decree 93/2021 guided
  Vietnamese fallback engine (`guided-fallback.ts`) when `DOSCLAW_*` credentials
  are absent, auth/RBAC/`#264` isolation/Decree 13 redaction chat service
  (`chat-service.ts`, zero `dbService()`, live mid-session revocation
  re-checks), client-safe types (`lib/dosclaw-chat/types.ts`), and 4
  `force-dynamic` route handlers (`/api/assistant/sessions`,
  `/api/assistant/sessions/[sessionId]/messages`, `/events` with header-only
  `X-Give-Assistant-Session`, and `/interrupt`) (`#573` / `#578`).
- Reusable `DosClawChatPanel` Streaming Widget & Public AI Assistant Page
  (`/tro-ly`): adds RAM-only client SSE streaming engine (`sse-client.ts` with
  UTF-8 chunk boundary safety, `503 agent_starting` retry preserving
  `Idempotency-Key`, and zero `localStorage`/`sessionStorage`), reusable
  `DosClawChatPanel.tsx` (Stop + `/interrupt`, Vietnamese Telex/VNI IME-safe
  Enter submit, strict allowlisted canonical links, semantic tokens,
  `sendButtonVariant`), and public `/tro-ly` page (`AssistantPageClient.tsx`,
  `page.tsx`, `FAQPage` `safeJsonLd`) with role-tailored Vietnamese quick
  prompts and Decree 93/2021 non-binding disclosures (`#574` / `#579`).
- Organizer DOS Claw Assistant in Campaign Editor (`/me/campaigns/[id]`): adds
  collapsible `OrganizerAssistantCard.tsx` preserving strict `#264`
  co-organizer `content_only` isolation (zero owner PII, explicit editor scope
  badge & tailored prompts), zero nested `.card .card`, single primary CTA
  hierarchy (`sendButtonVariant="secondary"`), and `min-h-11` accessible
  disclosure controls (`#575` / `#581`).
- Admin DOS Claw Investigation Assistant in `/admin/ai-screening`: adds 3rd
  W3C-accessible tab `"Trợ lý DOS Claw"` (`AdminAssistantTab.tsx`) with one-tap
  `"Hỏi DOS Claw về chiến dịch này"` handoff from pending queue & screening
  results, Decree 13 PII scrubbing (`scrubPiiFromContextText`), preserved
  `MODERATION_ROLES`/`FINANCE_ROLES` user-scoped `dbAs` gate (zero
  `dbService()`), reporter anonymity (`CAMPAIGN_REPORT_COLUMNS`), and zero
  nested `.card .card` (`#576` / `#582`).
- `/tro-ly` OpenGraph Card, Proxy Exemption, Footer, Cross-links, HTTP 301
  Redirects & Sitemap: adds `buildAssistantOgCardModel()`, 1200×630 PNG OG route
  (`/tro-ly/opengraph-image`, bundled Be Vietnam Pro TTFs, zero outbound
  fetches, `PUBLIC_COVER_CACHE` + `nosniff`), dual-synced `proxy.ts` CDN
  exemption, `SiteFooter.tsx` link preserving strictly 3 `<nav>` landmarks,
  contextual cross-links on `/kiem-tra-ai`, `/du-toan`, `/de-xuat-csr`,
  `/nghi-dinh-93`, and `/tao-chien-dich`, 3 explicit `statusCode: 301` redirects
  (`/assistant`, `/ai-assistant`, `/chat` -> `/tro-ly`; 41 total), and
  `sitemap.ts` registration (18 static entries) (`#577` / `#580`).

### Give v22 (2026-12-12)

Changes on `dev` since Give v21 (`a187376b`, DOS Claw Ecosystem Agent API
Adapter + Free Pre-Fundraising Organizer & Corporate 1:1 CSR Toolkit — 100%
App-only release, zero database schema changes, shaped by Modern Web Guidance):

- DOS Claw Agent API Adapter for 4-Layer AI Screening Engine: adds zero-dep
  `server-only` RFC 7523 ES256 (P-256 IEEE P1363) DOS Claw `/v1/apps` client
  (`apps/web/src/server/ai-screening/dosclaw-client.ts`) matching
  `DOS.AI/docs/dosclaw/app-chat-api.md` with strict `https://*.dos.ai` SSRF
  allowlist & `redirect: "error"`, path-traversal guards, fail-closed env
  config, bounded token cache with 30s skew & 401 invalidation, and buffered
  SSE turn reader (15s timeout, 512 KiB cap, `: keepalive`, `agent.message`,
  `session.error`, HTTP `503 agent_starting` / `agent_unavailable` +
  `Retry-After`), wired as primary AI Agent provider in `ai-auditor.ts`
  (`dosclaw:<agentId>`) with Decree 13 PII redaction,
  `<untrusted_campaign_content>` framing, Zod schema + `riskAdjustment` clamp,
  and graceful fallback to Vercel AI Gateway (`#566` / `#569`).
- Browser-Local Transparent Campaign Budget & Milestone Planner (`/du-toan`):
  adds pure exact `BigInt` VND & integer basis-point arithmetic engine
  (`apps/web/src/lib/budget-planner.ts`), 4 balanced Vietnamese campaign
  presets (Học bổng, Nước sạch/Công trình, Cứu trợ khẩn cấp, Dự án sáng tạo
  Back), milestone `%`/VND modes + one-tap last-milestone rebalance, contingency
  `>15%`/`>25%` & Decree 93/2021 diagnostics, resilient `try/catch`
  `localStorage` draft with zero PII & one-tap reset, XSS-safe plain-text &
  Markdown exports, printable A4 summary, and `FAQPage` `safeJsonLd` (`#551` /
  `#567`).
- Browser-Local 1-Page Corporate 1:1 Sponsor Matching Proposal Generator
  (`/de-xuat-csr`): adds pure exact `BigInt` VND CSR matching calculator
  (`apps/web/src/lib/csr-proposal.ts`) with 3 Vietnamese CSR sector presets,
  strict in-memory-only RAM state for sponsor/organizer contact PII (zero
  `localStorage`/`sessionStorage`/`fetch` writes), embedded zero-custody, Decree
  93/2021 reconciliation & non-binding proposal disclosures, XSS-safe Zalo/Email
  pitch + structured 1-page A4 proposal exports, printable A4 layout, and
  `FAQPage` `safeJsonLd` (`#552` / `#568`).
- `/du-toan` & `/de-xuat-csr` OpenGraph Cards, Proxy Exemption, Footer,
  Cross-links, HTTP 301 Redirects & Sitemap: adds
  `buildBudgetPlannerOgCardModel()` & `buildCsrProposalOgCardModel()`, 1200×630
  PNG OG routes (`/du-toan/opengraph-image`, `/de-xuat-csr/opengraph-image`,
  bundled Be Vietnam Pro TTFs, zero outbound fetches, `PUBLIC_COVER_CACHE` +
  `nosniff`), dual-synced `proxy.ts` CDN exemptions, `SiteFooter.tsx` links
  preserving strictly 3 `<nav>` landmarks, contextual cross-links on
  `/don-vi-to-chuc`, `/doanh-nghiep`, `/tao-chien-dich`, `/nghi-dinh-93`,
  `/du-toan`, and `/de-xuat-csr`, 4 explicit `statusCode: 301` redirects
  (`/budget-planner`, `/budget` -> `/du-toan`; `/csr-proposal`,
  `/sponsor-proposal` -> `/de-xuat-csr`; 38 total), and `sitemap.ts`
  registration (17 static entries) (`#553` / `#570`).

### Give v21 (2026-12-12)

Changes on `dev` since Give v20 (`0bb652ab`, 4-Layer AI Trust & Anti-Fraud
Screening Engine + DOSafe Ecosystem API Integration across Public, Admin, and
Organizer Surfaces — 100% App-only release, zero database schema changes, shaped
by Modern Web Guidance & Vercel AI SDK):

- 4-Layer AI Trust & Anti-Fraud Screening Engine + DOSafe API Client + Vercel AI
  SDK Auditor: installs `ai@^7.1.4`, adds client-safe types, 47-bank Napas
  `VN_BANK_BIN_TO_DOSAFE_CODE`, Decree 13 display masking, and synthetic demo
  presets (`lib/ai-screening/types.ts`), adds SSRF-hardened DOSafe API client
  (`server/ai-screening/dosafe-client.ts`) calling
  `POST https://api.dos.ai/v1/dosafe/check` (`phone`, `bank_account`,
  `organization`, `facebook`, `telegram`, `email`) and `/url-check` with strict
  `*.dos.ai` HTTPS & private/loopback host rejection, Bearer/API-key/hashed-web
  auth priority, 4.5s timeout, and fail-open resilience, adds Vercel AI SDK
  structured auditor (`ai-auditor.ts`, `generateText` + `Output.object` via AI
  Gateway `google/gemini-2.5-flash`) with Decree 13 PII redaction,
  `<untrusted_campaign_content>` prompt-injection framing, clamped `-15..30`
  risk adjustment with critical-flag floor guard, and graceful no-key fallback,
  plus 4 deterministic layers (phone, bank Decree 93 dedicated-account & name
  match, organizer trust, campaign off-platform/urgency & exact `BigInt`
  goal-vs-milestone checks), RLS-scoped Give DB cross-check (`dbAs`, zero
  `dbService()`), and HMAC-SHA256 sliding-window rate limiter (`#554` /
  `#559`).
- Public Community AI & DOSafe Trust Checker (`/kiem-tra-ai`): adds public
  Server Action (`app/actions/ai-checker.ts`) enforcing silent `website`
  honeypot, 6 live checks/15m per HMAC-hashed IP (unlimited safe synthetic demo
  presets), anonymous public RLS campaign lookup (`dbAs()`), and zero PII
  storage/logging, paired with 2-tab Vietnamese UI (`AiCheckerClient.tsx`,
  `page.tsx`) supporting Give campaign URL/slug OR ad-hoc SĐT/bank/organizer/post
  checks, 2 one-tap demo presets, live 4-pillar DOSafe + AI verdict, Decree
  13/2023 notice, calm disclaimer, and `FAQPage` `safeJsonLd` (`#555` / `#561`).
- Admin 4-Layer AI & DOSafe Screening Workbench (`/admin/ai-screening`) & Inline
  Triggers: adds strict staff-gated workbench (`dbAs(session.accessToken)`, zero
  `dbService()`, `MODERATION_ROLES`/`FINANCE_ROLES`, 60 checks/hr staff rate
  limit, `CAMPAIGN_REPORT_COLUMNS` reporter anonymity) with pending review queue
  1-click screening & ad-hoc entity lookup, plus navigation item in
  `admin/layout.tsx` and inline **"Thẩm định AI"** triggers in `/admin`,
  `/admin/accounts`, and `/admin/reports` (`#556` / `#562`).
- Organizer Pre-Submission AI Self-Check (`/me/campaigns/[id]`): adds
  `AiPrecheckCard.tsx` and `ai-precheck-action.ts` mounted alongside
  `CampaignReadinessCard` for editable drafts, strictly enforcing `dbAs(token)`,
  10 checks/hr user rate limit, and `#264` co-organizer isolation (co-editors
  receive `content_only` screening with zero owner phone/bank exposure) (`#557`
  / `#560`).
- `/kiem-tra-ai` OpenGraph Card, Proxy Exemption, Footer, Cross-links, HTTP 301
  Redirects & Sitemap: adds `buildAiCheckerOgCardModel()` & 1200×630 PNG OG
  route (`/kiem-tra-ai/opengraph-image`, bundled Be Vietnam Pro TTFs, zero
  outbound fetches, `PUBLIC_COVER_CACHE` + `nosniff`), dual-synced `proxy.ts`
  CDN exemption, `SiteFooter.tsx` link preserving strictly 3 `<nav>` landmarks,
  contextual cross-links on `/minh-bach`, `/nghi-dinh-93`, `/don-vi-to-chuc`, 3
  explicit `statusCode: 301` redirects (`/ai-check`, `/scam-check`, `/check` ->
  `/kiem-tra-ai`; 34 total), and `sitemap.ts` registration (`#558` / `#563`).

### Give v20 (2026-12-11)

Changes on `dev` since Give v19 (`a898229e`, Canonical Vietnamese Trust, Legal &
Contact Pages + Interactive Browser-Local Decree 93/2021 Compliance
Self-Assessment Tool — 100% App-only release, zero database schema changes,
shaped by Modern Web Guidance):

- Interactive Browser-Local Decree 93/2021 Compliance Self-Assessment Tool
  (`/nghi-dinh-93`): adds pure browser-local Decree 93/2021 evaluation engine
  (`apps/web/src/lib/decree-93-checklist.ts`) covering 10 statutory criteria
  across 3 lifecycle phases (opening notice & dedicated account under Art. 17,
  receipt tracking & 90-day cutoff under Art. 17/19, disbursement & public
  disclosure under Art. 18/19/20), resilient `try/catch` `localStorage` state
  with one-tap reset, XSS-safe plain-text copyable/printable Article 17 opening
  notice & Article 19 closing report templates, calm non-legal-advice
  disclaimer, `FAQPage` `safeJsonLd`, and zero server/network uploads (`#543` /
  `#547`).
- Canonical Vietnamese Trust, Legal & Contact Pages (`/gioi-thieu`,
  `/dieu-khoan`, `/bao-mat`, `/lien-he`): adds Give mission & zero-custody /
  0%-platform-fee overview (`/gioi-thieu`), Vietnam-first Terms of Service
  clarifying technological intermediary status and organizer Decree 93/2021
  obligations (`/dieu-khoan`), Decree 13/2023/NĐ-CP Personal Data Protection &
  Privacy Policy documenting public statement PII masking, browser-local tools,
  and Article 9 data-subject rights (`/bao-mat`), and Contact & Abuse Reporting
  Hub centralized on `GIVE_CONTACT_EMAIL` (`hi@give.vn`) with `[BÁO CÁO VI
PHẠM]` channel (`/lien-he`), all with `WebPage`/`FAQPage` `safeJsonLd` and
  `DESIGN.md` semantic tokens (`#544` / `#546`).
- Trust & Decree 93 OG Cards, Proxy CDN Exemption, Footer, HTTP 301 Redirects,
  Cross-links & Sitemap: adds `buildDecree93OgCardModel()` and
  `buildAboutOgCardModel()` in `lib/og-cards.ts`, dynamic 1200×630 PNG OG routes
  at `/nghi-dinh-93/opengraph-image` and `/gioi-thieu/opengraph-image` (bundled
  local Be Vietnam Pro TTFs, zero outbound fetches, `PUBLIC_COVER_CACHE` +
  `nosniff`), dual-synced `proxy.ts` CDN exemptions (`EXACT_PUBLIC_OG_IMAGE_RE`
  - `config.matcher`), `SiteFooter.tsx` integration preserving strictly 3
    `<nav>` landmarks, 6 explicit `statusCode: 301` redirects (`/about`, `/terms`,
    `/privacy`, `/contact`, `/decree-93`, `/nd-93` -> canonical Vietnamese slugs;
    31 redirects total), contextual cross-links on `/don-vi-to-chuc` &
    `/minh-bach`, and `sitemap.ts` SEO registration (`#545` / `#548`).

### Give v19 (2026-12-11)

Changes on `dev` since Give v18 (`73782139`, Vietnamese Public URL Slugs,
Homepage 6-Project Sample Showcase & Horizontal Layout Fix — 100% App-only
release, zero database schema changes, shaped by Modern Web Guidance):

- Horizontal Viewport Overflow & Sticky Header Alignment Fix: adds sticky-safe
  `overflow-x: clip` on `html` & `body`, `w-full min-w-0` on `<main id="main">`,
  `w-full` + balanced flex-shrink / `whitespace-nowrap` on `<SiteHeader>`, and
  explicit `box-sizing: border-box` + `min-width: 0` on `@utility container-page`
  to eliminate rightward content shift and header clipping while preserving
  `position: sticky`, 44px touch targets, and `/embed` isolation (`#535` /
  `#538`).
- Rich Homepage & Discovery 6-Project Sample Showcase (0-DB Live Fallback):
  expands `lib/demo-campaign.ts` to 6 reconciled Vietnamese sample projects
  (4 `give` charity campaigns + 2 `back` creative reward projects) with built-in
  semantic-token 16:9 SVG covers (`SampleProjectCover`), adds Hero right-column
  `SampleFeaturedReceipt` and below-Hero tabbed `SampleShowcaseStrip` on `/`
  plus sample fallback cards on discovery when DB has 0 live campaigns (zero
  interference when real DB campaigns exist), upgrades interactive multi-project
  showcase (`?du-an=<slug>`) with `back` reward-tier selection, and enforces
  strict non-transfer safety (`Ngân hàng Minh họa (Demo Bank)`,
  `DEMO-93-GIVE-2026`, zero real BINs/accounts/VietQR) (`#536` / `#539`).
- Full Vietnamese Public URL Slugs, HTTP 301 Redirects, Proxy & SEO Sitemap:
  physically moves all 14 public route trees to canonical Vietnamese ASCII slugs
  (`/chien-dich`, `/chien-dich/[slug]` + `/sao-ke`, `/sao-ke/export`,
  `/bao-cao`, `/cap-nhat`, `/ap-phich`, `/dong-hanh`, `/danh-muc`, `/to-chuc`,
  `/minh-bach`, `/tao-chien-dich`, `/doanh-nghiep`, `/don-vi-to-chuc`,
  `/trai-nghiem`, `/kiem-tra-sao-ke`), preserves `/u/[handle]`, `/embed/*`,
  `/me/*`, `/admin/*`, and `/api/*`, adds 25 ordered `statusCode: 301` redirects
  in `next.config.ts` (31 tests), syncs `proxy.ts` CDN exemptions &
  `config.matcher`, and updates `sitemap.ts`, `robots.ts`, JSON-LD, OG cards,
  email templates, and all internal links (`#537` / `#540`).

### Give v18 (2026-12-11)

Changes on `dev` since Give v17 (`31204d0c`, Vietnamese Bank Statement Parsers &
Privacy-First In-Browser Statement Checker — 100% App-only release, zero
database schema changes, shaped by Modern Web Guidance):

- Production Vietnamese Bank Statement Parsers (`mb-bank`, `vietcombank`,
  `bidv`, `acb`): adds shared table/balance/PII parser core (`sheet/table.ts`)
  and 4 new production bank statement parsers registered in
  `apps/web/src/server/statement-parsers/index.ts` alongside Techcombank
  (`970407`) — MB Bank (`970422`), Vietcombank (`970436`), BIDV (`970418`), and
  ACB (`970416`) — immediately enabling all 5 banks in `/me/statements` with
  exact `bigint` VND math, running-balance continuity verification (oldest-first
  & newest-first with ambiguous order refusal), `normalizeStatement` contract
  honesty, cross-bank banner rejection, explicit VND enforcement, and
  `counterpartyAccount` masking (`****XXXX`) in both `tx` and `raw.cells`, with
  393 parser Vitest tests (`#527` / `#530`).
- Privacy-First In-Browser Statement Reconciliation Checker
  (`/demo/statement-checker`): adds pure zero-upload client-side reconciliation
  engine (`apps/web/src/lib/statement-checker/`) supporting RFC 4180 CSV/TSV
  plus lazy-loaded `read-excel-file/browser` `.xlsx` parsing, 5-bank auto-detect
  (MB, VCB, BIDV, ACB, Techcombank + Generic VN fallback), VN phone/CCCD/account
  PII masking preserving Crockford Base32 mod-31 `GV[2-9A-Z]{7}` &
  `GV-DEMO-...` codes, exact `BigInt` VND summaries, running-balance continuity
  checks, 5 MB / 5,000-row caps with 100-row table pagination, and 5 one-tap
  synthetic bank samples on `/demo/statement-checker` (`StatementCheckerClient`,
  zero server/DB imports, 105 `client-boundary` checks + 30 new Vitest tests,
  `#528` / `#531`).
- Statement Checker OpenGraph Card, Proxy CDN Exemption, Cross-links & Sitemap:
  adds `buildStatementCheckerOgCardModel()` in `lib/og-cards.ts`, 1200x630
  `/demo/statement-checker/opengraph-image.tsx` (bundled local TTFs, zero
  outbound fetches, `PUBLIC_COVER_CACHE` + `nosniff`), extends both
  `EXACT_PUBLIC_OG_IMAGE_RE` and `config.matcher` in `src/proxy.ts`, updates
  `/demo`, `/for-organizers` (5 supported banks + FAQ), and `/me/statements`
  with quiet `min-h-11` cross-links, and registers `/demo/statement-checker` in
  `sitemap.ts`, with Vitest suites (`#529` / `#532`).

### Give v17 (2026-12-11)

Changes on `dev` since Give v16 (`d69ec082`, Interactive Showcase Demo & Dynamic
Social OpenGraph Cards — 100% App-only release, zero database schema changes,
shaped by Modern Web Guidance):

- Dynamic Social OpenGraph Cards (`/for-sponsors`, `/for-organizers`, `/demo`) &
  Proxy CDN Exemption: adds `BrandOgCardModel`, `buildSponsorLandingOgCardModel`,
  `buildOrganizerLandingOgCardModel`, `buildDemoOgCardModel`, and
  `renderBrandOgCard` in `apps/web/src/lib/og-cards.ts` (bundled local Be Vietnam
  Pro TTFs, `sanitizeOgText()`, zero outbound HTTP requests, `OG_COLORS` tokens,
  `PUBLIC_COVER_CACHE` + `nosniff`), adds `opengraph-image.tsx` routes for
  `/for-sponsors`, `/for-organizers`, and `/demo`, and extends
  `EXACT_PUBLIC_OG_IMAGE_RE` + `config.matcher` in `apps/web/src/proxy.ts` to
  exempt those 3 public OG endpoints from session cookie refresh while preserving
  HTML/admin protection, with Vitest suites (#519 / #523).
- Interactive 60-Second Showcase Demo (`/demo`): adds pure zero-DB illustrative
  dataset (`apps/web/src/lib/demo-campaign.ts` — _Nước sạch Vùng cao Bản Mây_,
  reconciled integer VND accounting, fake bank `Ngân hàng Minh họa (Demo Bank)` /
  `DEMO-93-GIVE-2026`, zero real bank BINs or EMVCo VietQR payloads), 4-tab
  interactive `DemoShowcase.tsx` (CSR 1:1 simulator + stamped non-scannable SVG
  QR mock, instant Vietnamese diacritic-insensitive bank-statement filter &
  search, milestone disbursement proofs, and Decree 93/2021 dossier preview),
  and `/demo` page with unmistakable top & bottom non-payment disclaimers, with
  Vitest suites (#520 / #522).
- Partner Funnel Cross-linking & SEO Sitemap: adds quiet `/demo` links (`min-h-11`,
  preserving strictly 1 `.btn-primary` per screen region) on `/for-sponsors` and
  `/for-organizers`, adds `/demo` under `Minh bạch` in `SiteFooter` (preserving
  the 4-column layout; `SiteHeader` untouched), and registers `/demo` in
  `sitemap.ts`, with Vitest suites (#521 / #524).

### Give v16 (2026-12-10)

Changes on `dev` since Give v15 (`6de44d9e`, Growth & First-Traction Partner Kit
— 100% App-only release, zero database schema changes, shaped by Modern Web
Guidance):

- Zero-DB Partner Pilot Inquiry Engine & `PilotInquiryForm`: adds strict Zod
  schema & header-injection sanitization (`lib/partner-inquiry.ts`), bounded
  HMAC-SHA256 sliding-window IP rate limiter (`server/partners/inquiry-rate-limit.ts`),
  HTML-escaped email dispatch reusing `emailSettingsFromEnv()` to
  `GIVE_CONTACT_EMAIL` (default `hi@give.vn`, documented in `apps/web/.env.example`),
  silent-success honeypot Server Action (`app/actions/partner-inquiry.ts`), and
  accessible `PilotInquiryForm` (`PilotInquiryForm.tsx` + `PilotInquiryFormClient.tsx`)
  with post-interaction validation, inline status callout, and global toast
  feedback, with 28 Vitest tests (#511 / #515).
- Interactive Partner Calculators & FAQ Accordions: adds pure integer VND math
  helpers (`lib/partner-calculators.ts` reusing `computeSponsorMatchPreview`),
  interactive CSR 1:1 `SponsorMatchCalculator` (cap/donor presets, 50%/50%
  `Progress` bar, concise `sr-only` `aria-live="polite"` summary, and explicit
  zero-custody Vietnamese disclaimer), `OrganizerFeeComparison` (0% platform
  fee & direct VietQR table with goal presets and accessible scrollable
  region), and RSC-compatible `PartnerFaqAccordion` (`SPONSOR_FAQS`,
  `ORGANIZER_FAQS`, `forceMount` + `print:block` SEO/print support), with 15
  Vitest tests (#512 / #514).
- Executive Partner Landing Pages, Home/Footer Links & SEO Sitemap: adds
  `/for-sponsors` (Corporate CSR 1:1 Sponsor Matching) and `/for-organizers`
  (Verified Charities, Volunteer Clubs & KOLs) with Vietnamese canonical &
  OpenGraph metadata, `safeJsonLd` `FAQPage` JSON-LD, 3-step zero-custody &
  0%-fee editorial flows, embedded calculators, FAQs, and `PilotInquiryForm`,
  links both pages cleanly in `SiteFooter` (preserving the 4-column layout) and
  the Home organizer band (preserving 1 primary CTA), and registers both routes
  in `sitemap.ts`, with Vitest suites (#513 / #516).

### Give v15 (2026-12-10)

Changes on `dev` since Give v14 (`716c022f`, Modern Web Platform & `shadcn/ui`
Core Foundation — 100% App-only release, zero new database migrations, shaped by
Modern Web Guidance):

- `shadcn/ui` form & feedback primitives and global Radix `Toast` system: adds
  `Input.tsx`, `Textarea.tsx`, Radix `Label.tsx`, `Select.tsx`, `Checkbox.tsx`,
  `Separator.tsx`, upgrades `Field.tsx` with post-interaction `:user-invalid`
  styling and accessible `role="alert"` error linking, and adds global Radix
  `Toast` / `Toaster` mounted in `apps/web/src/app/layout.tsx` (mobile safe-area
  clearance above `MobileActionBar`), wired into `CopyButton`, `ShareButtons`,
  and `ActionForm`, with Vitest suites (#503 / #508).
- `shadcn/ui` data display primitives (`Table`, `Progress`, `Accordion`) and
  statement / FAQ modernization: adds composable `Table.tsx` (accessible
  scrollable region and sticky headers adopted in Admin `DataTable`,
  `StatementPreview`, and `DisbursementBreakdownCard`), Radix `Progress.tsx` with
  fractional valuetext and print-exact fills adopted in `ProgressBar`, and Radix
  `Accordion.tsx` adopted in `CampaignFaqAccordion` with `forceMount` +
  `print:block` preserving SEO and Decree 93 printing, with Vitest suites
  (#504 / #507).
- Home Hero & Campaign/Statement UX + Core Web Vitals polish: adds
  above-the-fold `priority` / `fetchPriority="high"` on first 3 Home cards,
  secondary CTA & verified-statement clarity on `FeaturedReceipt`, print-safe
  `content-visibility: auto` on off-screen statement and report rows
  (`index >= 6`), and 1-tap VND preset chips + flat layout on
  `SponsorMatchCard`, with Vitest suites (#505 / #506).
- Mandatory Modern Web Guidance rule, Browser Support Policy, `shadcn/ui`
  foundation & legacy JS modernization: establishes the mandatory
  `/modern-web-guidance` workflow in `AGENTS.md` and baseline browser support
  matrix in `DESIGN.md` (Chromium 120+, Safari 17.4+, Firefox 128+, iOS Safari
  17.4+), initializes the `shadcn/ui` core foundation (`radix-ui@1.8.4`, `cva`,
  `tailwind-merge` with custom `extendTailwindMerge` configuring Give typography
  and shadow class groups in `apps/web/src/lib/utils.ts`, `components.json`,
  `cn()`), adds `apps/web/src/test-utils/radix-dom.ts` test helper for DOM
  environment compatibility in Vitest (`happy-dom`), and modernizes 24/25
  verified legacy mutable sort/reverse findings across app routes and workbench
  libraries to immutable ES2023 `.toSorted()` and `.toReversed()` (#496 / #499).
- `shadcn/ui` `Dialog` primitive and accessible modal overlays: adds
  `apps/web/src/components/ui/Dialog.tsx` wrapping `@radix-ui/react-dialog` with
  Give semantic tokens and 150ms opacity-only `@starting-style` transitions,
  replaces hand-rolled portals and custom focus-trapping in `ModalDialog.tsx`
  with backward-compatible `Dialog` integration, and upgrades
  `apps/web/src/components/campaign/CampaignGallery.tsx` lightbox with responsive
  touch/swipe navigation, native keyboard controls, and full ARIA semantics,
  with Vitest suites (#497 / #500).
- `shadcn/ui` core primitives and Modern Web Guidance overlay polish: adds
  `apps/web/src/components/ui/Button.tsx` (built on `cva` + Radix `Slot`
  `asChild` for unified polymorphic links and buttons with Give variants and
  elevations), `Badge.tsx` (cva variants with semantic status tokens),
  `Callout.tsx` (cva variants and semantic borders), composable `Card.tsx`
  (`CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`,
  `CardAction`), `Skeleton.tsx` (`aria-hidden` decorative skeleton loading with
  pulse animation), new Radix-based primitives `Tooltip.tsx`
  (`@radix-ui/react-tooltip` with touch dismissal) and `ClientTabs.tsx`
  (`@radix-ui/react-tabs` with keyboard arrow navigation), and polishes
  overlays in `Dropdown.tsx`, `Disclosure.tsx`, `CopyButton.tsx`, and
  `ShareButtons.tsx` while preserving no-JS `<details>` fallbacks and
  `DESIGN.md` invariants, with Vitest suites (#498 / #501).

### Give v14 (2026-12-10)

Changes on `dev` since Give v13 (`30869166`, Corporate Sponsor Matching 1:1 MVP
— includes `DOS/DOS.Me#2394` database schema and reconciliation RPCs on Beta):

- Corporate Sponsor Matching 1:1 database schema & zero-custody /
  zero-double-counting bank-statement reconciliation RPCs: adds
  `give.campaign_sponsor_matches`, extends `inbound_explanations.kind` with
  `'sponsor_match'`, and adds `give.reconcile_sponsor_match_transfer`,
  `give.list_public_campaign_sponsor_matches`, `give.list_admin_sponsor_matches`,
  `give.admin_upsert_sponsor_match`, and `give.admin_set_sponsor_match_status`,
  with 75 pgTAP tests (`give_sponsor_matching.test.sql`) (#489 /
  DOS/DOS.Me#2394, on Beta).
- Public Corporate Sponsor Matching 1:1 Card, interactive impact calculator,
  Decree 93 Section 2.1 disclosure, and statement labeling: adds
  `apps/web/src/lib/sponsor-matching.ts` (`listPublicCampaignSponsorMatches`,
  `parsePublicSponsorMatchRow`, `partitionSponsorMatches`,
  `computeSponsorMatchPreview`, `formatSponsorMatchRatio`,
  `sponsorMatchStatusMeta`, `sanitizeSponsorExternalUrl`,
  `sanitizeSponsorLogoUrl`, `sponsorMonogram`) and
  `apps/web/src/components/campaign/SponsorMatchCard.tsx` for `/campaigns/[slug]`,
  adds Decree 93 Section 2.1 sponsor-matching disclosure to
  `apps/web/src/lib/campaign-dossier.ts` and
  `apps/web/src/app/campaigns/[slug]/report/page.tsx`, and adds the
  `'sponsor_match'` statement label in `apps/web/src/lib/statement.ts`, with
  Vitest suites (#490 / #492).
- Admin Corporate Sponsor Matching & Bank Statement Reconciliation Workbench
  (`/admin/matches` and `GET /admin/matches/export`): adds
  `apps/web/src/lib/admin-matches-workbench.ts` (`isMatchesFinanceStaffStrict`,
  `parseAdminMatchesFilters`, `adminMatchesHref`, `adminMatchesExportHref`,
  `adminMatchesExportFilename`, `listAdminSponsorMatches`,
  `listEligibleGiveCampaigns`, `listReconcilableBankTransactions`,
  `buildAdminSponsorMatchWorkbenchItem`, `computeAdminMatchesSummary`,
  `buildAdminMatchesWorkbench`, `fetchAdminMatchesWorkbench`,
  `fetchAdminMatchesForExport`, `filterAndSortAdminMatches`,
  `neutralizeMatchesCsvCell`, `buildAdminMatchesCsv`,
  `MATCHES_EXPORT_PRIVATE_HEADERS`, strict `FINANCE_ROLES` RBAC under
  `dbAs(session.accessToken)` with zero `dbService()`, four-eyes guard, and
  admin nav/queue/error wiring), adds `apps/web/src/app/admin/matches/page.tsx`,
  `AdminMatchesWorkbench.tsx`, `SponsorMatchCard.tsx`, `ReconcileMatchForm.tsx`,
  `actions.ts`, and `error.tsx`, and adds `GET /admin/matches/export` (UTF-8 BOM
  and RFC-4180 DDE-safe CSV with the 6 private/noindex headers:
  `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`,
  `Vary: Cookie`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`), with
  Vitest suites (#491 / #493).

### Give v13 (2026-12-10)

Changes on `dev` since Give v12 (`03a44a11`, 100% App-only release — zero new
database migrations):

- Organizer Campaign Portfolio Command Center 2.0 (`/me/campaigns` and
  `GET /me/campaigns/export`): adds `apps/web/src/lib/my-campaigns-workbench.ts`
  (`parseMyCampaignsFilters`, `hasActiveMyCampaignsFilters`,
  `hasNonDefaultMyCampaignsParams`, `myCampaignsHref`, `myCampaignsExportHref`,
  `myCampaignsExportFilename`, `isPendingWorkflowStatus`,
  `isEndedPortfolioStatus`, `foldVietnameseSearchText`,
  `matchesCampaignSearchQuery`, `matchesCampaignStatusFilter`,
  `filterAndSortMyCampaigns`, `buildMyCampaignsPortfolio`,
  `loadMyCampaignsWorkbench`, `neutralizeCampaignCsvCell`, `myCampaignCsvRow`,
  `buildMyCampaignsCsv`, strictly caller-authenticated `dbAs(session.accessToken)`
  with zero `dbService()`, preserving `#264` owner-only isolation via
  `loadOrganizerDashboard` so co-organizer editors never trigger owner-only
  queries or receive owner-only pending action counts, portfolio KPI strip,
  status/type/role/search/sort filters with Vietnamese diacritic folding),
  upgrades `apps/web/src/app/me/campaigns/page.tsx` + `PortfolioKpiStrip.tsx` +
  `CampaignFilterBar.tsx` + `CampaignPortfolioList.tsx` + `error.tsx`, and adds
  `GET /me/campaigns/export` (UTF-8 BOM + RFC-4180 DDE-safe portfolio CSV,
  `X-Export-Filtered: true|false`, fail-closed `401`/`503`, and strict private
  `no-store` / `Vary: Cookie` / `no-referrer` / `nosniff` / `noindex, nofollow`
  headers), with Vitest suites (#477 / #486).
- Supporter Followed Organizers & Campaign Watchlist Command Center 2.0
  (`/me/following` and `GET /me/following/export`): adds
  `apps/web/src/lib/following-workbench.ts` (`parseFollowingWorkbenchFilters`,
  `hasActiveFollowingFilters`, `hasActiveCampaignOnlyFilters`,
  `hasActiveFollowingControls`, `followingWorkbenchHref`, `followingExportHref`,
  `followingExportFilename`, `foldVietnameseSearchText`,
  `matchesFollowingWorkbenchStatus`, `matchesFollowedCampaignQuery`,
  `matchesFollowedOrganizerQuery`, `countFollowingWorkbenchByStatus`,
  `computeFollowingSummary`, `filterAndSortFollowedCampaigns`,
  `filterFollowedOrganizers`, `loadFollowingWorkbenchData`,
  `loadFollowingExportData`, `neutralizeFollowingCsvCell`,
  `buildFollowingWatchlistCsv`, strictly caller-authenticated
  `dbAs(session.accessToken)` with zero `dbService()`, status/type/supported/
  search/sort filters with Vietnamese diacritic folding, watchlist KPI summary
  strip, and pre-launch/non-public total masking), upgrades
  `apps/web/src/app/me/following/page.tsx` + `FollowingSummaryStrip.tsx` +
  `FollowingFilterBar.tsx` + `error.tsx`, and adds `GET /me/following/export`
  (UTF-8 BOM + RFC-4180 DDE-safe watchlist CSV emitting only safe public-facing
  fields with zero internal IDs or non-public totals,
  `X-Export-Filtered: true|false`, fail-closed `401`/`503`, and strict private
  `no-store` / `Vary: Cookie` / `no-referrer` / `nosniff` / `noindex, nofollow`
  headers), with Vitest suites (#478 / #485).
- Admin Account-Swap & Own-Transfer Governance Workbench 2.0
  (`/admin/account-swaps`, `GET /admin/account-swaps/export`,
  `/admin/own-transfers`, and `GET /admin/own-transfers/export`): adds
  `apps/web/src/lib/admin-swaps-workbench.ts` (`neutralizeSwapsCsvCell`,
  `isSwapsFinanceStaffStrict`, `parseAdminAccountSwapsFilters`,
  `hasActiveAdminAccountSwapsFilters`, `countActiveAdminAccountSwapsFilters`,
  `adminAccountSwapsHref`, `adminAccountSwapsExportHref`,
  `adminAccountSwapsExportFilename`, `buildAdminAccountSwapWorkbenchItem`,
  `computeAdminAccountSwapsSummary`, `buildAdminAccountSwapsWorkbench`,
  `fetchAdminAccountSwapsWorkbench`, `filterAndSortAdminAccountSwaps`,
  `buildAdminAccountSwapsCsv`, `parseAdminOwnTransfersFilters`,
  `hasActiveAdminOwnTransfersFilters`, `countActiveAdminOwnTransfersFilters`,
  `adminOwnTransfersHref`, `adminOwnTransfersExportHref`,
  `adminOwnTransfersExportFilename`, `buildAdminOwnTransferSwapItem`,
  `computeAdminOwnTransfersSummary`, `buildAdminOwnTransfersWorkbench`,
  `fetchAdminOwnTransfersWorkbench`, `filterAndSortAdminOwnTransfers`,
  `filterMarkedOwnTransfers`, `buildAdminOwnTransfersCsv`, strictly
  caller-authenticated `dbAs(session.accessToken)` enforcing `FINANCE_ROLES`
  (`finance`, `admin`) via `isSwapsFinanceStaffStrict(db)` with zero
  `dbService()`, ready/blocked/pending/decided swap governance triage with
  self-owned conflict & wait-age cues, and own-transfer reconciliation exposure
  & matchable/waiting/sent-elsewhere leg tracking), upgrades
  `apps/web/src/app/admin/account-swaps/page.tsx` +
  `AdminAccountSwapsWorkbench.tsx` + `SwapGovernanceCard.tsx` + `error.tsx` and
  `apps/web/src/app/admin/own-transfers/page.tsx` +
  `AdminOwnTransfersWorkbench.tsx` + `OwnTransferSwapCard.tsx` + `error.tsx`,
  and adds `GET /admin/account-swaps/export` and
  `GET /admin/own-transfers/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV,
  `X-Export-Filtered: true|false`, fail-closed `401`/`403`/`503`, and strict
  private `no-store` / `Vary: Cookie` / `no-referrer` / `nosniff` /
  `noindex, nofollow` headers), with Vitest suites (#479 / #484).
- Admin Trust & Safety Campaign Reports Moderation Workbench 2.0
  (`/admin/reports` and `GET /admin/reports/export`): adds
  `apps/web/src/lib/admin-reports-workbench.ts` (`isReportsModerationStaffStrict`,
  `computeWaitHours`, `classifyReportSlaBucket`, `formatReportAge`,
  `enrichUnresolvedReportItem`, `enrichResolvedReportItem`,
  `computeAdminReportsSummary`, `buildAdminReportsWorkbench`,
  `fetchAdminReportsWorkbench`, `parseAdminReportsFilters`,
  `hasActiveAdminReportsFilters`, `countActiveAdminReportsFilters`,
  `adminReportsHref`, `adminReportsExportHref`, `adminReportsExportFilename`,
  `filterAndSortUnresolvedReports`, `filterResolvedReports`,
  `paginateAdminReports`, `neutralizeReportCsvCell`, `buildAdminReportsCsv`,
  strictly caller-authenticated `dbAs(session.accessToken)` enforcing
  `MODERATION_ROLES` (`moderator`, `admin`) with zero `dbService()`, strict
  reporter anonymity emitting zero reporter user IDs/emails/identities, SLA
  aging buckets `urgent` (`>= 48h`) / `warning` (`>= 24h`) / `fresh`,
  triage/reason/search/sort filters, and bounded `ADMIN_REPORTS_SCAN_LIMIT = 200`
  truncation disclosure), upgrades `apps/web/src/app/admin/reports/page.tsx` +
  `AdminReportsWorkbench.tsx` + `CampaignReportCards.tsx` +
  `ReportsMetricsSummary.tsx` + `error.tsx`, and adds `GET /admin/reports/export`
  (UTF-8 BOM + RFC-4180 DDE-safe governance CSV preserving reporter anonymity,
  `X-Export-Filtered: true|false`, `X-Give-Truncated: true|false`, fail-closed
  `401`/`403`/`503`, and strict private `no-store` / `Vary: Cookie` /
  `no-referrer` / `nosniff` / `noindex, nofollow` headers), with Vitest suites
  (#480 / #483).
- Admin Staff RBAC Directory & Role-Audit Governance Workbench 2.0
  (`/admin/roles` and `GET /admin/roles/export`): adds
  `apps/web/src/lib/admin-roles-workbench.ts` (`parseAdminRolesFilters`,
  `hasActiveAdminRolesFilters`, `countActiveAdminRolesFilters`, `adminRolesHref`,
  `adminRolesExportHref`, `adminRolesExportFilename`, `isRolesAdminStrict`,
  `computeAdminRolesSummary`, `buildAdminRolesWorkbench`,
  `fetchAdminRolesWorkbench`, `foldVietnameseText`, `staffDisplayLabel`,
  `filterAndSortStaff`, `matchesRoleChangeActionFilter`,
  `filterAndSortRoleChanges`, `neutralizeRolesCsvCell`, `buildAdminRolesCsv`,
  `ADMIN_ROLE_CAPABILITY_MATRIX`, strictly caller-authenticated
  `dbAs(session.accessToken)` enforcing `["admin"]`-only via
  `isRolesAdminStrict(db)` before any staff or audit query with zero
  `dbService()`, role capability matrix, role/action/search/sort governance
  filters with Vietnamese diacritic folding), upgrades
  `apps/web/src/app/admin/roles/page.tsx` + `AdminRolesWorkbench.tsx` +
  `StaffDirectoryList.tsx` + `error.tsx`, and adds `GET /admin/roles/export`
  (UTF-8 BOM + RFC-4180 DDE-safe staff directory & role-audit CSV,
  `X-Export-Filtered: true|false`, fail-closed `401`/`403`/`503`, and strict
  private `no-store` / `Vary: Cookie` / `no-referrer` / `nosniff` /
  `noindex, nofollow` headers), with Vitest suites (#481 / #482).

### Give v12 (2026-12-09)

Changes on `dev` since Give v11 (`1ed81816`, 100% App-only release — zero new
database migrations):

- Admin Refund Lifecycle & Unexplained Outgoing Command Center 2.0
  (`/admin/refunds` and `GET /admin/refunds/export`): adds
  `apps/web/src/lib/admin-refunds-workbench.ts` (`isFinanceStaffForRefunds`,
  `loadAdminRefundsWorkbench`, `computeWaitAgeDays`, `classifyAgingBucket`,
  `enrichRefundCampaigns`, `computeAdminRefundsSummary`,
  `parseAdminRefundsFilters`, `countActiveAdminRefundsFilters`,
  `hasActiveAdminRefundsFilters`, `adminRefundsHref`, `adminRefundsExportHref`,
  `adminRefundsExportFilename`, `matchesCampaignStatusFilter`,
  `filterAndSortAdminRefunds`, `neutralizeRefundCsvCell`,
  `buildAdminRefundsCsv`, strictly caller-authenticated `dbAs(session.accessToken)`
  enforcing `FINANCE_ROLES` (`finance`, `admin`) with zero `dbService()`, SLA
  aging buckets `overdue_7d` / `warning_3d` / `fresh`, status/aging/search/sort
  filters, and bounded scan truncation disclosure), upgrades
  `apps/web/src/app/admin/refunds/page.tsx` + `AdminRefundsWorkbench.tsx` +
  `RefundsMetricsSummary.tsx` + `error.tsx`, and adds
  `GET /admin/refunds/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV,
  `X-Export-Truncated: true` when truncated, fail-closed `401`/`403`/`503`, and
  strict private `no-store` / `Vary: Cookie` / `no-referrer` / `nosniff` /
  `noindex, nofollow` headers), with Vitest suites (#465 / #470).
- Admin Receiving-Account Verification & Governance Workbench 2.0
  (`/admin/accounts` and `GET /admin/accounts/export`): adds
  `apps/web/src/lib/admin-accounts-workbench.ts` (`parseAdminAccountsFilters`,
  `hasActiveAdminAccountsFilters`, `countActiveAdminAccountsFilters`,
  `adminAccountsHref`, `adminAccountsExportHref`, `adminAccountsExportFilename`,
  `isAdminAccountsStaffStrict`, `buildAdminAccountWorkbenchItem`,
  `computeAdminAccountsSummary`, `buildAdminAccountsWorkbench`,
  `fetchAdminAccountsWorkbench`, `filterAndSortAdminAccounts`,
  `buildAdminAccountsCsv`, strictly caller-authenticated
  `dbAs(session.accessToken)` enforcing `FINANCE_ROLES` (`finance`, `admin`)
  with zero `dbService()`, status/kind/search/sort governance filters, active
  campaign bindings and verification-readiness cues, and zero
  `verification_code` leakage), upgrades
  `apps/web/src/app/admin/accounts/page.tsx` + `AdminAccountsWorkbench.tsx` +
  `AccountGovernanceCard.tsx` + `error.tsx`, and adds
  `GET /admin/accounts/export` (UTF-8 BOM + RFC-4180 DDE-safe governance CSV
  omitting `verification_code`, `X-Export-Filtered: true|false`, fail-closed
  `401`/`403`/`503`, and strict private `no-store` / `Vary: Cookie` /
  `no-referrer` / `nosniff` / `noindex, nofollow` headers), with Vitest suites
  (#466 / #472).
- Admin Inbound Bank Feeds & Transactional Email Deliverability Health Monitor
  2.0 (`/admin/emails`, `GET /admin/emails/export`, `/admin/inbound`, and
  `GET /admin/inbound/export`): adds
  `apps/web/src/lib/admin-ops-health-workbench.ts` (`isAdminOnlyStrict`,
  `isFinanceOrAdminStrict`, `maskEmailsInText`, `formatDurationHoursVi`,
  `formatMaskedEmailRecipient`, `computeAdminEmailWorkbench`,
  `fetchAdminEmailWorkbench`, `parseAdminEmailFilters`, `adminEmailHref`,
  `adminEmailExportHref`, `adminEmailExportFilename`,
  `filterAndSortAdminEmailItems`, `buildAdminEmailCsv`, `classifyInboundError`,
  `computeAdminInboundWorkbench`, `fetchAdminInboundWorkbench`,
  `parseAdminInboundFilters`, `adminInboundHref`, `adminInboundExportHref`,
  `adminInboundExportFilename`, `filterAndSortAdminInboundItems`,
  `buildAdminInboundCsv`, enforcing `["admin"]`-only via
  `isAdminOnlyStrict(dbAs(token))` before `dbService()` outbox queries on
  `/admin/emails` with strict `maskEmail` + `maskEmailsInText` redaction so raw
  addresses never leak, and strictly caller-authenticated `dbAs(token)` with
  `FINANCE_ROLES` (`finance`, `admin`) and zero `dbService()` on
  `/admin/inbound` with error-category/channel/age-severity triage and zero raw
  payload exposure), upgrades `apps/web/src/app/admin/emails/page.tsx` +
  `AdminEmailsWorkbench.tsx` + `error.tsx` and
  `apps/web/src/app/admin/inbound/page.tsx` + `AdminInboundWorkbench.tsx` +
  `error.tsx`, and adds `GET /admin/emails/export` and
  `GET /admin/inbound/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV,
  `X-Export-Filtered: true|false`, `X-Give-Truncated: true|false`, fail-closed
  `401`/`403`/`503`, and strict private `no-store` / `Vary: Cookie` /
  `no-referrer` / `nosniff` / `noindex, nofollow` headers), with Vitest suites
  (#467 / #474).
- Admin Payment Requests & Fraud-Stop Governance Workbench 2.0
  (`/admin/payment-requests` and `GET /admin/payment-requests/export`): adds
  `apps/web/src/lib/admin-payment-requests-workbench.ts` (`computePaidRatio`,
  `ratioToPercent`, `formatCollectionPercent`, `computeStoppedDurationDays`,
  `enrichPaymentRequestCampaign`, `computeAdminPaymentRequestsSummary`,
  `buildAdminPaymentRequestsWorkbench`, `fetchAdminPaymentRequestsWorkbench`,
  `parseAdminPaymentRequestsFilters`, `hasActiveAdminPaymentRequestsFilters`,
  `countActiveAdminPaymentRequestsFilters`, `adminPaymentRequestsHref`,
  `adminPaymentRequestsExportHref`, `adminPaymentRequestsExportFilename`,
  `filterAndSortAdminPaymentRequests`, `neutralizePaymentRequestCsvCell`,
  `buildAdminPaymentRequestsCsv`, strictly caller-authenticated
  `dbAs(session.accessToken)` enforcing `MODERATION_ROLES` (`moderator`,
  `admin`) with fail-closed JWT/DB error handling and zero `dbService()`,
  collection-ratio & stopped-duration tracking, `active` / `stopped` /
  `refund_owed` filters, and zero internal audit reasons or user PII), upgrades
  `apps/web/src/app/admin/payment-requests/page.tsx` +
  `AdminPaymentRequestsWorkbench.tsx` + `PaymentRequestCampaignCard.tsx` +
  `PaymentRequestsMetricsSummary.tsx` + `error.tsx`, and adds
  `GET /admin/payment-requests/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV,
  `X-Export-Filtered: true|false`, `X-Give-Truncated: true|false`, fail-closed
  `401`/`403`/`503`, and strict private `no-store` / `Vary: Cookie` /
  `no-referrer` / `nosniff` / `noindex, nofollow` headers), with Vitest suites
  (#468 / #471).
- Supporter Notification Command Center & Action Digest 2.0 (`/me/notices` and
  `GET /me/notices/export`): adds `apps/web/src/lib/notices-workbench.ts`
  (`isNoticeWindowFilter`, `normalizeNoticeQuery`,
  `parseNoticeWorkbenchFilters`, `hasActiveNoticeWorkbenchFilters`,
  `noticesWorkbenchHref`, `noticesExportHref`, `noticesExportFilename`,
  `noticeWindowCutoffIso`, `urgentNoticeLabel`, `isUrgentUnreadNotice`,
  `renderNoticeItem`, `foldVietnameseSearchText`, `matchesRenderedNoticeQuery`,
  `noticeCursorFilter`, `listWindowedNotices`, `scanFilteredNoticesBounded`,
  `loadTopicUnreadCounts`, `listUrgentUnreadCandidates`,
  `loadNoticeWorkbenchPage`, `loadNoticesForExport`, `neutralizeNoticeCsvCell`,
  `buildNoticesCsv`, strictly caller-authenticated `dbAs(session.accessToken)`
  scoped to `user_id` under RLS with zero `dbService()`, fail-closed
  `stoppedNoticeCampaigns` suppression so halted campaigns never surface stale
  payment CTAs, per-topic unread counters, urgent-action digest strip,
  7d/30d/90d time windows, Vietnamese diacritic-folded keyword search, and
  bounded `(created_at DESC, id DESC)` scan caps), upgrades
  `apps/web/src/app/me/notices/page.tsx` + `NoticeDigestStrip.tsx` +
  `NoticeFilterBar.tsx` + `error.tsx`, and adds `GET /me/notices/export`
  (UTF-8 BOM + RFC-4180 DDE-safe CSV emitting only rendered user-visible fields
  up to `NOTICE_EXPORT_MAX_ROWS = 1,000`, `X-Export-Filtered: true|false`,
  `X-Export-Truncated: true|false`, `X-Export-Scan-Capped: true` when capped,
  fail-closed `401`/`503`, and strict private `no-store` / `Vary: Cookie` /
  `no-referrer` / `nosniff` / `noindex, nofollow` headers), with Vitest suites
  (#469 / #473).

### Give v11 (2026-12-09)

Changes on `dev` since Give v10 (`edb258bb`, 100% App-only release — zero new
database migrations):

- Backer Reward Fulfillment Command Center & Backing Portfolio Hub
  (`/me/pledges` and `GET /me/pledges/export`): adds
  `apps/web/src/lib/backer-pledges-hub.ts` (`parseBackerPledgesFilters`,
  `hasActiveBackerPledgesFilters`, `backerPledgesHref`,
  `backerPledgesExportHref`, `backerPledgesExportFilename`,
  `publicPledgeCampaignHref`, `publicPledgeStatementLink`,
  `isConfirmedPaidPledge`, `backerPledgeCursorFilter`,
  `listBackerPledgesKeyset`, `scanBackerPledgesBounded`, `listRewardTiersByIds`,
  `buildBackerPledgeItems`, `summarizeBackerPledges`, `filterBackerPledges`,
  `paginateBackerPledges`, `loadBackerPledgesHub`, `buildBackerPledgesCsv`,
  strictly caller-authenticated `dbAs(session.accessToken)` with explicit
  `BACKER_PLEDGE_COLUMNS` / `REWARD_TIER_SUMMARY_COLUMNS` and zero
  `dbService()`, tracking creative-project pledges, reward tiers, shipping and
  fulfillment progress, pending address surveys, VietQR payment deadlines with
  `payments_stopped_at` suppression, and bounded keyset scan up to
  `BACKER_PLEDGES_MAX_ROWS = 5,000` with explicit truncation disclosure),
  `apps/web/src/app/me/pledges/page.tsx` + `BackerPledgesList.tsx` +
  `BackerSurveyBanner.tsx` + `error.tsx` (private dashboard with
  `robots: { index: false, follow: false }`), and `GET /me/pledges/export`
  (UTF-8 BOM + RFC-4180 DDE-safe CSV via `buildCsv`,
  `X-Export-Filtered: true|false`, `X-Give-Truncated: true|false`, fail-closed
  `401`/`503`, and strict private `no-store` / `Vary: Cookie` / `no-referrer` /
  `nosniff` / `noindex, nofollow` headers), with Vitest suites (#453 / #459).
- Organizer Multi-Bank Receiving Accounts & Lifecycle Verification Workbench
  (`/me/accounts` and `GET /me/accounts/export`): adds
  `apps/web/src/lib/accounts-workbench.ts` (`parseAccountsWorkbenchFilters`,
  `hasActiveAccountsFilters`, `accountsWorkbenchHref`, `accountsExportHref`,
  `accountsExportFilename`, `evaluateLegalNameParity`,
  `evaluateReleaseReadiness`, `enrichSwapRequests`,
  `buildAccountWorkbenchItems`, `filterAccountWorkbenchItems`,
  `summarizeAccountsWorkbench`, `buildDecree93ReadinessChecklist`,
  `fetchAccountsWorkbenchData`, `fetchAccountsExportData`,
  `buildAccountsAuditCsv`, strictly caller-authenticated
  `dbAs(session.accessToken)` with zero `dbService()`, advisory Decree 93
  legal-name parity checklist with `DECREE_93_ADVISORY_NOTE`, active and
  historical `account_bindings` lifecycle & release-readiness tracker, and live
  `account_swap_requests` history), upgrades
  `apps/web/src/app/me/accounts/page.tsx` + `AccountLifecycleWorkbench.tsx` +
  `AccountReadinessChecklist.tsx` + `error.tsx`, and adds
  `GET /me/accounts/export` (masked private UTF-8 BOM + RFC-4180 DDE-safe audit
  CSV via `buildCsv`, `X-Export-Filtered: true|false`,
  `X-Give-Truncated: true|false`, fail-closed `401`/`503`, and strict private
  `no-store` / `Vary: Cookie` / `no-referrer` / `nosniff` / `noindex, nofollow`
  headers), with Vitest suites (#454 / #460).
- Admin Central Financial Reconciliation & Unmatched Clearing Workbench 2.0
  (`/admin/unmatched` and `GET /admin/unmatched/export`): adds
  `apps/web/src/lib/admin-unmatched-workbench.ts` (`isFinanceStaffStrict`,
  `isAdminStaffStrict`, `fetchCampaignRefsStrict`,
  `fetchCampaignOrganizersStrict`, `fetchRefusalReasonsStrict`,
  `fetchAdminUnmatchedWorkbench`, `fetchAdminRecentClearingActivity`,
  `buildAdminUnmatchedItems`, `computeAdminUnmatchedSummary`,
  `matchesStatusFilter`, `filterAndSortAdminUnmatchedItems`,
  `paginateAdminUnmatchedItems`, `reconciliationStatusLabel`,
  `buildAdminUnmatchedCsv`, strictly caller-authenticated
  `dbAs(session.accessToken)` enforcing `FINANCE_ROLES` (`finance`, `admin`)
  `404` gate with zero `dbService()`, honest VND-only totals with non-VND
  disclosure, multi-criteria status/amount/campaign/sort filtering, bounded
  `ADMIN_UNMATCHED_SCAN_LIMIT = 5,000` row scan with truncation disclosure, and
  sanitized zero-PII descriptions), upgrades
  `apps/web/src/app/admin/unmatched/page.tsx` + `AdminUnmatchedWorkbench.tsx` +
  `UnmatchedMetricsSummary.tsx` + `error.tsx`, and adds
  `GET /admin/unmatched/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV via
  `buildCsv`, `X-Export-Filtered: true|false`, `X-Give-Truncated: true|false`,
  fail-closed `401`/`404`/`503`, and strict private `no-store` / `Vary: Cookie`
  / `no-referrer` / `nosniff` / `noindex, nofollow` headers), with Vitest suites
  (#455 / #462).
- Admin Disbursement Evidence & Personal Data Protection Moderation Command
  Center (`/admin/evidence` and `GET /admin/evidence/export`): adds
  `apps/web/src/lib/admin-evidence-workbench.ts` (`parseAdminEvidenceFilters`,
  `hasActiveAdminEvidenceFilters`, `countActiveAdminEvidenceFilters`,
  `adminEvidenceHref`, `adminEvidenceExportHref`,
  `adminEvidenceExportFilename`, `safeEvidencePreviewUrl`,
  `computeAdminEvidenceWorkbench`, `filterAdminEvidenceItems`,
  `paginateAdminEvidenceItems`, `isEvidenceModeratorStrict`,
  `fetchAdminEvidenceWorkbench`, `buildAdminEvidenceCsv`, strictly
  caller-authenticated `dbAs(session.accessToken)` enforcing `MODERATION_ROLES`
  (`moderator`, `admin`) `404` gate with zero `dbService()`, RLS-aligned
  `/media/evidence` vs `/media/public/evidence` preview routing, Decree 13/2023
  PII redaction checklist `DECREE_13_PII_CHECKLIST`, partial-index
  `hidden = true` scan, and bounded `ADMIN_EVIDENCE_SCAN_LIMIT = 5,000` cap with
  truncation disclosure), upgrades `apps/web/src/app/admin/evidence/page.tsx` +
  `AdminEvidenceWorkbench.tsx` + `EvidenceTriageCard.tsx` + `error.tsx`, and
  adds `GET /admin/evidence/export` (zero-PII UTF-8 BOM + RFC-4180 DDE-safe
  compliance CSV via `buildCsv`, `X-Export-Filtered: true|false`,
  `X-Give-Truncated: true|false`, fail-closed `401`/`404`/`503`, and strict
  private `no-store` / `Vary: Cookie` / `no-referrer` / `nosniff` /
  `noindex, nofollow` headers), with Vitest suites (#456 / #458).
- Public Campaign Journey, Milestone Roadmap & Updates Hub
  (`/campaigns/[slug]/updates`): adds `apps/web/src/lib/campaign-updates-hub.ts`
  (`isValidCampaignSlug`, `isVndAsset`, `campaignUpdatesHref`,
  `campaignUpdateHubPermalinkPath`, `parseUpdatesHubFilters`,
  `normalizePublishedUpdates`, `filterUpdatesByVisibility`, `paginateUpdates`,
  `buildCampaignUpdatesHubModel`, `updatesHubMetaDescription`,
  `buildUpdatesHubMetadata`, `buildUpdatesHubBreadcrumbJsonLd`,
  `buildUpdatesHubCollectionJsonLd`, viewer-scoped supporter-only teaser privacy
  with zero supporter body leakage and expired-JWT anonymous fallback,
  pre-launch masking, honest VND milestone progress, and
  `BreadcrumbList`/`CollectionPage` JSON-LD via `safeJsonLd`) and
  `apps/web/src/app/campaigns/[slug]/updates/page.tsx` +
  `CampaignUpdatesTimeline.tsx` + `MilestoneExecutionTracker.tsx` + `error.tsx`
  - `not-found.tsx`, with Vitest suites (#457 / #461).

### Give v10 (2026-12-09)

Changes on `dev` since Give v9 (`b6967310`, 100% App-only release — zero new
database migrations):

- Verified Organizer Transparency Portfolio Dossier & Public Ledger CSV
  (`/u/[handle]/report` and `GET /u/[handle]/ledger.csv`): adds
  `apps/web/src/lib/organizer-dossier.ts` (`validateRawOrganizerHandle`,
  `isCanonicalLedgerOrganizerHandle`, `organizerReportHref`,
  `organizerLedgerCsvHref`, `organizerLedgerCsvFilename`,
  `buildOrganizerDossier`, `fetchCampaignStatementFreshnessStrict`,
  `fetchOrganizerDossierForProfileStrict`, `fetchOrganizerDossierStrict`,
  `buildOrganizerLedgerCsv`, strictly anonymous `dbAs()` with zero
  `dbService()`, zero cookies, zero PII, excluding non-public/pre-launch
  `approved`/`suspended`/`cancelled` campaigns, fail-closed RPC queries, honest
  VND-only portfolio scorecard math matching `computeOrganizerScorecard` with
  non-VND rows carrying `null` in `*_vnd` fields, bounded up to
  `ORGANIZER_DOSSIER_CAMPAIGN_LIMIT = 1,000` with explicit `isTruncated`
  disclosure, and `ORGANIZER_DOSSIER_DECREE_REFERENCE` /
  `ORGANIZER_DOSSIER_DISCLAIMER`), `apps/web/src/app/u/[handle]/report/page.tsx`
  - `PrintOrganizerReportButton.tsx` + `error.tsx` + `not-found.tsx` (printable
    A4 portfolio dossier with `robots: { index: false, follow: false }`),
    `GET /u/[handle]/ledger.csv` (canonical lowercase handle check returning `404`
  - `no-store` for mixed-case/invalid handles, fail-closed `503` + `no-store` on
    DB/RPC errors, UTF-8 BOM + RFC-4180 DDE-safe CSV via `buildCsv`,
    `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`,
    `X-Give-Truncated: true|false`, `X-Content-Type-Options: nosniff`,
    `X-Robots-Tag: noindex, nofollow`, and exact `apps/web/src/proxy.ts` CDN cache
    exemption so public responses never carry rotated `Set-Cookie` headers), and
    direct `"Hồ sơ minh bạch A4"` / `"Tải CSV sổ cái"` links on `/u/[handle]`,
    with Vitest suites (#441 / #450).
- Public Cause & Category SEO Hubs (`/categories` and `/categories/[slug]`):
  adds `apps/web/src/lib/category-hubs.ts` (`isValidCategorySlug`,
  `parseCategoriesIndexType`, `categoriesIndexHref`, `parseCategoryHubFilters`,
  `constrainCategoryHubFilters`, `categoryHubHref`, `findActiveCategoryBySlug`,
  `buildCategoryBenchmarksMap`, `resolveCategoryBenchmark`,
  `buildCategoryHubSummaries`, `computeCategoryHubsOverview`,
  `buildCategoriesIndexJsonLd`, `buildCategoriesIndexBreadcrumbJsonLd`,
  `buildCategoryHubJsonLd`, `buildCategoryHubBreadcrumbJsonLd`, strictly
  anonymous `dbAs()` with live Decree 93/2021 VND transparency benchmarks
  failing closed when unavailable, pre-launch masking, allowlisted filters,
  `CATEGORY_HUB_REVALIDATE_SECONDS = 300`, and `CollectionPage`/`ItemList`/
  `BreadcrumbList` JSON-LD via `safeJsonLd`),
  `apps/web/src/app/categories/page.tsx` + `error.tsx` and
  `apps/web/src/app/categories/[slug]/page.tsx` + `error.tsx` + `not-found.tsx`,
  registers `/categories` and active validated `/categories/[slug]` hubs in
  `apps/web/src/app/sitemap.ts`, and adds `"Danh mục gây quỹ"` to
  `apps/web/src/components/layout/SiteFooter.tsx`, with Vitest suites (#442 /
  #449).
- Peer-to-Peer Ambassador Hub, Growth Kit & Printable A4 Impact Certificate
  (`/me/ambassadors`, `/me/ambassadors/certificate`, and
  `GET /me/ambassadors/export`): adds `apps/web/src/lib/ambassador-hub.ts`
  (`parseAmbassadorHubFilters`, `filterAndSortAmbassadorLinks`,
  `summarizeAmbassadorHub`, `isAmbassadorCertificateEligible`,
  `buildAmbassadorShareTemplates`, `buildAmbassadorKitItem`,
  `buildAmbassadorCertificateModel`, `buildAmbassadorLinksCsv`,
  `ambassadorHubExportFilename`, strictly caller-authenticated
  `dbAs(session.accessToken)` via `give.list_my_ambassador_links()` with zero
  `dbService()` and zero donor PII), `apps/web/src/app/me/ambassadors/page.tsx`
  - `AmbassadorKitCard.tsx` + `actions.ts` + `error.tsx` (inline display name &
    opt-in leaderboard toggle, copyable share links & Vietnamese share templates,
    A4/A5 QR poster links, XSS-safe embed `<iframe>` generator, and
    `robots: { index: false, follow: false }`),
    `apps/web/src/app/me/ambassadors/certificate/page.tsx` +
    `PrintCertificateButton.tsx` (printable A4 Impact Certificate unlocked
    strictly when matched VND > 0 and count > 0, with
    `AMBASSADOR_CERTIFICATE_DISCLAIMER` referencing Decree 93/2021),
    `GET /me/ambassadors/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV via
    `buildCsv`, fail-closed `401`/`503`, and strict private `no-store`,
    `Pragma: no-cache`, `Vary: Cookie`, `Referrer-Policy: no-referrer`,
    `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow` headers),
    and `"Mở Trung tâm Đại sứ & Chứng nhận →"` link from
    `MyAmbassadorLinksSection.tsx` on `/me`, with Vitest suites (#443 / #446).
- Donor Monthly Recurring Giving Hub, 30-Day Reminder Schedule & Plan Ledger CSV
  (`/me/plans` and `GET /me/plans/export`): adds
  `apps/web/src/lib/monthly-plans-hub.ts` (`parseMonthlyPlansStatusFilter`,
  `monthlyPlansHref`, `monthlyPlansExportHref`, `monthlyPlansExportFilename`,
  `filterAndOrderPlans`, `clampDayToMonth`, `effectiveNextPlanPeriod`,
  `findPlanDonationForPeriod`, `summarizeMonthlyPlansHub`, `groupPlanMetrics`,
  `buildUpcomingReminderSchedule`, `listMonthlyPlans`,
  `listPlanContributionsKeyset`, `scanPlanContributionsBounded`,
  `buildMonthlyPlansLedgerCsv`, strictly caller-authenticated
  `dbAs(session.accessToken)` with explicit `MONTHLY_PLANS_COLUMNS` /
  `PLAN_CONTRIBUTIONS_COLUMNS` and zero `dbService()`, Vietnam-time
  (`UTC+07:00`) 30-day voluntary reminder calendar with zero debt/auto-debit
  language compliant with Decree 93/2021 Art. 4.3, direct VietQR `/donations/[code]`
  links for payable current-month donations, and bounded keyset scan up to
  `PLAN_CONTRIBUTIONS_MAX_ROWS = 5,000` with explicit truncation disclosure),
  `apps/web/src/app/me/plans/page.tsx` + `error.tsx`
  (`robots: { index: false, follow: false }`), `GET /me/plans/export` (UTF-8 BOM
  - RFC-4180 DDE-safe CSV via `buildCsv`, `X-Give-Truncated: true|false`,
    fail-closed `401`/`503`, and strict private `no-store` / `Vary: Cookie` /
    `no-referrer` / `nosniff` / `noindex, nofollow` headers), and direct
    `"Quản lý lịch sử & lịch nhắc hằng tháng →"` link in `PlanList.tsx` on
    `/me/contributions`, with Vitest suites (#444 / #447).
- Admin Finance Decree 93 Compliance & Financial Risk Radar (`/admin/compliance`
  and `GET /admin/compliance/export`): adds
  `apps/web/src/lib/admin-compliance.ts` (`parseAdminComplianceFilters`,
  `adminComplianceHref`, `adminComplianceExportHref`,
  `adminComplianceExportFilename`, `computeAdminComplianceRadar`,
  `filterComplianceItems`, `sortComplianceItems`,
  `applyAdminComplianceFilters`, `paginateComplianceItems`,
  `isFinanceStaffStrict`, `isModerationStaffStrict`,
  `fetchAdminComplianceRadar`, `buildAdminComplianceCsv`, strictly
  caller-authenticated `dbAs(session.accessToken)` with zero `dbService()`,
  enforcing `FINANCE_ROLES` (`finance`, `admin`) via `isFinanceStaffStrict`
  before any campaign/ledger query returning `404` to non-finance/non-admin
  callers including moderators, strict fail-closed chunked RPCs with
  `IDS_PER_REQUEST = 100` / concurrency `5` never swallowing RPC errors or
  fabricating `0` risk counts, explicit zero-PII column lists omitting
  `organizer_id`/`review_note`/`payments_stopped_note`/legal/contact/bank
  details, honest VND-only monetary totals with `excludedNonVndCampaignCount`
  disclosure, bounded scan up to `ADMIN_COMPLIANCE_SCAN_LIMIT = 5,000` with
  exact 1-row lookahead `isTruncated` detection, and RBAC-gated drill-down
  links), `apps/web/src/app/admin/compliance/page.tsx`
  (`robots: { index: false, follow: false }`, wired into `admin/layout.tsx`
  finance navigation as `"Giám sát NĐ 93"`), and
  `GET /admin/compliance/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV via
  `buildCsv`, `X-Export-Filtered: true|false`, `X-Give-Truncated: true|false`,
  fail-closed `401`/`404`/`503`, and strict private `no-store` / `Vary: Cookie`
  / `no-referrer` / `nosniff` / `noindex, nofollow` headers), with Vitest suites
  (#445 / #448).

### Give v9 (2026-12-09)

Changes on `dev` since Give v8 (`9301debe`, 100% App-only release — zero new
database migrations):

- Public Open Transparency Data Portal & Downloadable Platform Ledger
  (`/transparency`, `GET /transparency/export`, and
  `GET /transparency/ledger.json`): adds
  `apps/web/src/lib/open-transparency-ledger.ts`
  (`loadOpenTransparencyLedger`, `loadOpenTransparencyLedgerStrict`,
  `fetchOpenTransparencyLedger`, `computeOpenTransparencyLedger`,
  `buildOpenLedgerCsv`, `buildOpenLedgerJsonPayload`, `openLedgerCsvFilename`,
  strictly anonymous `dbAs()` with zero `dbService()`, zero cookies, zero PII,
  and zero `organizer_id` or `review_note` exposure, filtering `PUBLIC_STATUSES`
  in SQL and double-checking `isPublicStatus()` in TypeScript, VND-only honest
  math matching `platform-stats.ts` and `organizer-scorecard.ts` with non-VND
  rows carrying `null` in `*_vnd` fields, bounded pagination up to
  `OPEN_LEDGER_CAMPAIGN_LIMIT` (`5,000`) with explicit `isTruncated` disclosure,
  and fail-closed `503` + `Cache-Control: no-store` on DB/RPC failures),
  `apps/web/src/app/transparency/OpenLedgerSection.tsx` wired into
  `/transparency` with live type/category/campaign breakdowns and download
  actions, `GET /transparency/export` (UTF-8 BOM + RFC-4180 DDE-safe CSV via
  `buildCsv`) and `GET /transparency/ledger.json` (versioned schema `1.0` JSON
  snapshot), both with
  `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`,
  `X-Give-Truncated: true|false`, `X-Content-Type-Options: nosniff`,
  `X-Robots-Tag: noindex, nofollow`, and exact `apps/web/src/proxy.ts` CDN cache
  exemption so public responses never carry rotated `Set-Cookie` headers, with
  Vitest suites (#429 / #435).
- Printable A4/A5 Offline Fundraising Poster & Ambassador Standee
  (`/campaigns/[slug]/poster`, `?ref=`, `?size=a4|a5`): adds
  `apps/web/src/lib/campaign-poster.ts` (`isPrintablePosterEligible`,
  `parsePosterSize`, `campaignPosterHref`, `qrMatrixToSvgPath`,
  `buildPosterQrSvg`, `posterPagePrintCss`, `buildPrintablePosterModel`,
  strictly client-safe with fail-closed public-live safety gate returning `404`
  on invalid slugs, non-public, non-`live`, `payments_stopped_at`, expired
  dates, or unavailable totals, fail-open `?ref=` & `?size=a4|a5` sanitization,
  zero raw bank account numbers or static VietQR so every offline donor scans
  the primary vector SVG QR to `/campaigns/[slug]` with optional DB-validated
  `?ref=` for a unique auto-reconciling `GV...` code alongside a secondary
  vector SVG QR to `/campaigns/[slug]/statement` for on-site Decree 93/2021
  proof), `apps/web/src/app/campaigns/[slug]/poster/page.tsx` +
  `PrintPosterButton.tsx` + `not-found.tsx` (strictly anonymous `dbAs()`, zero
  `dbService()`, zero cookies, `robots: { index: false, follow: true }`,
  zero-JS-required SSR vector SVG QR + route-scoped `@page` A4/A5 CSS), and a
  direct `"Mở bản in A4 sự kiện"` link in `QrPosterButton.tsx`, with Vitest
  suites (#430 / #434).
- Organizer Bank Statement Import Hub 2.0, Batch Row Inspector & Zero-PII Audit
  CSV (`/me/statements`, `/me/statements/[batchId]`, and
  `GET /me/statements/[batchId]/export`): adds
  `apps/web/src/lib/statement-batches-workbench.ts` (strictly
  caller-authenticated `dbAs(session.accessToken)` with explicit column lists
  and zero `dbService()`, `parseStatementHubFilters`, `statementHubHref`,
  `computeAccountFreshness` classifying verified accounts as
  `fresh`/`aging`/`stale`/`never`/`outside_window` without falsely flagging
  accounts outside the 50-batch window, `canAccessStatementBatch` enforcing
  owner or finance/admin staff access returning `404` to unauthorized callers,
  `parseBatchInspectorFilters`, `loadBatchKpiSummary`, `listBatchRowsPage` with
  50-row `PGRST103`-safe pagination up to `STATEMENT_BATCH_MAX_PAGE = 1,000`,
  and `listBatchAuditExportRows` + `buildStatementBatchAuditCsv` selecting only
  `row_no`, `booked_at`, `direction`, `amount`, `asset`, `status`,
  `bank_transaction_id`, and `created_at` at the SQL layer while omitting raw
  `description`, `counterparty_name`, `counterparty_account_masked`,
  `provider_tx_id`, and `resolution_note`), upgrades `/me/statements` with
  per-account freshness strip and `?account=`/`?state=` filters, upgrades
  `/me/statements/[batchId]` with batch KPIs, status/direction row filters,
  pagination, and audit CSV export link, and adds
  `GET /me/statements/[batchId]/export` (`row_no` keyset pagination up to
  `STATEMENT_BATCH_EXPORT_MAX_ROWS = 5,000` with exact 1-row lookahead,
  `X-Give-Truncated: true|false`, `X-Export-Filtered`, UTF-8 BOM + RFC-4180
  DDE-safe `buildCsv`, and strict `Cache-Control: private, no-store, max-age=0`,
  `Pragma: no-cache`, `Vary: Cookie`, `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff`, and `X-Robots-Tag: noindex, nofollow`
  headers across all responses), with Vitest suites (#431 / #438).
- Printable A4 Annual Personal Giving & Impact Dossier
  (`/me/contributions/report`, `?year=YYYY`): adds
  `apps/web/src/lib/annual-giving-report.ts` (`parseAnnualReportYear`,
  `annualGivingReportHref`, `annualReportPeriodLabel`, `fetchAnnualReportRows`,
  `buildAnnualGivingReport`, `GROSS_RECEIVED_REFUND_CAVEAT`, strictly
  caller-authenticated `dbAs(session.accessToken)` via `listMyContributionsKeyset`
  with explicit `MY_CONTRIBUTION_EXPORT_COLUMNS` and zero `dbService()`, zero
  `shipping_address`/`guest_email`/`status_token_hash` PII, confirmed-only
  honest VND totals summing strictly `received_amount` on `donation`
  (`status === "received"`) and `pledge` (`status === "paid"`) while excluding
  replaced pledges via `withoutReplacedPledges`, exact Vietnam `Asia/Ho_Chi_Minh`
  calendar year bounds, `__proto__`-safe `Map` campaign grouping, public
  statement links gated on `isPublicStatus` + `SLUG_PATTERN`, and bounded
  keyset scan up to `ANNUAL_REPORT_MAX_ROWS = 5,000` with explicit truncation
  disclosure), `apps/web/src/app/me/contributions/report/page.tsx` +
  `PrintAnnualReportButton.tsx` (`force-dynamic`,
  `robots: { index: false, follow: false }`, clean expired-session redirect,
  route-scoped A4 print CSS with `print:overflow-visible` tables,
  `NON_TAX_INVOICE_DISCLAIMER`, and gross-received vs post-payment refund
  caveat), and a direct `"Hồ sơ năm YYYY"` link from `/me/contributions`, with
  Vitest suites (#432 / #436).
- Organizer Campaign Supporters & Pledges Roster + Zero-PII Reconciliation CSV
  (`/me/campaigns/[id]/supporters` and
  `GET /me/campaigns/[id]/supporters/export`): adds
  `apps/web/src/lib/supporters-roster.ts` (strictly caller-authenticated
  `dbAs(session.accessToken)` with explicit `SUPPORTERS_ROSTER_COLUMNS` and
  zero `dbService()`, never selecting `guest_email`, `guest_name`,
  `shipping_address`, `contributor_user_id`, or `status_token_hash`, scrubbing
  `public_name` to `null` and masking every `is_anonymous === true` row as
  `"Người ủng hộ ẩn danh"` at the mapping boundary, honest net-refund accounting
  via embedded `refunds:ledger_entries!contribution_id(amount)` that fails
  closed if the embed is missing, linear-time PostgREST-injection-safe `imatch`
  search never matching `public_name` on anonymous rows, URL-driven
  `status`/`tier`/`q`/`page` filters with 50-row pagination up to
  `SUPPORTERS_ROSTER_MAX_PAGE = 10,000`, and `(created_at DESC, id DESC)` keyset
  CSV export capped at `SUPPORTERS_EXPORT_MAX_ROWS = 5,000`),
  `apps/web/src/app/me/campaigns/[id]/supporters/page.tsx` (enforcing `#264`
  strict owner-only isolation returning `404` to co-organizer editors and
  non-owners, `robots: { index: false, follow: false }`, wired from
  `/me/campaigns/[id]`), and `GET /me/campaigns/[id]/supporters/export`
  (`401`/`404`/`503` fail-closed guards, UTF-8 BOM + RFC-4180 DDE-safe
  `buildCsv`, `X-Give-Truncated: true|false`, and strict
  `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`,
  `Vary: Cookie`, `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff`, and `X-Robots-Tag: noindex, nofollow`
  headers across all responses), with Vitest suites (#433 / #437).

### Give v8 (2026-12-08)

Changes on `dev` since Give v7 (`de95508b`, 100% App-only release — zero new
database migrations):

- Printable Decree 93/2021 Campaign Transparency & Closing Dossier
  (`/campaigns/[slug]/report`): adds `apps/web/src/lib/campaign-dossier.ts`
  (`buildCampaignDossier`, `isDossierEligibleStatus`, `isClosingDossierStatus`,
  `campaignReportHref`, `DOSSIER_DECREE_REFERENCE`,
  `CAMPAIGN_DOSSIER_DISCLAIMER`, strictly anonymous `dbAs()` with zero
  `dbService()`, zero cookies, zero PII, and zero `organizer_id`,
  `review_note`, or `updated_by` exposure, gated on `SLUG_PATTERN` +
  `isPublicStatus`, VND-only integer math with zero fabricated numbers leaving
  `matchedIncomingVnd` and `unmatchedIncomingVnd` `null` when transparency
  summary data is unavailable, explicit `unexplained_out_count`,
  `unexplained_inbound_count`, and `isTruncated` caveats, and published-only
  closing impact report via safe `<Markdown>`),
  `apps/web/src/app/campaigns/[slug]/report/page.tsx` +
  `PrintReportButton.tsx` + `error.tsx` + `not-found.tsx` (A4 print layout),
  and a direct link from `TransparencySummaryBox`, with Vitest suites (#417 /
  #424).
- Embeddable Verified Organizer Transparency Widget (`/embed/u/[handle]`): adds
  `apps/web/src/lib/organizer-embed.ts` (`parseOrganizerEmbedOptions`,
  `buildOrganizerEmbedPath`, `buildOrganizerEmbedUrl`,
  `buildOrganizerOutboundUrl`, `buildOrganizerEmbedIframeCode`,
  `escapeHtmlAttr`, strictly allowlisting `?theme=light|dark|auto` and
  `?compact=1` with XSS-escaped `<iframe>` attributes),
  `apps/web/src/app/embed/u/[handle]/page.tsx` + `/embed/u/page.tsx` +
  `/embed/u/[handle]/[...rest]/page.tsx` (clickjacking-safe, chrome-free,
  strictly read-only anonymous `dbAs()` widget with zero `getSession()`, zero
  cookies, zero `dbService()`, zero PII, `robots: { index: false, follow: false }`,
  and `computeOrganizerScorecard` parity), and
  `apps/web/src/components/OrganizerEmbedDisclosure.tsx` copyable embed
  disclosure wired into `/u/[handle]`, with Vitest suites (#418 / #423).
- Organizer Unmatched Reconciliation Workbench 2.0 & zero-PII audit CSV
  (`/me/campaigns/[id]/unmatched` and
  `GET /me/campaigns/[id]/unmatched/export`): adds
  `apps/web/src/lib/unmatched-workbench.ts` (strictly caller-authenticated
  `dbAs(session.accessToken)` with explicit column lists, zero `dbService()`,
  reconciliation health KPIs, deterministic server-side candidate ranking with
  confidence levels and match reasons preserving `#199` own-contribution
  exclusion, `#119`/`#148` `ownerMismatchNotice` blocking, `#196` private
  return-reason confidentiality, and mandatory manual organizer confirmation,
  URL-driven `filter`/`q`/`sort` controls, and bounded `PGRST103`-safe
  pagination up to `UNMATCHED_WORKBENCH_MAX_ROWS` (`5,000`) with `id` dedupe
  and lookahead truncation), upgrades `/me/campaigns/[id]/unmatched` with
  `UnmatchedWorkbenchCard.tsx`, and adds
  `GET /me/campaigns/[id]/unmatched/export` enforcing `#264` owner-only
  isolation, minimal zero-PII columns (`exportMinimal: true` +
  `anonymizeCandidatesForExport`, omitting raw bank account numbers,
  counterparty names, masked accounts, raw transfer memos, and private return
  reasons; suggestions emit only opaque `GV...` codes), UTF-8 BOM + RFC-4180
  DDE formula neutralization via `buildCsv`, `X-Export-Filtered` /
  `X-Export-Truncated` headers, and strict `Cache-Control: private, no-store`,
  `Vary: Cookie`, `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff`, and `X-Robots-Tag: noindex, nofollow`
  headers across all responses, with Vitest suites (#419 / #422).
- Backer Fulfillment Command Center 2.0 & Printable A4 Packing Slips
  (`/me/campaigns/[id]/fulfillment` and
  `/me/campaigns/[id]/fulfillment/packing-slips`): adds
  `apps/web/src/lib/fulfillment-workbench.ts`
  (`parseFulfillmentWorkbenchFilters`, `sanitizeFulfillmentQuery`,
  `fulfillmentWorkbenchHref`, `packingSlipsHref`,
  `listFulfillmentWorkbenchPledges`, `buildPackingSlipsBatch`, strictly
  caller-authenticated `dbAs(session.accessToken)` with zero `dbService()`,
  strictly `kind = 'pledge'` and `status = 'paid'` only, `?q=` matching only
  `reference_code` and `public_name` with zero shipping PII in URLs,
  `?survey=answered|missing` filters, bounded keyset scan up to
  `WORKBENCH_SCAN_MAX_ROWS` (`5,000`) with truncation reporting, and
  `PACKING_SLIPS_BATCH_MAX` (`100`) per-batch cap), upgrades
  `/me/campaigns/[id]/fulfillment` with a campaign-wide KPI strip and `?q=` /
  `?survey=` filters, and adds `/me/campaigns/[id]/fulfillment/packing-slips`
  (`page.tsx`, `PrintPackingSlipsButton.tsx`, `force-dynamic`,
  `robots: { index: false, follow: false }`, `#264` owner-only `back` project
  isolation unlocked only when `canUpdateFulfillment`, A4 print layout with
  privacy warning and batch pagination), with Vitest suites (#420 / #425).
- Admin Unified Audit Log Explorer & Compliance CSV Export (`/admin/audit` and
  `GET /admin/audit/export`): adds `apps/web/src/lib/admin-audit.ts` (strictly
  caller-authenticated `dbAs(session.accessToken)` with explicit
  `ADMIN_AUDIT_COLUMNS` and zero `dbService()`, strict `isStaff(db, ["admin"])`
  RBAC matching `give.audit_log` RLS, recursive `sanitizeAuditPayload`
  redacting sensitive keys, secrets, tokens, raw bank memos/accounts, personal
  addresses, and inline PII using linear ReDoS-safe email and Vietnam phone
  regexes with prototype-pollution safety and surrogate-safe truncation,
  Vietnam `UTC+07:00` date bounds, domain/entity/`entity_id`/actor filters,
  bounded `PGRST103`-safe pagination up to `ADMIN_AUDIT_MAX_PAGE = 500`, and
  `id DESC` keyset CSV export capped at `ADMIN_AUDIT_EXPORT_MAX_ROWS` (`5,000`)
  with `limit + 1` lookahead), adds `/admin/audit` (`page.tsx`, wired into
  `apps/web/src/app/admin/layout.tsx`) and `GET /admin/audit/export`
  (`401`/`404`/`400` malformed `entity_id` guards, UTF-8 BOM + RFC-4180
  DDE-safe `buildCsv`, `X-Export-Truncated`, and strict
  `Cache-Control: private, no-store`, `Vary: Cookie`,
  `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and
  `X-Robots-Tag: noindex, nofollow` headers across all responses), with Vitest
  suites (#421 / #426).

### Give v7 (2026-12-08)

Changes on `dev` since Give v6 (`2369dc90`, 100% App-only release — zero new
database migrations):

- Public Verified Organizers Directory (`/organizers`): adds
  `apps/web/src/lib/organizer-directory.ts` (`loadOrganizerDirectory`,
  `fetchOrganizerDirectory`, `filterAndSortOrganizers`,
  `parseOrganizerDirectoryFilters`, `organizerDirectoryHref`,
  `buildOrganizerDirectoryJsonLd`, strictly anonymous `dbAs()` with zero
  `dbService()`, zero cookies, and zero PII, 300-second `unstable_cache` over
  healthy reads, bounded `PGRST103`-safe pagination up to
  `ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT` (`5,000`) public campaigns with
  `isTruncated` detection, navigable handle + `isPublicStatus` campaign gating,
  and VND-only transparency/scorecard metrics matching `organizer-scorecard.ts`
  and `platform-stats.ts`) and `apps/web/src/app/organizers/page.tsx` +
  `error.tsx` (`revalidate = 300`, kind/activity/search/sort filters, `"Xem
thêm"` pagination capped at `ORGANIZER_DIRECTORY_MAX_PAGE = 20`, and
  `CollectionPage` + `ItemList` JSON-LD via `safeJsonLd`), wired into
  `SiteFooter` and `/sitemap.xml`, with Vitest suites (#405 / #411).
- Printable verified backer pledge receipt and thank-you card on
  `/me/pledges/[code]`: adds `apps/web/src/lib/pledge-receipt.ts`
  (`isPledgeReceiptEligible`, `buildPledgeReceiptModel`,
  `resolvePledgeThankYouAmount`, strictly unlocking only when
  `status === "paid"` and positive whole-VND `receivedAmount > 0` with balance
  snapshot drift guards, honest overpayment/refund/net contribution disclosure,
  fail-closed `isAnonymous`, zero shipping address, raw bank account, raw
  transfer memo, or survey PII, and public statement verification links gated on
  `isPublicStatus` + `SLUG_PATTERN`) and
  `apps/web/src/app/me/pledges/[code]/VerifiedPledgeReceiptCard.tsx` wired into
  the private owner-only `/me/pledges/[code]` page (`dbAs(session.accessToken)`,
  `robots: { index: false, follow: false }`) with an A4 print layout,
  `NON_TAX_INVOICE_DISCLAIMER`, and `ThankYouCardButton` integration, with
  Vitest suites (#406 / #413).
- Organizer disbursement workbench — health strip, gap filters, and owner-only
  audit CSV on `/me/campaigns/[id]/disbursements` and
  `GET /me/campaigns/[id]/disbursements/export`: adds
  `apps/web/src/lib/disbursement-workbench.ts` (strictly caller-authenticated
  `dbAs(session.accessToken)` with explicit column lists, zero `dbService()`,
  preserving `#194`/`#195` bank-returned transfer separation and bank-fee
  accounting, Decree 93/2021 health KPIs, URL-driven `category`/`milestone`/
  `missing` (`evidence`, `milestone`)/`kind` (`expense`, `refund`) smart gap
  filters, and bounded `PGRST103`-safe pagination up to
  `DISBURSEMENT_WORKBENCH_MAX_ROWS` (`5,000`) with `id` dedupe and lookahead
  truncation), upgrades `/me/campaigns/[id]/disbursements` with the health KPI
  strip and gap filters, and adds `GET /me/campaigns/[id]/disbursements/export`
  enforcing `#264` owner-only isolation, minimal zero-PII columns (omitting raw
  bank account numbers, counterparty names, raw transfer memos, and donor PII;
  refunds emit only the opaque `GV...` code), UTF-8 BOM + RFC-4180 DDE formula
  neutralization via `buildCsv`, `X-Export-Filtered` / `X-Export-Truncated`
  headers, and strict `Cache-Control: private, no-store`, `Vary: Cookie`,
  `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and
  `X-Robots-Tag: noindex, nofollow` headers across all responses, with Vitest
  suites (#407 / #414).
- Following Hub 2.0 — live updates stream, impact badges, and status filters on
  `/me/following`: adds `apps/web/src/lib/following-feed.ts` (strictly
  caller-authenticated `dbAs(session.accessToken)` with zero `dbService()`,
  allowlisted `?status=` filter tabs across `all`/`live`/`prelaunch`/`ended`
  immune to open redirects, 7-day `"Sắp hết hạn"` urgency and published closing
  impact report badges, and a unified updates stream fetched via
  `listViewerCampaignUpdates` bounded to `FOLLOWING_UPDATES_MAX_CAMPAIGNS`
  (`20`) public followed campaigns in chunks of `5` via fail-isolated
  `Promise.allSettled`, capped at `FOLLOWING_UPDATES_MAX_ITEMS` (`15`), with
  ReDoS-safe plain-text excerpts always `null` for locked backers-only updates
  and validated `#cap-nhat-<id>` deep links) and
  `apps/web/src/app/me/following/FollowingUpdatesStream.tsx` wired into
  `/me/following`, with Vitest suites (#408 / #410).
- Organizer Analytics 2.0 — goal-pacing forecast, ambassador impact, and
  owner-only CSV export on `/me/campaigns/[id]?tab=analytics` and
  `GET /me/campaigns/[id]/analytics/export`: adds
  `apps/web/src/lib/analytics-insights.ts` (`computeGoalPacing`,
  `computeAmbassadorImpact`, `honestRaisedVnd`, `parseStrictAnalyticsDays`,
  `buildAnalyticsCsv`, `analyticsExportFilename`, VND-only goal-pacing forecast
  with daily run-rate/gap/projection cleanly suppressed on non-VND, halted,
  pre-launch, ended, invalid-goal, or missing-totals campaigns, and opt-in
  public ambassador attribution via `listCampaignAmbassadorLeaderboard` with
  zero donor or non-opted-in PII), upgrades `AnalyticsTab.tsx`, and adds
  `GET /me/campaigns/[id]/analytics/export` enforcing `#264` owner-only
  isolation exclusively under `dbAs(session.accessToken)` (zero `dbService()`),
  strict `[7, 30, 90]` `?days=` validation, UTF-8 BOM + RFC-4180 DDE formula
  neutralization via `buildCsv`, and strict `Cache-Control: private, no-store`,
  `Vary: Cookie`, `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff`, and `X-Robots-Tag: noindex, nofollow`
  headers across all responses, with Vitest suites (#409 / #412).

### Give v6 (2026-12-08)

Changes on `dev` since Give v5 (`6b426af2`, 100% App-only release — zero new
database migrations):

- Disbursement breakdown chart and milestone allocation on public statements
  (`/campaigns/[slug]/statement`): adds
  `apps/web/src/lib/statement-breakdown.ts` (`computeStatementBreakdown`,
  `fetchStatementBreakdownRows`, `fetchStatementBreakdown`,
  `computeSharePercent`, reading strictly from `give.public_statement` and
  `give.campaign_milestones` via anonymous `dbAs()` with zero `dbService()` and
  zero PII, VND-only filtering, bounded deterministic
  `(booked_at DESC, id DESC)` pagination up to `STATEMENT_BREAKDOWN_MAX_ROWS`
  (`5000`) with `PGRST103` handling, `id` dedupe, and `isTruncated` lookahead,
  and exact
  `MoneyTotals.disbursed_amount` parity excluding refunds, own-account
  transfers, and returned principals while accounting for non-zero
  `return_bank_fee` once) and `DisbursementBreakdownCard`
  (`apps/web/src/components/statement/DisbursementBreakdownCard.tsx`) with
  click-to-filter links into `?filter=out&category=...`,
  `?filter=out&milestone=...`, and `?filter=unexplained`, with Vitest suites
  (#393 / #399).
- Related live campaigns and donor retention discovery on `/campaigns/[slug]`:
  adds `apps/web/src/lib/related-campaigns.ts` (`shouldShowRelatedCampaigns`,
  `parsePreviewQueryParam`, `isOpenLiveCandidate`, `isEndedCampaignStatus`,
  `selectRelatedLiveCampaigns`, `loadRelatedLiveCampaigns`, strictly reading
  anonymous `dbAs()` live public campaigns with zero `organizer_id` /
  `review_note` exposure, prioritizing same-category active campaigns up to
  `RELATED_CAMPAIGNS_LIMIT` (`3`)) and `RelatedCampaignsSection`
  (`apps/web/src/components/campaign/RelatedCampaignsSection.tsx`) rendered
  below public campaign articles while strictly suppressed on `?preview=1`,
  `suspended`, `cancelled`, `payments_stopped_at`, and non-public pages, with
  Vitest suites (#394 / #398).
- Printable verified reconciliation receipt on `/donations/[code]`: adds
  `apps/web/src/lib/donation-receipt.ts` (`isDonationReceiptEligible`,
  `buildPublicStatementVerificationLink`, `resolveReceiptDonorDisplay`,
  `buildDonationReceiptModel`, strictly unlocking only when
  `status === "received"` and positive whole-VND `receivedAmount > 0`,
  enforcing guest privacy with zero donor PII, honoring `isAnonymous` for
  signed-in donors, omitting raw bank account numbers and raw transfer memos,
  and gating public statement verification links on `isPublicStatus` +
  `SLUG_PATTERN`) and `VerifiedReceiptCard`
  (`apps/web/src/app/(public)/donations/[code]/VerifiedReceiptCard.tsx`) wired
  into `/donations/[code]` and `DonationStatus` with an A4 print layout and
  non-tax-invoice transparency disclaimer (`NON_TAX_INVOICE_DISCLAIMER`), with
  Vitest suites (#395 / #400).
- Dynamic Open Graph preview cards for Home (`/`), `/transparency`, and
  `/u/[handle]`: adds `apps/web/src/lib/og-cards.ts` (`loadOgFonts`,
  `ogFontsOption`, `ogImageHeaders`, `ogNotFoundResponse`,
  `ogUnavailableResponse`, `sanitizeOgText`, `buildHomeOgCardModel`,
  `buildTransparencyOgCardModel`, `buildOrganizerOgCardModel`,
  `hasCompletePublicTotals`) and `opengraph-image.tsx` route handlers at `/`,
  `/transparency`, and `/u/[handle]` rendering `1200×630` PNG cards with
  bundled local `BeVietnamPro` TTFs (zero external `fetch()` / zero SSRF,
  bundled-font glyph allowlist, `Cache-Control: no-store` when live metrics
  cannot load, `404` on invalid/unknown handles, and `503` on env errors),
  while extending `apps/web/src/proxy.ts` (`EXACT_PUBLIC_OG_IMAGE_RE` +
  `config.matcher`) so public Open Graph card routes bypass session refresh and
  never emit rotated `Set-Cookie` headers, with Vitest suites (#396 / #401).
- Smart notifications inbox on `/me/notices`: adds
  `apps/web/src/lib/notice-filters.ts` (`NOTICE_KIND_TOPICS` exhaustive mapping
  across `donations`, `campaigns`, `following`, and `other` fallback so unknown
  kinds are never dropped, `parseNoticeFilters`, `noticesHref`,
  `applyNoticeTopicFilter`, `listFilteredNotices`,
  `countFilteredUnreadNotices`, `latestUnreadNoticeAt`, strictly under
  caller-authenticated `dbAs(session.accessToken)` with
  `.eq("user_id", userId)` and zero `dbService()`, bounded at
  `NOTICE_INBOX_PAGE_SIZE = 20` and `NOTICE_MAX_PAGE = 500` with
  `PGRST103`-safe page clamping) and extends `/me/notices` (`page.tsx`,
  `actions.ts`) with unread/topic filter tabs,
  topic-scoped watermark-safe `markAllNoticesRead` (`before` timestamp +
  fail-closed `topic` validation), and bounded pagination, with Vitest suites
  (#397 / #402).
- Dependency and security maintenance: updates `next` (`16.4.6` -> `16.5.0`,
  #389), `nodemailer` (`10.3.1` -> `10.6.3`, #390, CWE-488/DoS/UTS-46 fixes),
  `jose` (`6.2.18` -> `6.2.19`, #392), `eslint` (`10.15.0` -> `10.16.0`, #388),
  and `@types/node` (`24.19.2` -> `24.19.4`, #391).

### Give v5 (2026-12-07)

Changes on `dev` since Give v4 (`f806de56`):

- Public Transparency Charter and Live Platform Ledger (`/transparency`): adds
  `apps/web/src/lib/platform-stats.ts` (`loadPlatformStats`,
  `computePlatformStats`, 300-second `unstable_cache` over anonymous `dbAs()`
  reads from `give.public_campaigns` bounded at `PLATFORM_STATS_CAMPAIGN_LIMIT`
  (`5000`) rows with `isTruncated` detection, VND-only verified inflow excluding
  `other_in_amount`, and floored `disbursementsExplainedPercent` capped at `99%`
  whenever unexplained outflows remain) and
  `apps/web/src/app/transparency/page.tsx` (`"Minh bạch & Sổ cái công khai"`,
  `revalidate = 300`, fail-open static charter when `stats === null`, live
  platform ledger KPIs, Give vs Back cashflow flows, Decree 93/2021 4-layer
  trust mechanisms, independent CSV/PDF verification guide, and 6-item Trust &
  Safety FAQ emitting `FAQPage` JSON-LD via `buildFaqPageJsonLd` +
  `safeJsonLd`), wired into `SiteFooter`, Home `/` ("Tìm hiểu cách Give đối soát
  →"), and `/sitemap.xml`, with Vitest suites (#376 / #383).
- Supporters-only campaign updates and shareable update permalinks: extends
  `apps/web/src/lib/validation.ts`, `apps/web/src/app/me/campaigns/actions.ts`
  (`postUpdate`, `updateDraftUpdate`, `publishDraftUpdate`), and
  `/me/campaigns/[id]` `#updates` with `"public"` vs `"backers"` visibility
  selection; reads published updates on `/campaigns/[slug]` via
  `listViewerCampaignUpdates` (`give.list_campaign_updates_for_viewer`,
  fail-closed PostgreSQL redaction returning `body: null, locked: true` for
  non-supporters while unlocking for verified supporters, the campaign owner,
  accepted co-organizer editors, and Give staff); and adds
  `CampaignUpdatesList` + `CampaignUpdatePermalinkButton` (`#cap-nhat-<id>`
  anchors, "Sao chép liên kết" copy button with `aria-live` feedback, locked
  teaser sign-in/support CTAs, and "Dành cho người ủng hộ" / "Chỉ dành cho người
  ủng hộ" badges). Extends `apps/web/src/lib/notices.ts`
  (`campaign_update_posted`) to label backers-only updates and deep-link
  directly to `/campaigns/[slug]#cap-nhat-<id>`, backed by `DOS/DOS.Me#2271`
  (`20261230120000_give_backers_only_updates`) with Vitest suites (#377 / #385).
- Organizer Action Center and live campaign health on `/me/campaigns`: adds
  `apps/web/src/lib/organizer-dashboard.ts` (`loadOrganizerDashboard`,
  `dashboardSummaryParts`, fail-isolated `Promise.allSettled` loaders strictly
  under `dbAs(session.accessToken)` with zero `dbService()`, enforcing `#264`
  owner-only isolation so co-organizer editors never trigger or receive
  financial/fulfillment queries or action alerts, and scoping VND totals to VND
  asset rows) and renders a top Action Center `Callout` (`warning` tone for
  unexplained disbursements, unmatched incoming transfers, or refunds owed;
  `info` tone when only pending fulfillment or missing closing impact reports
  remain), live VND `ProgressBar` rows, and 1-click per-campaign action links on
  `/me/campaigns`, with Vitest suites (#378 / #384).
- Donor contribution filters, personal CSV export, and printable summary on
  `/me/contributions`: adds `apps/web/src/lib/my-contributions.ts`
  (`parseMyContributionFilters` for `type`, `status`, and Vietnam `UTC+07:00`
  half-open `[gte, lt)` calendar `year` bounds via `vnYearBounds`,
  verified-paid-only `summarizeMyContributions`, `listMyContributionsKeyset`,
  and `buildMyContributionsCsv`), `GET /me/contributions/export` (authenticated
  `dbAs(session.accessToken)` explicit-column keyset pagination up to `5,000`
  visible rows with streaming replaced-pledge dedupe, `X-Export-Truncated: true`
  when truncated, UTF-8 BOM + RFC-4180 DDE formula neutralization via `buildCsv`,
  and strict privacy headers `Cache-Control: private, no-store`, `Vary: Cookie`,
  `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and
  `X-Robots-Tag: noindex, nofollow` across all responses), and
  `PrintContributionsButton`
  (`"In / Lưu PDF"`) alongside filter controls, `"Tải CSV"`, and a printable
  summary header on `/me/contributions`, with Vitest suites (#379 / #381).
- Admin operations triage strip and role-scoped live pending queue badges across
  `/admin`: adds `apps/web/src/lib/admin-queues.ts` (React `cache()` per-request
  memoized `getCachedAdminRoles` and `getCachedAdminQueueCounts`, fail-isolated
  `Promise.allSettled` role-scoped counts across moderation, finance, and admin
  queues using `dbAs(session.accessToken)` for moderation/finance and lazy
  `dbService()` `head: true` integer counts solely for `give.outbox` when
  `admin === true`, `formatQueueBadge` capping counts at `"99+"`, and
  `buildAdminTriageSummary`), adds live pending count badges to `AdminLayout` /
  `AdminNav` (`Tabs.tsx`), and renders `TriageStrip` at the top of `/admin` with
  scroll-offset hash headings, with Vitest suites (#380 / #382).
- Dependency maintenance: configures `.github/dependabot.yml` to ignore
  `@types/node` semver-major bumps so Node 24 LTS parity is preserved (`#372` /
  #375), and updates `@supabase/supabase-js` (`2.119.2` -> `2.120.0`),
  `prettier` (`3.9.10` -> `3.10.2`), `turbo` (`2.11.10` -> `2.11.13`), and
  `vitest` (`5.1.0` -> `5.1.2`) (#370, #371, #373, #374).

### Give v4 (2026-12-07)

Changes on `dev` since Give v3 (`d550b5bd`):

- Post-funding Backer Surveys for `back` campaigns and owner-only fulfillment +
  survey CSV export: adds `apps/web/src/lib/surveys.ts` (explicit-column reads
  omitting `user_id`, validation constants/helpers for up to 15 `text` /
  `textarea` / `choice` questions, and `buildFulfillmentCsvRows`), maps
  `GIVE_PLEDGE_NOT_FOUND` and all 24 `GIVE_SURVEY_*` codes in
  `apps/web/src/lib/errors.ts`, and renders `'survey_ready'` in-app notices in
  `apps/web/src/lib/notices.ts` linking to `/me/pledges/[code]#khao-sat`.
  `/me/campaigns/[id]/fulfillment/survey` (`SurveyBuilderForm`, `actions.ts`)
  gives the owning organizer a draft/publish/close survey builder with answered
  question/option locking (`chosenOptionsByQuestion` scoped strictly to
  `choice` questions so zero free-text/textarea backer PII enters client RSC
  payloads), `/me/campaigns/[id]/fulfillment` surfaces survey status and inline
  pledge answers, `GET /me/campaigns/[id]/fulfillment/export` exports
  formula-safe RFC-4180 CSV (`UTF-8 BOM`, deterministic `(created_at ASC, id
ASC)` keyset pagination up to `10,000` rows with `X-Export-Truncated: true`,
  `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex, nofollow`, strictly enforcing `#264` owner-only
  isolation via `dbAs(session.accessToken)`), and `/me/pledges/[code]#khao-sat`
  adds the backer `"Khảo sát nhận quà"` response form paired with pending-survey
  banners on `/me/contributions` and `/me/pledges/[code]`, backed by
  `DOS/DOS.Me#2252` (`20261228120000_give_backer_surveys`) with Vitest suites
  (#339 / #365).
- Multi-photo campaign gallery (up to 8 captioned photos): reuses
  `give.campaign_media` (`sort_order >= 1`, `alt <= 200` chars) and first-party
  `/media/public/...` & `/media/private/...` routes with app-level public
  campaign visibility checks in `apps/web/src/lib/cover-route.ts`
  (`coverResponse`). Adds `apps/web/src/lib/campaign-gallery.ts`
  (`MAX_GALLERY_PHOTOS = 8`, `sanitizeGalleryCaption`, `sortGalleryPhotos`,
  `filterValidGalleryPhotos`), `/me/campaigns/[id]` `GallerySection` and
  `apps/web/src/app/me/campaigns/gallery-actions.ts` (upload, caption edit,
  reorder, delete), and public `CampaignGallery` lightbox on `/campaigns/[slug]`
  with mobile layout and keyboard shortcuts, with Vitest suites (#356 / #362).
- Quick-pick VND donation amounts and live Vietnamese formatting: adds
  `apps/web/src/lib/vnd-amount.ts` (`VND_AMOUNT_PRESETS`: `50.000`, `100.000`,
  `200.000`, `500.000`, `1.000.000` VND; pure ASCII-digit grouping with `.`
  separators, paste/drop/IME/caret hardening) and `VndAmountField` wired into
  `DonateForm` and `MonthlyForm` on `/campaigns/[slug]`, plus follow-up passing
  `minAmount={campaign.min_contribution}` into `DonateForm` so preset chips
  below a campaign's minimum contribution are hidden, with Vitest suites
  (#357 / #361, #367).
- Public statement filter and search aligned with CSV export: extends
  `apps/web/src/lib/statement.ts` (`parseStatementParams`,
  `normalizeStatementSearchFilters`, `statementSearchFilter` via escaped
  PostgREST `imatch` over public non-anonymous columns only,
  `statementDateBounds` in Vietnam `+07:00`, `statementHref`,
  `statementExportHref`) and `/campaigns/[slug]/statement` +
  `GET /campaigns/[slug]/statement/export` so visitors can filter public
  statements by milestone, disbursement category, Vietnam `+07:00` date range
  (`from`/`to`), and keyword search (`q`) with removable chips and matching CSV
  downloads, with Vitest suites (#358 / #364).
- Organizer Transparency Scorecard on `/u/[handle]`: adds
  `apps/web/src/lib/organizer-scorecard.ts` (`computeOrganizerScorecard`,
  strictly aggregating anonymous `dbAs()` public campaigns, VND ledger totals
  excluding `other_in_amount`, floored disbursement explanation percentage
  capped at `99%` whenever any unexplained disbursement remains, and published
  closing impact reports, while excluding non-public/pre-launch campaigns) and
  `OrganizerTransparencyScorecard` rendered on `/u/[handle]`, with Vitest
  suites (#359 / #363).
- Pre-submission readiness checklist and live Markdown Write/Preview toggle in
  campaign editor: adds `apps/web/src/lib/campaign-readiness.ts`
  (`evaluateCampaignReadiness` checking required `transition_campaign` gates
  plus recommended cover/reward items with in-page jump links),
  `CampaignReadinessCard` on `/me/campaigns/[id]`, and `MarkdownEditorField`
  giving organizers a Write/Preview toggle synced with the public `Markdown`
  renderer, with Vitest suites (#360 / #366).
- Give tombstone deletion database trigger (`#94` Step 1): `DOS/DOS.Me#2255`
  (`20261228130000_give_tombstone_deletion_trigger`) updates Give's account
  deletion trigger to handle `auth.users.deleted_at` soft-deletes under
  Law 91/2025 alongside hard deletes, backed by pgTAP coverage (#94 /
  DOS/DOS.Me#2255).
- Give v3 review follow-ups and dependency hygiene: switches public statement
  CSV export to deterministic `(booked_at DESC, id DESC)` keyset pagination
  with `limit + 1` lookahead (`listStatementKeyset` / `statementCursorFilter`),
  removes `/embed` from `/robots.txt` `disallow` so crawlers read its `noindex`
  metadata, enforces template/campaign-type compatibility on `/start`
  (`isTemplateCompatibleWithType`), and updates `README.md` and
  `docs/Platform-Roadmap.md` (#353 / #354); configures `.github/dependabot.yml`
  to ignore `typescript` semver-major updates until ESLint/typescript-eslint
  support TS 7 cleanly (#167 / #355); and updates `jose`, `read-excel-file`,
  `eslint`, `@supabase/supabase-js`, and `eslint-config-next` (#347–#351).

### Design system and screens

- Followed campaigns and organizers hub (`/me/following`) and automated
  48-hour closing-soon reminder cron: adds `/me/following`
  (`apps/web/src/app/me/following/page.tsx`, `error.tsx`, `actions.ts`) wired
  into `SiteHeader`, `MePage` (`"Đang theo dõi"` tab) and `/me/contributions`
  `DonorImpactCard`, backed by `lib/follows.ts` (`listMyFollowedCampaigns`
  calling `give.list_my_followed_campaigns`, handle-only
  `listMyFollowedOrganizers` and `unfollowOrganizerByHandle` with zero
  `organizer_id` exposure, and `unfollowCampaign` under RLS). Pre-launch
  teasers zero `received_amount` and hide progress bars and raised totals,
  other non-public statuses hide cover URLs and raised totals, supported
  campaigns badge `"Đã ủng hộ"`, and navigation/hub links enforce 44px
  `min-h-11` (`SiteHeader` `menuLink`, `MePage` `SectionNav`) and unclipped
  `hit-area` targets (`DonorImpactCard` and `/me/following` organizer links with
  inner-span `truncate` and `relative z-10` title links).
  `GET /api/cron/remind-closing` (`"20 * * * *"` in `apps/web/vercel.json`)
  runs a bounded drain loop (`MAX_BATCHES = 5`, `BATCH_LIMIT = 10_000`) over
  `give.remind_closing_campaigns` to emit in-app `campaign_closing_soon`
  notices only (zero `give.outbox` emails, excluding organizers, net-positive
  donations, active/paid pledges and active monthly plans), and
  `apps/web/src/lib/notices.ts` renders `campaign_closing_soon` notices
  respecting `paymentRequestsStopped`, backed by `DOS/DOS.Me#1908` with Vitest
  suites (#337 / #344).
- Clickjacking-safe embeddable campaign widget (`/embed`, `/embed/[slug]`,
  `/embed/[slug]/[...rest]`) and copyable `<iframe>` snippet:
  `apps/web/src/app/embed/[slug]/page.tsx` renders a chrome-free, strictly
  read-only campaign card via anonymous `dbAs()` (zero `getSession()`, cookies,
  `<form>` mutations or inline VietQR/bank details; pre-launch `approved`
  teasers omit `getMoneyTotals` and progress/amounts), supporting
  `?theme=light|dark|auto` (`apps/web/src/app/globals.css`), `?compact=1`
  (`180px` vs `280px` default height) and sanitized `?ref=` outbound links,
  while `/embed`, `/embed/[slug]/[...rest]` and
  `apps/web/src/app/embed/not-found.tsx` render `EmbedNotFoundCard`.
  `apps/web/src/lib/embed.ts` (`EMBED_HEADER`, `parseEmbedOptions`,
  `escapeHtmlAttr`, `buildEmbedIframeCode`) powers `EmbedWidgetDisclosure`
  (`"Nhúng vào website / báo chí"`) on `/campaigns/[slug]`.
  `apps/web/next.config.ts` scopes `Content-Security-Policy: frame-ancestors *`
  without `X-Frame-Options` to `/embed/:path*` while preserving
  `X-Frame-Options: DENY` on non-embed routes; `apps/web/src/proxy.ts` sets
  `x-give-embed: "1"` exclusively on lowercase `/embed` and `/embed/*` without
  touching cookies/OIDC refresh, neutralizes spoofed `x-give-embed` to `"0"`
  elsewhere, and rejects mixed-case `/Embed*` paths with `404`,
  `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`;
  and `RootLayout` (`apps/web/src/app/layout.tsx`) exits early on
  `x-give-embed === "1"` strictly before `getSession()` and `unreadNotices()`,
  with Vitest suites (#335 / #342).
- Quick-start Vietnamese campaign creation templates on `/start`:
  `apps/web/src/lib/campaign-templates.ts` (`CAMPAIGN_TEMPLATES`,
  `getCampaignTemplate`) defines 5 curated presets (`blank`,
  `medical_emergency`, `education_community`, `relief_environment` and
  `creative_product`), where the 4 non-blank presets supply suggested VND
  goals, Vietnamese title placeholders, summaries, markdown stories and 3
  starter FAQs. `StartCampaignForm`
  (`apps/web/src/app/start/StartCampaignForm.tsx`) adds a `noscript:hidden`
  progressive `radiogroup` picker with roving `tabIndex` keyboard navigation
  while keeping `type`, `title` and `goal_amount` uncontrolled so pre-hydration
  edits, manual overrides and zero-JS submissions remain intact.
  `createCampaign` (`apps/web/src/app/start/actions.ts`) resolves `type`-matched
  categories via `listCategories` and `categoriesFor`, seeds template `summary`
  and `story`, and best-effort creates starter FAQs via
  `give.upsert_campaign_faq`, with Vitest suites (#338 / #343).
- Dynamic SEO growth engine (`robots.txt`, `sitemap.xml` and JSON-LD):
  `apps/web/src/app/robots.ts` allows `/` and `/media/public/` while disallowing
  `/admin`, `/me`, `/api`, `/auth`, `/donations`, `/plans`, `/email`, `/embed`,
  `/invites` and `/start` and advertises `/sitemap.xml` when `siteOrigin()` is
  set. `apps/web/src/app/sitemap.ts` builds `sitemap.xml` strictly via anonymous
  `dbAs()` (paginating up to `5,000` visible campaigns, deriving unique
  navigable organizer handles via chunked concurrent `listCampaignOrganizers`
  calls to `give.public_campaign_organizers`, gating
  `/campaigns/[slug]/statement` strictly on `isPublicStatus`, and failing open
  to static `/` and `/campaigns` entries on errors).
  `apps/web/src/lib/jsonld.ts` adds `safeJsonLd` (escaping `<`, `\u2028` and
  `\u2029`), `buildWebsiteJsonLd` (`WebSite`/`SearchAction` emitted on `/` when
  `siteOrigin()` is set), `buildFaqPageJsonLd` (`FAQPage` emitted on
  non-preview, non-halted `/campaigns/[slug]` when FAQs exist, alongside
  `BreadcrumbList` migrated to `safeJsonLd`) and `buildProfilePageJsonLd`
  (`ProfilePage` emitted on `/u/[handle]` when `siteOrigin()` is set), while
  `apps/web/src/proxy.ts` excludes `robots.txt` and `sitemap.xml` from session
  cookie rotation, with Vitest suites (#334 / #341).
- Public transparency statement CSV export and print-friendly PDF view:
  `apps/web/src/lib/csv.ts` implements pure RFC-4180 serialization (`buildCsv`,
  `neutralizeCsvFormula`, `csvFilenameSlug`) with UTF-8 BOM and formula-trigger
  neutralization across leading `=`, `+`, `-`, `@`, `\t`, `\r` and `\p{Cc}` /
  `\p{Cf}` / `\s` prefixes. `GET /campaigns/[slug]/statement/export`
  (`apps/web/src/app/campaigns/[slug]/statement/export/route.ts` and
  `apps/web/src/lib/statement.ts` `STATEMENT_EXPORT_MAX_ROWS`,
  `statementCsvRow`) exports anonymous `dbAs()` `give.public_statement` rows
  gated on `isPublicStatus` and public `getMoneyTotals` (`404` otherwise; zero
  donor PII, raw account numbers or evidence URLs), capped at `5,000`
  deduplicated rows (emitting `X-Statement-Truncated: true` when truncated),
  with `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`,
  `X-Content-Type-Options: nosniff` and `X-Robots-Tag: noindex, nofollow`, and
  excluded from `apps/web/src/proxy.ts` so cached public CSV responses never
  emit rotated `Set-Cookie` headers.
  `apps/web/src/app/campaigns/[slug]/statement/page.tsx` adds
  `"Tải CSV sao kê"`, `PrintStatementButton` (`"In / Lưu PDF"`), a
  `.print-only` summary header, and `print:hidden` hiding (including
  `PublicEvidenceList` `"Báo cáo ảnh"` in `PublicEvidence.tsx`), paired with
  `@media print` styling in `apps/web/src/app/globals.css` and
  `data-site-footer` in `SiteFooter`, with Vitest suites (#336 / #340).
- Give v2.1 polish — Sprint 5 P3 fixes, `/me` ambassador leaderboard toggle and
  `README.md` Production sync: `apps/web/src/app/me/actions.ts` adds
  `toggleMyAmbassadorLeaderboard` strictly under the caller's own JWT
  (`dbAs(session.accessToken)`) via `give.get_my_campaign_ambassador` and
  `give.upsert_my_campaign_ambassador` (zero `dbService()`, preserving
  `display_name` and working on ended campaigns), wired into `MyProfilePage`
  (`/me/page.tsx`) and `MyAmbassadorLinksSection`
  (`apps/web/src/components/me/MyAmbassadorLinksSection.tsx`) with per-link
  `useActionState` controls and `/me` + `/campaigns/[slug]` revalidation.
  `/admin/reports/wishes` (`apps/web/src/app/admin/reports/wishes/page.tsx`)
  adds a bounded-list count notice when `totalCount > reports.length` and aligns
  the hidden-wish action label (`“Xác nhận ẩn & chốt báo cáo”`);
  `/campaigns/[slug]/ambassador-actions.ts` maps `GIVE_CAMPAIGN_NOT_ACCEPTING`;
  `/campaigns/[slug]/opengraph-image.tsx` emits `Cache-Control: no-store` when
  `totals === null` on live/ended campaigns so CDNs never cache `0 ₫` fallbacks;
  `/campaigns/[slug]/pledge/page.tsx` gates the expired-Early-Bird tier switch
  guidance on `accepting`; `/me/campaigns/[id]/disbursements/actions.ts` maps
  `GIVE_DISBURSEMENT_NOT_FOUND` for unexplained disbursements;
  `apps/web/src/lib/canvas-cards.ts` adds `resolveCanvasSansFont()` so client
  QR poster and thank-you PNG exports inherit `next/font`'s computed
  `Be Vietnam Pro` font family; UI/copy polish lands across
  `TransparencySummaryBox.tsx`, `ClosingImpactReport.tsx`,
  `ImpactReportSection.tsx`, `CampaignCard.tsx`, `MilestoneList.tsx`,
  `lib/errors.ts` and `lib/validation.ts`; and `README.md` syncs Production
  status, with Vitest suites (#331 / #332).
- Moderated `"Tường lời chúc"` donor wishes wall, heart reactions, reporting
  and staff wish-report queue: `/campaigns/[slug]` adds `#tuong-loi-chuc`
  (`DonorWishesWall`, `WishHeartButton`, `wish-actions.ts`, `lib/donor-wishes.ts`)
  backed by `give.list_campaign_wishes`, `give.toggle_contribution_heart`,
  `give.report_contribution_message`, `give.list_hidden_campaign_wishes` and
  `give.moderate_contribution_message` strictly via `dbAs(session?.accessToken)`
  (zero `dbService()`), supporting `?wishes_page=` pagination,
  `?show_hidden_wishes=1` owner/editor/staff moderation, anonymous donor masking
  and `DonateForm`/`PledgeForm` wish guidance. `/admin/reports` and
  `/admin/reports/comments` gain navigation to `/admin/reports/wishes`
  (`give.list_reported_contribution_messages` with `open`/`resolved`/`dismissed`/`all`
  filters, hide/restore/dismiss moderation actions, self-review guards and
  `lib/errors.ts` mappings), backed by `DOS/DOS.Me#1888` with Vitest suites
  (#320 / #328).
- Peer-to-peer campaign ambassadors (`?ref=` links), fail-open attribution,
  opt-in leaderboard and `/me` links summary: `/campaigns/[slug]` adds
  `AmbassadorLinkModal` and `ambassador-actions.ts`
  (`give.upsert_my_campaign_ambassador`, `give.get_my_campaign_ambassador`,
  immutable opaque `ref_code` on live and opted-in pre-launch campaigns),
  propagates sanitized `?ref=` codes fail-open (`sanitizeAmbassadorRef`,
  `give.public_ambassador_ref`) across `/campaigns/[slug]`, `DonateForm`,
  `RewardTiers` and `/campaigns/[slug]/pledge` (`PledgeForm` and donation/pledge
  actions so invalid or unknown codes never block donations or pledges), renders
  the opt-in `"Người đồng hành lan tỏa"` `AmbassadorLeaderboard`
  (`give.campaign_ambassador_leaderboard`), and adds `MyAmbassadorLinksSection`
  to `/me` (`give.list_my_ambassador_links`) with zero-PII net matched stats,
  backed by `DOS/DOS.Me#1887` with Vitest suites (#319 / #327).
- Discovery 2.0 quick filters, home highlight strips and card statement
  freshness: extends `/campaigns` and `lib/campaigns.ts`
  (`DISCOVERY_HIGHLIGHT_PILLS`) with `ending_soon` (`"Sắp hết hạn"`, live
  campaigns closing within 7 days), `almost_funded` (`"Sắp đạt mục tiêu"`, live
  campaigns at `60%`–`<100%` honest raised math excluding `other_in`), and
  anti-spoofing `recently_audited` (`"Mới cập nhật sao kê"`, public campaigns
  ordered by verified bank statement import timestamp). Home `/` adds matching
  highlight strips and `CampaignCard` displays verified statement freshness via
  `listCampaignStatementFreshness` (`give.public_campaign_statement_freshness`,
  fail-closed), backed by `DOS/DOS.Me#1886` with Vitest suites (#318 / #326).
- Structured campaign FAQs and owner-only duplicate campaign draft:
  `/me/campaigns/[id]` adds `FaqSection` and `faq-actions.ts`
  (`saveCampaignFaq`, `deleteCampaignFaq` and reorder via
  `give.upsert_campaign_faq`, `give.delete_campaign_faq` and
  `give.reorder_campaign_faqs`, up to 25 FAQs, editable by owners and accepted
  co-organizer editors in `draft`, `changes_requested`, `approved` and `live`
  statuses), while public and pre-launch `/campaigns/[slug]` pages render
  `CampaignFaqAccordion`. `/me/campaigns` and `/me/campaigns/[id]` add
  owner-only `duplicateCampaignDraft` (`give.duplicate_campaign_draft`) to clone
  safe content fields (title with `"(Bản sao)"`, type, summary, story, category,
  goal, milestones, active reward tiers and FAQs) into a fresh draft while
  refusing co-organizer editors and `suspended` campaigns, backed by
  `DOS/DOS.Me#1882` with Vitest suites (#316 / #324).
- Campaign and handle-only organizer follows, pre-launch `"Sắp ra mắt"`
  notify-me teasers, launch/update in-app notices and donor impact summary: adds
  `FollowButton`, `/campaigns/[slug]` `follow-actions.ts`
  (`give.campaign_follows` under RLS and `give.campaign_follower_count`), and
  `/u/[handle]` `actions.ts` using strictly handle-only `SECURITY DEFINER` RPCs
  (`organizer_follower_count_by_handle`, `is_following_organizer_by_handle`,
  `follow_organizer_by_handle`, `unfollow_organizer_by_handle`,
  `list_my_followed_organizers`, never exposing follower lists or organizer
  `user_id`s). `/me/campaigns/[id]` adds `PrelaunchSection` and
  `setCampaignPrelaunchPublic` (`give.set_campaign_prelaunch_public`) so
  approved future campaigns can render public `"Sắp ra mắt"` notify-me teasers
  across `/campaigns/[slug]`, `/campaigns/[slug]/opengraph-image`,
  `/campaigns?status=prelaunch`, `/u/[handle]` and `CampaignCard` (keeping
  donate/pledge/monthly actions gated until live). `lib/notices.ts` adds
  `campaign_launched`, `campaign_update_posted` and
  `organizer_campaign_launched` in-app notices, and `/me/contributions` adds
  `DonorImpactCard` (`give.my_donor_impact_summary` totals and category
  breakdown), backed by `DOS/DOS.Me#1880` with Vitest suites (#315 / #323).
- 3-second transparency summary box, milestone-linked disbursement evidence
  timeline and closing impact reports: `/campaigns/[slug]` adds
  `TransparencySummaryBox` (`lib/transparency.ts`,
  `give.campaign_transparency_summary`, fail-closed for non-public campaigns
  with zero PII or raw account numbers) summarizing latest verified statement
  freshness, matched inflows, disbursable/disbursed/refunded totals, evidence
  count and unexplained transaction counts. `/me/campaigns/[id]/disbursements`
  extends `explainDisbursement` with optional `milestone_id` and adds owner-only
  `linkDisbursementMilestone` (`give.set_disbursement_milestone`, preserving
  `#264` money boundaries and refusing refunds) so `MilestoneList` surfaces
  per-milestone disbursed totals and evidence counts. `/me/campaigns/[id]` adds
  `ImpactReportSection` and `saveImpactReport`
  (`give.upsert_campaign_impact_report`, owner + accepted co-organizer editor on
  `closed`, `succeeded` and `settling` campaigns, draft/publish with summary and
  up to 10 highlights), rendered publicly via `ClosingImpactReport` on
  `/campaigns/[slug]` and badged on `CampaignCard` and `/u/[handle]`, backed by
  `DOS/DOS.Me#1881` with Vitest suites (#314 / #322).
- Viral sharing (dynamic OG card, downloadable QR posters and shareable
  thank-you cards): `/campaigns/[slug]/opengraph-image` renders dynamic
  OpenGraph cards with bundled local Be Vietnam Pro fonts
  (`apps/web/src/assets/fonts/BeVietnamPro-{Regular,Bold}.ttf`, fail-closed on
  non-public/suspended campaigns); `QrPosterButton` (`ModalDialog`,
  `lib/canvas-cards.ts`, `lib/viral-sharing.ts`, `server/viral-sharing.ts`)
  generates downloadable Story (`9:16`) and Square (`1:1`) QR posters with
  `#93`-safe `payments_stopped_at` gating and masked account details only; and
  `ThankYouCardButton` (wired into `/donations/[code]` `DonationStatus` and
  `/me/contributions`) generates shareable `"Tôi đã chung tay"` thank-you cards
  with an amount-privacy toggle, with Vitest suites (#313 / #321).
- Atomic moderator status-transition race guard and pre-launch recovery queue:
  `apps/web/src/app/admin/actions.ts` passes `p_expected_status` on
  `approveCampaign` (`in_review` -> `approved`, `approved` -> `live`) and
  `requestChanges` (`in_review`, `approved`, `suspended`) and maps
  `GIVE_CAMPAIGN_STATUS_CHANGED` (`40001`) and `suspended -> changes_requested`
  refusals in `apps/web/src/lib/errors.ts`; `/admin` adds the `#recovery`
  (`"Cần xử lý trước khi mở"`) section backed by
  `give.campaigns_needing_recovery()` (`listCampaignsNeedingRecovery`,
  `recoveryAdvice`) so moderators can see and recover approved campaigns past
  `ends_at` with usable accounts and campaigns suspended before `starts_at`
  (never live, no contributions), with unit and RSC Vitest coverage, backed by
  `DOS/DOS.Me#1872` (#77 / #306).
- Co-organizers (campaign editors), single-use invites, workspace guards and
  public team block: `/me/campaigns/[id]?tab=team` (`TeamTab`,
  `CreateInviteForm`, `member-actions.ts`) lets the owning organizer create
  single-use expiring invite links (raw 64-char hex token shown once on
  creation, never logged or re-displayed), revoke pending invites and remove
  accepted editors, while explicitly keeping money, receiving accounts,
  statements, refunds, fulfillment, monthly plans, analytics, lifecycle
  transitions and team management owner-only (`notFound()` for editors/staff).
  `/invites/[token]` sets `Referrer-Policy: no-referrer`,
  `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`,
  prompts guests to sign in without leaking draft titles or touching
  `dbService()`, and previews/accepts pending invites via `dbAs(token)` with
  already-member shortcuts. `/me/campaigns` lists both owned and accepted
  editor campaigns (badged `"Đồng tổ chức"`), `/me/campaigns/[id]` lets
  accepted editors manage content, cover, YouTube pitch video, milestones,
  reward tiers and own updates under strict server guards, and public
  `/campaigns/[slug]` pages render `CampaignTeam` (`"Đội ngũ tổ chức"`) when
  a campaign has accepted editors, backed by `DOS/Give#264` (`DOS/DOS.Me#1856`)
  with Vitest suites (#253 / #298).
- Public organizer profile page and `/me` handle/bio editor: `/u/[handle]`
  renders public organizer profiles (`handle`, `bio`, `OrganizerAvatar` with
  safe `https://` validation and 4px-radius initials fallback, verification
  badge and public campaigns with ledger totals) strictly through anonymous
  `dbAs()` calls to `give.public_organizer_profile` and
  `give.list_organizer_public_campaigns`. `/me` (`PublicProfileForm`,
  `actions.ts`, wired into `MePage` and `SiteHeader`) lets signed-in organizers
  edit only `(handle, bio)` with live `give.vn/u/<handle>` URL preview,
  3–40-char regex and 96-word reserved-handle validation matching
  `DOS/Give#261` (`DOS/DOS.Me#1851`), Vietnamese error mappings and preserved
  `verification_status`, while `/campaigns/[slug]` and `CampaignCard` link the
  organizer name to `/u/<handle>` when set, with Vitest suites (#251 / #297).
- Campaign comments with one reply level, moderation and comment reports queue:
  public `/campaigns/[slug]` pages add the `#binh-luan` tab and
  `CampaignComments` (plain-text comments and 1-level replies with newest roots
  first and oldest replies first, `"Người tổ chức"` badge, `"(đã chỉnh sửa)"`
  indicator, deleted-account neutral fallback, `?comments_page=` pagination,
  authenticated post/reply/edit/delete/report, organizer hide, and staff
  `?show_hidden=1` inline moderation with self-review guards via `dbAs(token)`).
  `/admin/reports` gains a `TabNav` (`"Báo cáo chiến dịch"` / `"Báo cáo bình
luận"`) leading to `/admin/reports/comments` with status/campaign filters,
  `list_comment_moderation_history` audit disclosure and deleted-comment
  snapshot handling, backed by `DOS/Give#262` (`DOS/DOS.Me#1853`) with Vitest
  suites (#250 / #296).
- Organizer campaign analytics and `Thống kê` tab: `POST /api/analytics/event`
  (excluded from `proxy.ts` session rotation) validates same-origin /
  `Sec-Fetch-Site`, enforces JSON/size bounds, silently filters bot User-Agents
  while allowing Zalo/Facebook in-app browsers and Cốc Cốc, applies ephemeral
  HMAC-hashed rate limiting, strips referrer paths/queries and normalizes
  same-origin hosts to `null`, and calls `dbService().rpc("record_campaign_event")`.
  `CampaignViewBeacon` deduplicates views to once per campaign per Vietnam
  calendar day per browser (`sendBeacon` with `keepalive` `fetch` fallback,
  suppressed on previews/prerenders) and `ShareButtons` records `share_click`
  events. `/me/campaigns/[id]?tab=analytics` (`AnalyticsTab`, `TabNav` and
  7/30/90-day `SegmentedNav`) reads `give.get_campaign_analytics` via
  `dbAs(token)` to render KPIs, daily views trend, responsive breakdown and
  referrer bars, backed by `DOS/Give#263` (`DOS/DOS.Me#1852`) with Vitest
  suites (#252 / #295).
- Organizer campaign status and review history: `/me/campaigns/[id]` loads
  `listStatusEventsByCampaign(db, [campaign.id])` inside `Promise.all` with
  `.catch(() => new Map())` resilience and renders `<StatusHistory>` inside
  `#status` (`"Trạng thái"`), replacing `"Không có thao tác nào ở trạng thái
này."` on non-actionable statuses while sitting cleanly above `"Gửi duyệt"`
  and `"Hủy chiến dịch"` when status actions are available, with RSC Vitest
  coverage for rendered transitions and failed `campaign_status_events` reads
  (#287 / #288).
- Organizer draft campaign updates workflow: `/me/campaigns/[id]` extends
  `postUpdate` with `intent = "draft" | "publish"` (preserving immediate
  publish when `intent` is omitted, inserting `published_at: null` across all
  `canPostUpdate` statuses, and gating immediate publish to approved and
  public statuses) and adds `updateDraftUpdate`, `publishDraftUpdate` and
  `deleteDraftUpdate` strictly scoped to `.is("published_at", null)` with
  organizer and public route revalidations. `#updates` lets organizers prepare,
  inline-edit (`<details>` `"Sửa bản nháp"`) and delete drafts before
  approval, places secondary `"Lưu bản nháp"` ahead of primary `"Đăng công
khai"` once publishable, badges unpublished rows (`Bản nháp`) separately
  from permanent published dates (`Đã đăng`), and guards publish and delete
  actions with `confirm` dialogs, with Vitest suites (#281 / #286).
- Campaign `BreadcrumbList` JSON-LD structured data: public non-preview,
  non-halted `/campaigns/[slug]` views emit a `schema.org` `BreadcrumbList`
  `<script type="application/ld+json">` matching the breadcrumb trail (`Trang
chủ` -> `Khám phá` -> `Từ thiện` / `Dự án sáng tạo` -> optional
  `campaign.category` -> `campaign.title`, resolving absolute `item` URLs
  against `siteOrigin()` when configured and omitting `item` on the final
  current-page `ListItem`), serialized with `.replace(/</g, "\\u003c")` so
  `</script>` or `<!--` in campaign text cannot break out of the script tag, and
  suppressed on `preview`, `suspended` and `cancelled` views, with Vitest
  coverage (#283 / #285).
- Admin campaign status and review history disclosure: `StatusHistory` and
  `listStatusEventsByCampaign` batch-query `give.campaign_status_events` in
  100-campaign chunks ordered newest-first without selecting `actor_id`,
  rendering a compact `<details>` timeline (`Lịch sử trạng thái (N)` with
  `.sr-only` campaign context, `STATUS_LABELS` transitions, Vietnam
  timestamps and `whitespace-pre-line` review reasons). `/admin` (`#queue`
  and `#waiting`) and `/admin/reports` (`#unresolved`, with `campaign_id`
  fallback) load status history with `.catch(() => new Map())` resilience so
  transient read errors never block moderation queues, with Vitest suites
  (#282 / #284).
- Organizer YouTube pitch video editor and inline milestone editing:
  `/me/campaigns/[id]` adds a `#pitch-video` (`"Video giới thiệu"`) panel
  (`saveYoutubeVideo` and `removeYoutubeVideo` validating `youtu.be`,
  `youtube.com` `watch` / `shorts` / `embed`, `youtube-nocookie.com/embed` and
  11-character IDs, inserting `kind = 'youtube'` in `give.campaign_media` and
  deleting only older YouTube rows with rollback on cleanup failure while
  leaving cover images untouched, plus isolated section degradation on read
  failure) and extends milestones with optional `unlock_note` (`<= 500` chars)
  and contextual inline `<details>` `"Sửa mốc"` editing (`updateMilestone`)
  while editable, with Vitest suites (#269 / #274).
- Public campaign pitch video player and milestone completion states:
  `/campaigns/[slug]` renders `CampaignVideo` for valid 11-character
  `kind = 'youtube'` media rows (a zero-tracker click-to-play `16:9` poster
  card proxying `i.ytimg.com` via `next/image` with a secondary `min-h-11` play
  button and `"Mở trên YouTube"` fallback that mounts
  `youtube-nocookie.com/embed` only on click, degrading cleanly on media query
  errors) and `MilestoneList` (`"Đã đạt mốc"` `brand` badge and `unlock_note`
  disclosure once ledger-derived `raisedAmount >= target_amount`, or
  `"Khi đạt mốc:"` preview copy without reached badges on unpublished
  previews), with Vitest suites (#268 / #272).
- Campaign share timer and shared component tests: `ShareButtons` tracks its
  3-second clipboard status timeout in a `useRef`, clearing any pending timer
  before scheduling a new one on rapid clicks and cleaning up on unmount.
  Vitest suites cover `ShareButtons` (`navigator.share` success, `AbortError`
  cancel, non-abort clipboard fallback, rapid-click timer reset, `compact`
  mode and Facebook sharer URL encoding), `Markdown` (headings, lists,
  blockquotes, `rel="nofollow ugc noopener noreferrer"` links, raw HTML
  `<script>` escaping, `javascript:` / `data:` URL stripping and `<img>`
  disallowance), `CopyButton` and `ProgressBar` (`0%`–`100%` clamping and ARIA
  attributes) (#270 / #271).
- Active cover validation, Storage cleanup guards and lifecycle revalidations:
  `/media/public/...` and `/media/private/...` join `campaigns` on
  `cover_media_id` so superseded or orphaned draft cover uploads return `404`
  after launch, opening `dbService` lazily and adding `nosniff` and private
  `noindex, noimageindex` headers with 3-segment path bounds. `uploadCover`
  swaps `cover_media_id` via optimistic compare-and-swap (CAS) and best-effort
  deletes only the exact replaced cover row and Storage object, `deleteDraft`
  guards post-commit cleanup, `cancelCampaign` normalizes blank reasons and
  maps `CANCEL_MESSAGES`, `saveOrganizer` recovers from `23505` insert races,
  and downstream `revalidatePath` coverage and route tests harden
  `submitForReview`, `cancelCampaign`, `reward-actions`, `fulfillment/actions`
  and `GET /api/cron/activate` (#258 / #267).
- Organizer campaign list, `CampaignCard`, statement preview and home ranking:
  `/me/campaigns` redirects expired or rejected JWTs (`PGRST301` / `PGRST303`)
  to `/auth/login?return_path=%2Fme%2Fcampaigns`, renders `review_note` on
  `suspended` as well as `changes_requested` rows, promotes row titles to
  `<h2>`, and appends `.sr-only` campaign titles to `"Xem trang"` and `"Quản
lý"`. `CampaignCard` guards null `display_options` and applies `mt-3` only
  when `ProgressBar` renders; `StatementPreview` and `RecentSupporters` keep
  own-transfer, returned and explained non-donation inflows out of donation
  green and supporter lists with `info` refund badges; `homeSections` ranks
  `trending` by exact progress ratio with raised-amount tie-breaking, and
  `reward-tiers` encodes `slug` in `pledgeHref` and clamps negative slots
  (#260 / #266).
- Moderation route revalidations and report queue hardening: `reportCampaign`,
  `approveCampaign`, `requestChanges`, `setVerification` and
  `moderateCampaignReports` (`suspend` and `stop_payment_requests`) revalidate
  affected `/admin`, `/admin/reports`, `/start`, `/me/*` and public
  `/campaigns/*` routes. `listCampaignReportQueue` drops campaigns resolved
  concurrently across queries and clamps `page` / `totalPages` so moderators
  never land on an empty phantom page, chunks unresolved lookups by 100
  campaign IDs, breaks resolved-report timestamp ties by `id`, and bounds
  `parseReportsPage` (#259 / #265).
- Organizer verification queue and admin moderation UX: `listOrganizersToVerify`
  loads actionable `pending` and `unverified` profiles oldest-first ahead of
  `rejected` so rejected rows never starve the `/admin#organizers` queue, and
  `listWaitingForAccount` chunks `managed_campaigns` lookups by 100 IDs.
  `/admin` hides the no-op `"Từ chối"` button on already-rejected organizers,
  confirms rejection, warns on self-verification, keeps `#organizers` buttons
  secondary (`DESIGN.md` 6), wraps review notes in `Field`, and adds `.sr-only`
  context and `#note-hint-*` `aria-describedby` wiring across `/admin` and
  `/admin/reports` (#242 / #248).
- Discovery and campaign page states and route boundaries: unfiltered
  `/campaigns` with zero live campaigns renders `"Chưa có chiến dịch nào đang
gây quỹ"` with a `/start` CTA instead of `"Không có chiến dịch nào khớp bộ
lọc"` and a self-linking `"Xoá bộ lọc"`; unknown or cross-type `category`
  query values fall back to `"Mọi danh mục"` without a ghost `"Đang lọc:"`
  strip or unchecked menu, and the phone search input sets `minLength={2}`.
  Non-public `suspended` and `cancelled` views on `/campaigns/[slug]` replace
  pre-launch preview copy in the top banner, funding box and `RewardTiers`
  with halted-status wording; `getPublicOrganizer` degrades cleanly on RPC
  failure, organizer initials extract by Unicode code point, and the funding
  `<dl>` sizes 1, 2 or 3 tracks dynamically. Whole-page `EmptyState` boundaries
  cover `/campaigns/error.tsx` and `/campaigns/[slug]/not-found.tsx`, with
  Vitest suites across all four files (#240 / #247).
- Organizer fulfillment pagination, bulk-save reset and workspace hardening:
  `/me/campaigns/[id]/fulfillment` pages 500-row batches via `page` and
  `fulfillmentHref` (`Trang trước` / `Trang sau`), resets bulk selection and
  `#bulk_note` after save via `resetOnSuccess` and keyed row controls, names
  each row's `reference_code` on `"Lưu cho người này"`, and skips tier reads
  when `!canUpdateFulfillment`. `/me/campaigns/[id]` surfaces a warning callout
  when `payments_stopped_at` is set, covers `settling`, `succeeded`, `failed`
  and `closed` in `StatusNotice`, confirms milestone deletion, and marks
  `payment_window_days` required; `RewardTiersSection` promotes tier titles to
  `<h3>` with contextual row control labels, and `/start` wires hint
  `aria-describedby` ids and `maxLength={20}` on `#phone` (#241 / #244).
- Home canonical and OpenGraph metadata and RSC tests: `/` exports canonical
  `/` and complete `openGraph` metadata (`title`, `description`, `url`,
  `siteName`, `locale`, `type`), with Vitest suites covering `HomePage`
  (empty-site vs live hero, up to three `"Đang được quan tâm"` cards, visible
  `"Hai cách gây quỹ"` discovery links, and `login_error` alert codes and
  fallback) and `FeaturedReceipt` (`give` vs `back` breakdowns,
  `other_in_amount`, missing totals fallback and `display_options` toggles)
  (#233 / #237).
- Discovery and campaign OpenGraph and indexing metadata: `/campaigns` exports
  a Vietnamese description, canonical `/campaigns` URL and complete `openGraph`
  card; `/campaigns/[slug]` emits an encoded canonical URL and complete
  `openGraph` card (with cover image when present) for public non-suspended
  campaigns, and sets `robots: { index: false, follow: false }` without
  `openGraph` or `alternates` on missing, preview and `suspended` campaigns,
  with Vitest coverage (#232 / #236).
- Campaign UI and organizer error-boundary tests: Vitest suites cover
  `ReportCampaign` (signed-in `ActionForm`, `REPORT_REASONS` options,
  `#report-details-hint` `aria-describedby` association and
  `REPORT_DETAILS_MAX`, secondary submit hierarchy, bound submission,
  signed-out encoded `return_path`, and disbursement-evidence link),
  `SummaryCells` (`<dl>` label, formatted VND figures, `data-figure` hooks and
  tones), and `/me/campaigns/error.tsx` (`MeError` alert copy, back link and
  `retry` callback); no screen change (#234 / #235).
- Campaigns cleanup: associate report-details guidance with its textarea via
  `aria-describedby`, with an optional hint id on `Field` that preserves caller
  descriptions. Correct the editor summary hint to name the campaign story,
  and document reporting, the moderator report queue and organizer fulfillment
  routes with their access guards (#228 / #229).
- Report a campaign and moderator queue: public `/campaigns/[slug]` pages offer
  a `"Báo cáo chiến dịch"` disclosure (signed-in callers submit one of six
  structured reasons and optional details, required for `"Lý do khác"`, after
  token and public-status verification; signed-out visitors get a return-path
  login prompt; hidden on previews and the organizer's own campaign).
  Moderators and admins gain the `"Báo cáo"` tab at `/admin/reports`
  (`AdminLayout`), grouping unresolved reports oldest-first by campaign with
  `ask_organizer` (`moderator_inquiry` in-app notice carrying only the
  moderator's question and a `mailto:` contact link on `/me/notices`),
  `dismiss`, `suspend` (approved/live campaigns) and `stop_payment_requests`
  (succeeded `back` projects), refusing self-review, plus recently resolved
  summaries and full error mappings in `errors.ts` (#98 / #223).
- Pledge flow tests cover the `/campaigns/[slug]/pledge` RSC's session
  routing, reward and open-pledge defaults, reference-code callout and form
  visibility, plus `PledgeForm`'s sold-out rewards, amount and minimum-hint
  updates, and conditional shipping address fields; no screen change
  (#216 / #221).
- Organizer onboarding and draft creation tests: Vitest suites cover `/start`
  session guards, profile validation and normalization, insert/update column
  boundaries, re-verification messages, funding models, slug collision retries,
  database errors and redirects, plus the StartPage RSC onboarding, collapsible
  profile, verification badges and warnings; no screen change (#208 / #222).
- Organizer campaigns, reward tiers and fulfillment tests: Vitest suites cover
  the `/me/campaigns` RSC (session and `dbAs` RLS reads, level-2 `EmptyState`
  keeping `PageHeader`'s `"Tạo chiến dịch"` as the sole primary CTA, badges,
  `privateCoverUrl` thumbnail vs `CoverPlaceholder`, `isPublicStatus` `"Xem
trang"` gating, `"Quản lý"`, and `changes_requested` review notes),
  `/me/campaigns/[id]/fulfillment` and `SelectAll` (`notFound()` guards,
  `!canUpdateFulfillment` callout without querying pledges, GET filter form and
  `"Bỏ lọc"`, filtered vs unfiltered level-2 `EmptyState`,
  `FULFILLMENT_BATCH_MAX` summary, `RefCode`, `shippingLines` `<address>`,
  per-row controls, and form-scoped `SelectAll` checkbox toggling), and
  `RewardTiersSection` (`tiers === null` danger callout, empty copy,
  `sortTiers` ordering, move/delete/edit controls and `MAX_TIERS` cap while
  editable, and `canRetireTier`, claimed notes and retired warnings in
  `RETIRABLE_STATUSES`); no screen change (#217 / #220).
- Header `Disclosure` keyboard focus and layout/admin tests: choosing a link
  inside a header `Disclosure` menu from the keyboard (`detail === 0`) gives
  focus back to its button when the panel hides, matching `Dropdown`
  (`DESIGN.md` 6); nothing changes on screen at rest. Vitest suites cover
  `Disclosure`, `CurrentTabInView`, `StickyAside` and the `/admin` review
  queue RSC (`AdminReviewPage`: session and finance/non-staff routing,
  `listWaitingForAccount` error isolation, empty states, self-review guards,
  `waitingAdvice` notes and `from_status="approved"` send-back forms, and
  organizer verification concurrency fields) (#218 / #219).
- Campaign page and editor: "Các mốc mục tiêu" and "Cập nhật" (both its list
  and its empty "Chưa có cập nhật nào." line) sit 24px below their H2 on
  `/campaigns/[slug]`, up from 16px and 8px (`DESIGN.md` 2.4). On
  `/me/campaigns/[id]` from 1024px, focused links in the "Trên trang này" side
  list draw their 2px ring 2px inside the item so adjacent items do not touch;
  `DESIGN.md` 6 names `/me/campaigns/[id]` with the side lists of `/me` and
  `/admin`. Unit tests cover `addMilestone`, `cancelCampaign` and `postUpdate`
  in `me/campaigns/actions.ts`, `RecentSupporters` and `RewardTiers`
  (#210 / #214).
- Discovery and `Dropdown` tests: Vitest suites cover `Dropdown`'s phone-sheet
  and desktop-popover focus rules (checked-item and first-link opening focus,
  `Escape`, `focusout` containment on popover vs sheet, focus return on scrim,
  "Đóng" and keyboard link activation, and outside click without stealing
  focus) and the `/campaigns` RSC (filter-bar `keep` preservation and page-1
  reset, `categoriesFor` narrowing when `type` changes, `"Đang lọc:"` chips and
  `"Xoá tất cả"`, `"Xem thêm"` and the `DISCOVERY_MAX_PAGE` hint, and the
  filtered empty state); no screen change (#209 / #213).
- Campaign page: the "Ủng hộ chiến dịch" and "Sao kê" sections keep 24px
  between their subtitle and section content, up from 16px, matching section
  rhythm while keeping 8px from the heading to the subtitle. `DESIGN.md` 2.4
  states the rule for a section heading with a one-line subtitle (#142 / #191).
- Home on phones (below 640px): the organizer band ("Bạn có một việc cần
  gây quỹ?") has 64px vertical padding, up from 48px, the gap between
  page sections of `DESIGN.md` 2.4, as it already had from 640px. On the
  campaign page, the organizer's initial tile takes the 4px radius of an
  icon tile (was 6px). `DESIGN.md` 9 widens icon tiles to include
  `surface` tiles (the bank icon boxes on `/me/accounts` and
  `/me/campaigns/[id]`, and the organizer's initial tile), 5 names
  skeletons with the 4px fills that are not panels, and 6 names
  `::before` (`hit-area`) for the tag's 44px touch target.
  `ScrollRow.test.ts` notes at the top that it also tests
  `RingBoxScroll`, and its outside-any-row test moves the row in the
  mock so a fallback to another row fails (#182 / #187).
- Home on phones (below 640px): the hero's bottom padding is 64px, up
  from 48px, the gap between page sections of `DESIGN.md` 2.4, as it
  already was from 640px. `DESIGN.md` 5 now says "Some `surface` or soft
  fills are not panels and keep 4px" and lists the filter bar's
  segmented strip with them, which 6 already gives 4px (no screen
  change). A test covers the ring-box path when a campaign card or
  reward tier is placed inside a sideways-scrolling row (no page uses
  this path yet): it is scrolled clear of the edge fade as a whole box,
  and the page's own scroll to it leaves the row where it is
  (#180 / #181).
- Home with no live campaign: the hero's one action is the primary button
  "Tạo chiến dịch của bạn"; "Khám phá chiến dịch", which led to an empty
  list, is not shown, and the empty state drops its own "Tạo chiến dịch
  đầu tiên" button. The home with campaigns is unchanged. `DESIGN.md` 8
  says so (#176 / #177).
- The organizer's "Give đã ẩn khỏi sao kê" note on the disbursements page
  takes the 6px radius of a filled notice (was 4px). `DESIGN.md` 8 states
  the home hero's split from 1024px: the text spans 8 columns and the
  receipt card the last 4. `DESIGN.md` 5 says that icon tiles and the
  hover or selected fill of a list row are not panels and keep 4px, and 9
  names every icon tile (no screen change). A campaign card or reward
  tier placed inside a row that scrolls sideways would be scrolled clear
  of the row's edge fade as a whole box (no screen has one today)
  (#175 / #177).
- Focus rings outside the shared components are whole: a control focused
  from the keyboard is scrolled clear of the sticky header, the bottom of
  the screen and, on a campaign page below 1024px, the support bar (a
  campaign card or reward tier as a whole box); the home receipt's title
  link keeps its whole ring under the two-line clamp, and its hit box is
  the two-line title block; rings show in `primary` from the first frame
  instead of fading in from the text colour; the skip link gets its 16px
  by 8px padding. Anchor jumps and mouse focus on links and buttons land
  where they did. `DESIGN.md` 6 adds "Scrolled clear" (#171 / #173).
- Empty pages, icons and the home headline: the 404, error and
  donation-not-found pages are now the whole-page empty state (the page's
  H1, balanced text), so a phone no longer leaves "công khai.", "phút." or
  "khoản đó." alone on a line. The organizer's "Giao quà" block has no
  icon. The home headline stays on two lines at 1024 to 1040px. `DESIGN.md`
  now also names the 40px cover placeholder icon and the 6px radius of
  `surface` panels such as "Hai cách" (#170 / #172).
- Discovery menus: keyboard focus never sits outside an open menu. On
  phones opening the sheet moves focus to the checked item, and Tab or
  Shift+Tab out of the sheet closes it instead of reaching the page behind
  it; the 768px popover also closes when focus leaves it; tapping the
  dimmed page or choosing an item with the keyboard gives focus back to
  the menu button. With scripting turned off a tap on the menu button
  closes the sheet (#158 / #169).
- Focus rings everywhere are whole and touch nothing: the tab ring clears
  the label's first and last letter; menu items, the sheet's "Đóng", the
  header's icon buttons and menu links and the `/me` and `/admin` side
  list draw their ring inside (on the bell, above the unread badge); footer
  links are 28px boxes centred in their 36px rows. Nothing moves at rest.
  The discovery type control's current item has a border line instead of
  a shadow on a 4px strip, and the header search field is 44px high.
  `DESIGN.md` 6 states the rule site-wide (#159 / #169).
- Home and empty states: the home headline reads in two lines
  ("Gây quỹ minh bạch, / từng đồng đều có sao kê") where it fits; an
  empty state's sentence is balanced, so a phone never leaves one word
  alone on its second line; icons larger than 24px (empty states, the
  404 and error pages, cards without a photo, the organizer's "Giao
  quà" block) keep a 1.5px line instead of a heavier one. `DESIGN.md`
  now states the empty state's padding and centring, the empty home
  hero, the "Hai cách" panels and the home's feature icons
  (#149 / #165).
- Discovery on phones: moving keyboard focus inside an open menu sheet
  ("Danh mục", "Trạng thái", "Sắp xếp") no longer scrolls the filter bar
  behind it (#152 / #156).
- Focus rings: the discovery type control draws its ring inside the item,
  so it no longer touches the next item or the strip's edge; an item
  reached by keyboard in a filter row is scrolled clear of the edge fade
  together with its ring; with scripting turned off the filter and tab
  rows show no edge fade, so nothing hides the last item or its ring.
  `DESIGN.md` 6 now states the focus ring and its exceptions
  (#153 / #156).
- Statement: the filter tag row fades at the edge with more tags at any
  width when it does not fit, not only on phones; with today's labels
  nothing changes on screen (#154 / #156).
- Filter rows: the keyboard focus ring is no longer cut off at the edge of
  a row that scrolls sideways: the first and last tag of the statement
  filters, and the menu buttons of the discovery filter bar below 768px.
  Nothing moves at rest (#150 / #151).
- Tag: an interactive tag takes its invisible 44px touch target from the
  shared `hit-area` utility instead of its own classes; nothing changes on
  screen (#141 / #146).
- Home: with no campaign raising funds, the empty state sits at the
  section distance from the hero and from "Hai cách gây quỹ" (64px, 96px
  from 1024px) instead of 112px and 144px. Other empty states keep their
  48px padding (#143 / #147).
- Tabs: a tab row that does not fit and scrolls sideways (`/me`, `/admin`,
  the campaign and statement pages) fades at the edge that has more tabs;
  no fade where the row fits. A tab reached by keyboard is scrolled clear
  of the fade (#124 / #140).
- Home: the cards sit 24px under the "Đang được quan tâm" heading row
  (under the wrapped link below 375px). The "Xem tất cả" link is one line
  of text with an invisible 44px touch target (`hit-area`); the campaign
  page's "Sao kê" header gets the same fix (#131 / #139).
- Home: with no campaign raising funds, the empty-state title is an H2, so
  the outline does not skip a level (#134 / #139).
- Discovery follow-ups: the empty-state title is a real heading (H3 under a
  section, H2 directly under the page title; the home page follows in
  #134); `DESIGN.md` states the menu breakpoint as "below 768px a sheet,
  from 768px a popover", which the menus already did; migration version in
  two code comments (#128 / #133).
- `DESIGN.md` rule for reference codes: `RefCode` and `MachineId`
  components, the monospace stack, sizes and the copy button. Screens show
  payment and statement codes through them (#123 / #130).
- Home: the "Đang được quan tâm" heading stays on one line on phones
  (#126 / #129).
- Discovery: status filter, sort and "Xem thêm" paging (#107 / #127).
  Needs DOS.Me migration `20261111173000_give_discover_campaigns`.
- Campaign cards: organizer name and a verified check (#106 / #125).
  Needs DOS.Me migration `20261111120000_give_public_campaign_organizers`.
- Redesign on `DESIGN.md`: tokens, layout, header and footer, home,
  discovery, the campaign page (#103 / #105), then the donate, pledge and
  payment flows, `/me` and `/admin` (#104 / #122). `DESIGN.md` added (#102).
- Earlier UI pass on the design kit: foundation (#97), donate, pledge and
  payment pages (#99), `/me` (#100), admin screens (#101).

### Back campaigns (M3)

- Time-limited and slot-capped Early Bird reward tiers: `RewardTiersSection` and
  `reward-actions.ts` add `is_early_bird` and `available_until` configuration
  for `back` campaigns with campaign-window validation
  (`GIVE_REWARD_TIER_DATES_INVALID`), while `RewardTiers` and
  `/campaigns/[slug]/pledge` (`PledgeForm`, `lib/pledges.ts`, `lib/errors.ts`)
  display Early Bird badges and deadlines and block new pledges once expired
  (`isTierExpired`, `isTierUnavailable`, `GIVE_REWARD_EXPIRED`) while keeping
  previously claimed Early Bird pledges fully valid for payment and fulfillment
  after expiry, backed by atomic database expiry enforcement in
  `DOS/DOS.Me#1885` with Vitest suites (#317 / #325).
- Finance-approved receiving-account swap for `back` campaigns and
  `payment_due` pledge notifications: extends `canAskSwap`, `approvalBlock`,
  `loadEditorAccounts`, `checkSubmitAccount`, `requestAccountSwap`,
  `/me/campaigns/[id]` (`ReceivingAccountSection` / `AccountSwapBlock`),
  `/admin/account-swaps`, `/admin` `recoveryAdvice` and `lib/errors.ts` to
  support finance-approved receiving-account swaps on `back` campaigns in
  `live`, `suspended`, `changes_requested` (with recorded transactions;
  zero-transaction bindings still direct to early release) and `succeeded`
  when pledges still have payments due (`campaignHasPaymentsDue` /
  `campaignsWithPaymentsDue`), while strictly preserving `#264` owner-only
  money boundaries so co-organizers never view or submit swap requests. Adds
  the `payment_account_changed` in-app notice (`lib/notices.ts`, wired into
  `asksForPayment` so `stoppedNoticeCampaigns` suppresses payment CTAs while
  payment requests are stopped) and the `pledge_account_swapped` transactional
  email template (`server/email/templates.ts`, `lib/email-outbox.ts` 14-day
  max age, live net amount due, deadline, `/me/pledges/[code]` CTA, no
  unsubscribe/stop links), sharing strict anti-leak masking helpers
  (`maskedAccountLast4`, `swappedNewAccountLine`, `swappedOldAccountTarget`)
  so raw account numbers never leak, backed by `DOS/DOS.Me#1873` with Vitest
  suites (#92 / #310).
- Pledge flow, payment page, reminders and lapse (#31 / #88).
- Editor: reward tiers and fulfillment updates (#83 / #87); account section
  and submit guard (#85 / #90).
- Stop on payment requests; refunds counted net of partial refunds
  (#89 / #91).
- Manual-match candidate hint uses the net amount due after partial refunds
  for waiting pledges (read from `give.ledger_entries` under RLS, with no
  gross fallback, and never suggesting refunded donations); while a
  campaign's payment requests are stopped, older payment notices on
  `/me/notices` show neutral stop wording and a "Xem cam kết" link
  (#93 / #185).

### Money (M1)

- Monthly donations (plan A) follow-ups from `#290`: adds the deduplicated,
  bounded-concurrency `paymentAccounts()` helper (max 5 in flight,
  per-campaign error isolation) in `apps/web/src/server/contributions/index.ts`,
  skips `give.payment_account` RPCs on `/me/contributions` for ended plans or
  plans without a potentially payable current-month donation (sharing
  `currentPlanDonation()` with `PlanList` and `vnMonthStart` in
  `lib/plans.ts`), runs usable-account and pledge-balance lookups in parallel
  with one consistent clock, and fixes the misplaced `ContributionList` JSDoc
  block. Hardens `apps/web/src/server/plans/jobs.ts`,
  `GET /api/cron/issue-plan-donations` and `GET /api/cron/plan-notices` to
  isolate Step 1 and Step 2 within the shared 45 s budget (still returning
  HTTP 500 on step failure), drain multi-batch `expire_plan_donations`
  (500 rows/batch) with per-batch error isolation and budget-guarded
  stalled-batch detection (`expire_stalled: true`, `done: false`), and emit
  structured zero-PII JSON error logs (`plan_cron.failed_outcomes`,
  `plan_job.plan_failed`, `plan_job.expire_batch_stalled`,
  `plan_job.expire_batch_failed`, `plan_cron.step_failed`) on `'failed'`
  outcomes or step/batch errors, with Vitest coverage (#308 / #309).
- Monthly plan donor notifications on receiving-account swap: adds the
  `plan_account_swapped` email template (`apps/web/src/server/email/templates.ts`)
  and admin outbox metadata (`apps/web/src/lib/email-outbox.ts`:
  `OUTBOX_KIND_LABELS.plan_account_swapped`, `OUTBOX_SKIP_LABELS.plan_not_active`,
  `OUTBOX_SKIP_LABELS.account_superseded`, and 14-day `outboxMaxAgeDays`).
  Notifies active monthly plan donors when a campaign's receiving account is
  replaced, showing Vietnam-time swap date, new account holder name, bank
  short name or crypto chain, and strictly validated masked last 4 digits only
  (`•••• XXXX`, never raw account numbers), warning donors to delete saved
  bank transfer templates for the old account, requiring both a signed
  one-click plan stop link (`/plans/stop?t=...` and RFC 8058
  `List-Unsubscribe`) and notification unsubscribe link
  (`/email/unsubscribe?t=...`), and generalizing non-summary unsubscribe copy,
  backed by `DOS/DOS.Me#1871` with Vitest suites (#291 / #307).
- Monthly donations, plan A (D9): a signed-in donor signs up on a give
  campaign that allows it (amount, day 1–28, reminder consent, the
  anonymity warning that a transparent account's statement shows the name
  every month) and Give issues an ordinary donation with its own code and
  VietQR each month; nothing is charged. The organizer turns it on or off in
  the workspace (only with an end date; off ends every plan) and sees the
  monthly supporters' display names. `/me/contributions` lists plans with
  this month's QR, edit and stop; a plan donation's QR shows while the
  campaign is live, before its end and inside its month. Reminder emails
  carry a signed stop link (`/plans/stop` asks first; POST and RFC 8058
  one-click stop the plan) and `List-Unsubscribe`; end notices name the
  account to delete from saved templates. Crons `issue-plan-donations`
  (hourly) and `plan-notices` (every 10 minutes) sweep one plan per call
  (#276 / this PR, needs DOS/DOS.Me#1824).
- First bank statement parser: Techcombank Business transaction export,
  CSV or XLSX (`tcb-business`, decision P3 of 2026-11-18). Built
  from Techcombank's public guides with synthetic fixtures; the export's
  table header and both format flags stay unconfirmed until JOY's
  anonymized samples arrive. `hasRunningBalance` is set and checked on
  every file (opening and closing balances required, every row's balance
  must follow from the one before), `hasStableRowId` is not. Shared
  spreadsheet reading in `statement-parsers/sheet`: XLSX unpacked under a
  32 MB inflate cap, its sheet XML checked (at most 20,000 rows and 100
  columns, no text-date or error cells) and rebuilt before the
  `read-excel-file` package reads it; CSV in-house. P3 marked decided in
  the design doc. ACB research is kept in
  `docs/research/bank-statements.md` 6.1; no ACB parser yet (#17 / #231).
- Refusal reasons on `/admin/unmatched`: each transaction under "Tiền vào
  không thuộc chiến dịch nào" shows why it was not given to a campaign
  ("Tài khoản nhận không thuộc người tổ chức chiến dịch", or "Chiến dịch đã
  đóng khi tiền về") with a link to that campaign, read with the staff
  member's token through `give.bank_transaction_refusal_reasons`
  (`refusalReasons` in `lib/reconciliation.ts`). Without the function (an
  environment before DOS/DOS.Me#1757) or on a read error the rows show no
  reason and the page no error (#138 / #230).
- Follow-ups from #64 (`apps/web`): `approveCampaign` and `requestChanges`
  report a failed campaign pre-read instead of "not found";
  `checkSubmitAccount`, `loadEditorAccounts` and `/me/campaigns/[id]` load
  editable bindings' transaction history and gate swap guidance on
  `canAskSwap` so only sent-back `give` campaigns are pointed to the
  finance-approved account swap while drafts and `back` campaigns with
  recorded transactions hide early release and direct the organizer to
  contact Give; tests cover `checkSubmitAccount`, `loadEditorAccounts`,
  `submitForReview`, `/me/campaigns/[id]` and the non-owned binding
  fallback of `openingBlock` (#77 / #190).
- An admin can send an explanation of incoming money as "không phải tiền
  ủng hộ" back to unmatched: "Đưa về chưa khớp" on each item of "Đã giải
  trình gần đây" on `/admin/unmatched`, with a required private reason (up to
  1000 characters), for money that turns out to be a donation whose
  contribution is not known yet. The form says that afterwards the money can
  be matched to a contribution but is never explained as "không phải tiền
  ủng hộ" again. It is not offered to finance staff, and an admin who
  organizes the campaign or made the explanation, or a transaction whose
  account binding is released, gets the reason instead of the form; a
  corrected or returned explanation offers nothing. Returned money shows again
  under "Chờ khớp" on `/admin/unmatched` and on the organizer's
  `/me/campaigns/[id]/unmatched`, with a note naming the old kind (and, on
  `/admin/unmatched` only, the admin's private reason), and is matched there
  (pick or reference code); the explain and
  returned-transfer forms are left out for it, and the correction button is
  hidden for a returned explanation. Every refusal of
  `give.return_inbound_to_unmatched` and `GIVE_EXPLANATION_RETURNED` from the
  explain and correct actions are worded. The reconciliation audit on
  `/admin/statements` now also lists corrections (#71) and returns of an
  explanation (#196).
- Guest donation tracking link across devices: a guest holding a valid status
  token on `/donations/[code]` can copy a reusable `/donations/[code]/track`
  link; opening it on another browser or device validates the token in
  constant time, sets the httpOnly `__Host-` status cookie and `303`-redirects
  to the clean `/donations/[code]` URL without personal data or `Referer`
  leakage (#50 / #186).
- Donate flow with VietQR and a guest status page (#44).
- Payment channel interface and statement-import pipeline (#16 / #61);
  statement upload, ambiguous-row queue and manual matching (#20 / #62);
  large uploads in parts and a staff page for parked inbound events
  (#73 / #76).
- Public statement page, money totals and disbursement explanations (#54);
  public evidence, donor display names and the gross headline (#58 / #67).
- Receiving accounts: bound in the editor and required before review
  (#32 / #65); explained on submit and approval (#38 / #63); payment
  details read from `give.payment_account` (#48 / #79); replacing a disabled
  account on a live campaign (#55 / #81); an admin queue for approved
  campaigns waiting for one (#64 / #75).
- Cron jobs: finalize-ended and reprocess-inbound (#22 / #59), bounded
  inbound retries and per-campaign finalize results (#60 / #70), in-app
  notices and the remind-unexplained job (#52, #22 / #66).
- Unmatched incoming money that is not a donation is explained (#49 / #69);
  disbursements and the statement queue read the database's replay flag
  (#56 / #74); guest donation creation is rate-limited (#47 / #68).
- Manual match: a clear message when the receiving account does not belong
  to the campaign's organizer, instead of the generic database error
  (#136 / #145).
- Unmatched queues: a transaction whose receiving account is not owned by
  the campaign's organizer shows why it cannot be matched instead of a match
  form; `/admin/unmatched` lists incoming money that belongs to no campaign
  (read only); the "no campaign" message names every cause (#148 / #164).
- Money a bank returned from a transfer out (a bounced payment or refund):
  finance staff link it on `/admin/unmatched` to the explained outgoing
  transaction it came from, with a private reason and evidence
  (`give.link_returned_transfer`). The row leaves the unmatched queues; the
  campaign's spent or refunded total and "đã thanh toán" drop by the returned
  amount (for a refund, the refunded total drops by the original amount since
  #195); a refunded pledge is owed a refund again and both people get a
  notice. The public statement shows both rows as a returned transfer
  ("Tiền chuyển đi bị trả lại"), with the other row's amount and day and no
  personal data (#72 / #193).
- A bank fee kept on a returned refund is the organizer's to bear, and the
  backer is owed the full refund again (owner decision). The organizer's
  `refund_owed` notice says the bank kept a fee and asks to send the full
  amount again; the backer's `refund_due` notice says they still get it in
  full. On `/me/campaigns/[id]/disbursements` an explained transfer that a
  bank returned shows what came back, the fee, and for a refund the full
  amount to send again. The public statement and its preview show the fee
  as a bank fee in "đã chi" on the returned pair, once per pair, never as
  money that reached the backer; `/admin/unmatched` shows it on each
  returned transfer and in the link message (#195).
- `/me/campaigns/[id]/disbursements`: a transfer out that finance linked as
  returned by the bank but that has no explanation is listed under its own
  "Bị ngân hàng trả lại" heading with the return day, is never offered to
  explain and does not count under this page's "Chưa giải trình"; the
  explain action refuses it. The database already links only explained
  transfers, so this is a guard (#194).
- Correcting a mistaken explanation of incoming money: on `/admin/unmatched`,
  an admin (not finance, and never the campaign's organizer, the person who
  explained it or the contributor) can correct an item of "Đã giải trình gần
  đây" with "Sửa giải trình": pick a contribution of the same campaign and
  give a required reason (`give.correct_inbound_explanation`). The money moves
  from "không phải tiền ủng hộ" to that contribution once; "đã thanh toán"
  does not move. A corrected item shows its correction and cannot be
  corrected again. The app reads a corrected transaction as matched, not
  explained, and the public statement shows it as a donation only
  (#71 / #198).
- Statement reconciliation (`/admin/statements`): finance staff can resolve
  a statement row of a dismissed upload (`event_dismissed`: a test file, a
  statement uploaded to the wrong account) as "Không phải giao dịch thật"
  with a required note, recording no bank transaction;
  `/me/statements/[batchId]` counts and badges those rows. A queued row whose
  earlier look-alike was resolved that way no longer shows or preselects it,
  and imports without the "different transaction" confirmation. Staff who
  own the account, or organize a campaign it is or was bound to for the
  row's date, see a notice instead of the forms (the database refuses them
  with `GIVE_SELF_REVIEW`, for every resolution). Every refusal of the
  resolution is worded in Vietnamese (#78 / #200, takes over #189).
- Nobody settles money to their own contribution, signed in or as a guest
  with their own email: the match list (`/admin/unmatched`,
  `/me/campaigns/[id]/unmatched`), the correction list, the refund picker
  (`/me/campaigns/[id]/disbursements`) and the returned-refund list leave out
  the viewer's own contributions. `guest_email` is read only with the
  viewer's own token and only to filter; it never reaches a page. Each of
  the four actions words the database's `GIVE_SELF_REVIEW` for its context
  (the generic text was about receiving accounts), and the organizer's
  unmatched page states the rule: their own contribution matches by
  reference code, or Give's finance staff match it (#199 / #202).
- Finance and admin staff record a campaign's transfer out as a refund to a
  chosen contribution on the new admin tab "Hoàn tiền" (`/admin/refunds`,
  campaigns with transfers out still to explain, longest waiting first, then
  `/admin/refunds/[id]`). It is the path for a refund to the organizer's own
  contribution, which the organizer cannot book since #199. Only refunds;
  the same list rules as the organizer's page (no move between the
  campaign's own accounts, transfers the bank returned shown apart and not
  offered), the organizer form's validation and evidence upload (now in
  `lib/disbursement-evidence.ts`), and a picker without the staff member's
  own contributions or those with less left to refund than the transfer.
  The role is checked with the staff member's own token first. The
  organizer's refund refusal and hint now tell them to ask Give's finance
  staff, who record it as a refund (#203 / #204).

### Platform

- Email outbox follow-ups: `apps/web/src/server/email/outbox.ts` lengthens
  `CLAIM_TIMEOUT_MS` from `10_000` ms to `15_000` ms (above PostgREST's 8 s
  `statement_timeout` plus pooler/network jitter while remaining under
  `RUN_BUDGET_MS` = 30 s) and inspects both `claimSignal.aborted` and
  `isAbortError(error)` (excluding Postgres server-side rollback `57014`) to
  emit an explicit warning that an aborted `claim_outbox` call may still have
  committed and leased rows for 5 minutes. `apps/web/src/server/email/provider.ts`
  hardens `usesProductionDatabase(env)` to inspect the JWT `ref` claim of
  `SUPABASE_SERVICE_ROLE_KEY` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in addition
  to `PRODUCTION_SUPABASE_HOSTS` / `PRODUCTION_SUPABASE_REF` (cleanly ignoring
  opaque `sb_secret_*` keys and malformed tokens), backed by `DOS/DOS.Me#1870`
  with Vitest coverage (#273 / #305).
- PO configuration update (`docs/product-owner-config.md`): sets
  `promotion_po: any` so both Antigravity PO and Claude Code PO hold equal
  Production promotion authority (requiring JOY's popup approval on concrete
  steps and rollback plan with zero competing open `main` promotion PRs),
  records JOY's 2026-11-22 Antigravity PO takeover across `line:campaigns`,
  `line:money` and `line:platform` while Claude PO is quota-limited (preserving
  `po:agy` / `po:claude` mutual exclusion), and documents the 2026-11-21 local
  DB ban (`Give#294` / `DOS/DOS.Me#1855`, running Give pgTAP and migration
  replay in GitHub CI on `DOS/DOS.Me`) (#303 / #304).
- Parallel PO configuration (CC-PO v2.18.0): `docs/product-owner-config.md`
  assigns Antigravity `Campaigns Product Owner` (`acc0`) to `line:campaigns`
  (replacing paused Qwen Code sessions), enforces `po:agy` / `po:claude`
  mutual-exclusion `po_labels`, keeps Production (`main` / `give.vn`),
  `line:money` and `line:platform` exclusively under Claude Code
  `Give Product Owner` (`promotion_po: claude`), records JOY's authorization
  for Antigravity PO to pick up unclaimed `DOS/DOS.Me` prerequisites
  `#261`–`#264`, and adds CC-PO v2.18.0 gatekeeper and context-compaction keys
  (#292 / #293).
- Email throttling hold: the SMTP transport stays on AWS SES (host, port,
  login and key from env). When SES answers 454 "Daily message quota
  exceeded" (a quota shared with DOS.Me), the email is now held instead of
  counting an attempt: the run stops, the email waits an hour and never
  ends dead, and `/admin/emails` lists held emails (`THROTTLE:` errors) with
  when each will be dropped at its maximum age. SES's per-second 454
  "Maximum sending rate exceeded" stops the run and is retried after a
  minute as an ordinary failure. Every other error keeps the normal retry
  and permanent rules. A run against a database without the hold records an
  ordinary failure instead. Retrying emails with no recorded error stay
  listed. The shared DOS Brevo account was considered and not used (design
  §2.5.1). Needs DOS/DOS.Me `give.complete_outbox(..., p_hold)` first
  (#254).
- Email outbox (M4): Give sends email through `give.outbox`, filled in the
  same transaction as the event: a donation turning `received` (a receipt to
  the guest's donation email or the donor's account, with a fresh 7-day
  tracking link for guests), pledge `payment_due`, `payment_reminder` and
  `pledge_lapsed` notices, and campaign approved, changes requested,
  suspended and ended (organizer). `/api/cron/send-outbox` (every minute)
  leases due rows, sends them through AWS SES over SMTP (DOS.Me's provider,
  `nodemailer` 10.3.1, server-only) from `Give <no-reply@give.vn>`, retries
  after 1, 5, 15, 60, 180 and 360 minutes and marks a row dead after 7
  attempts; `/admin/emails` (admins) lists dead and retrying emails and sends
  a dead one again (audited). The campaign end summary is the only
  notification email: it carries an unsubscribe link (`/email/unsubscribe`,
  one-click `List-Unsubscribe`). No images or tracking pixels. Outside
  Production a log transport mails nobody unless `EMAIL_DELIVERY=smtp`, and
  then only `EMAIL_ALLOWLIST`; in Production sending waits for the SES
  credentials, and `EMAIL_DELIVERY=log` is refused there. Delivery is at
  least once: each event queues exactly one email, but a send whose result
  was lost, or that timed out (its connection is cut off and it waits an
  hour before the next attempt), can reach the recipient twice. A daily
  `/api/cron/purge-outbox` clears old addresses and payloads and expired
  tracking tokens (#254 / #257).
- Contact: Give staff are reached at `hi@give.vn` (Give's own domain; it
  replaced the first choice, DOS.Me's `help@dos.me`), kept in one constant
  (`apps/web/src/lib/contact.ts`). The site footer shows
  "Liên hệ: hi@give.vn" under the brand line, and every
  organizer-facing message that asks the reader to contact Give (refusals,
  upload errors, account and status notices, the refund hint) names the
  address as a `mailto:` link. Staff-facing messages still point at another
  staff member (#205 / #215).
- Admin page to grant and revoke Give staff roles (#43).
- Auth: the session ends only on a dead refresh token; the refresh call is
  bounded (#51).
- Dependabot opens its PRs against `dev` (#117); dependency bumps (#109,
  #114, #116, #118).
- `tailwindcss` and `@tailwindcss/postcss` 4.3.5, moved onto `dev` from
  Dependabot's #160 and #162, which it opened against `main`; nothing
  changes on screen (#163 / #166).
- `next` 16.4.6 and `eslint` 10.14.0, packaged onto `dev` from Dependabot's
  #179 and #178; nothing changes on screen (#183 / #184).

### Database (DOS.Me)

- Followed campaigns hub and automated 48-hour closing-soon reminders: adds
  `contributions_campaign_contributor_idx` on `give.contributions`, extends
  `give.notices` `notices_kind_check` with `campaign_closing_soon`, and adds
  `authenticated`-only `give.list_my_followed_campaigns` (returning visible
  followed campaigns via `give.is_public_campaign_visible` with cover and public
  organizer handle fields, zero `organizer_id` exposure, forced `0`
  `received_amount` on non-public pre-launch teasers, public raised-math parity
  and `has_supported` across net-of-refunds donations, active/paid pledges and
  active monthly plans) and `service_role`-only `give.remind_closing_campaigns`
  (inserting in-app `campaign_closing_soon` notices into `give.notices` only —
  never `give.outbox` — in `c.ends_at ASC, c.id ASC, u.id ASC` `LIMIT 10000`
  batches with `FOR KEY SHARE OF u SKIP LOCKED` and `notices_dedupe_key`
  deduplication for un-supporting active followers of live campaigns ending
  within 48 hours with `payments_stopped_at IS NULL`), with 43 pgTAP
  assertions (#337 / DOS/DOS.Me#1908, on Beta). Migration
  `20261204110000_give_following_and_closing_reminders`.
- Moderated donor wishes wall and heart reactions: adds message-moderation
  columns on `give.contributions`, `give.contribution_hearts` and
  `give.contribution_message_reports` with zero-PII RLS and `SECURITY DEFINER`
  RPCs (`list_campaign_wishes`, `toggle_contribution_heart`,
  `report_contribution_message`, `list_hidden_campaign_wishes`,
  `moderate_contribution_message` and `list_reported_contribution_messages`)
  enforcing owner/editor/staff boundaries, self-review guards and audit logging,
  with 93 pgTAP assertions (#320 / DOS/DOS.Me#1888, on Beta). Migration
  `20261202140000_give_donor_wishes_and_hearts`.
- Peer-to-peer campaign ambassadors and `?ref=` attribution: adds
  `give.campaign_ambassadors` (immutable opaque 8–12-char `ref_code`), fail-open
  referral attribution on contributions, and zero-PII `SECURITY DEFINER` RPCs
  (`public_ambassador_ref`, `campaign_ambassador_leaderboard`,
  `get_my_campaign_ambassador`, `list_my_ambassador_links` and
  `upsert_my_campaign_ambassador`) backed by net matched ledger totals, with 98
  pgTAP assertions (#319 / DOS/DOS.Me#1887, on Beta). Migration
  `20261202130000_give_campaign_ambassadors`.
- Discovery 2.0 filters and statement freshness: extends
  `give.discover_campaigns` with `ending_soon` (live within 7 days),
  `almost_funded` (live `60%`–`<100%` honest raised math excluding `other_in`)
  and anti-spoofing `recently_audited` (ordered by verified bank statement
  import timestamps), and adds `give.public_campaign_statement_freshness`
  (public campaigns only), with 40 pgTAP assertions (#318 / DOS/DOS.Me#1886, on
  Beta). Migration `20261202120000_give_discovery_v2_filters`.
- Early Bird reward tiers for `back` campaigns: adds `is_early_bird` and
  `available_until` to `give.reward_tiers` and `give.public_reward_tiers` with
  campaign-window date checks (`GIVE_REWARD_TIER_DATES_INVALID`), atomic
  `now() >= available_until` expiry enforcement (`GIVE_REWARD_EXPIRED`) on new
  pledges and tier switches, and full post-expiry validity for existing pledged
  claims, with 65 pgTAP assertions (#317 / DOS/DOS.Me#1885, on Beta). Migration
  `20261202110000_give_early_bird_reward_tiers`.
- Structured campaign FAQs and duplicate campaign draft: adds
  `give.campaign_faqs` (25-item cap, public/pre-launch read RLS) and
  `SECURITY DEFINER` RPCs (`upsert_campaign_faq`, `delete_campaign_faq`,
  `reorder_campaign_faqs` for owners and accepted co-organizer editors in
  editable statuses; owner-only `duplicate_campaign_draft` cloning safe content
  fields into a fresh draft while refusing editors and `suspended` campaigns),
  with 89 pgTAP assertions (#316 / DOS/DOS.Me#1882, on Beta). Migration
  `20261201160000_give_campaign_faqs_and_duplicate_draft`.
- Campaign and handle-only organizer follows, pre-launch teasers and donor
  impact summary: adds `give.campaign_follows` (caller-scoped RLS) and
  `give.organizer_follows` (zero direct grants; handle-only RPCs
  `organizer_follower_count_by_handle`, `is_following_organizer_by_handle`,
  `follow_organizer_by_handle`, `unfollow_organizer_by_handle` and
  `list_my_followed_organizers`), `campaigns.prelaunch_public` and
  `give.set_campaign_prelaunch_public`, `campaign_launched`,
  `campaign_update_posted` and `organizer_campaign_launched` in-app notices, and
  `give.my_donor_impact_summary`, with 98 pgTAP assertions (#315 /
  DOS/DOS.Me#1880, on Beta). Migration
  `20261201120000_give_follows_prelaunch_and_donor_impact`.
- Transparency summary, milestone-linked disbursement evidence and closing
  impact reports: adds `milestone_id` on disbursements with
  `give.set_disbursement_milestone` (owner-only, non-refund, same-campaign
  milestone), `give.campaign_transparency_summary` (fail-closed for non-public
  campaigns, zero PII, per-milestone rollups), and `give.campaign_impact_reports`
  with `give.upsert_campaign_impact_report` (owner and accepted co-organizer
  editor on `closed`, `succeeded` and `settling` campaigns), with 79 pgTAP
  assertions (#314 / DOS/DOS.Me#1881, on Beta). Migration
  `20261201110000_give_transparency_summary_and_impact_reports`.
- Back-campaign receiving-account swap and `payment_due` pledge notices:
  extends `give.request_account_swap`, `give.decide_account_swap`,
  `give.account_has_swapped_history` and `give.record_bank_transaction`
  post-swap outflow cutoff to `back` campaigns (`live`, `suspended`,
  `changes_requested` with recorded transactions, and `succeeded` when
  `give.campaign_has_payments_due(id)` is true), preserving `#264` owner-only
  money boundaries, `#82` / `#119` lock order and self-review guards; adds
  in-app notice kind `payment_account_changed` and transactional outbox kind
  `pledge_account_swapped` (14-day max age, masked account details only,
  `give.claim_outbox` `account_superseded` / 90-day `payment_requests_stopped`
  hold / `not_due` / live `pledge_notice_payload` refresh), with 66 pgTAP
  assertions (#92 / DOS/DOS.Me#1873, on Beta). Migration
  `20261130140000_give_back_campaign_account_swap`.
- Monthly plan donor swap notifications: adds notification outbox kind
  `plan_account_swapped` (14-day max age, subject to `give.email_suppressions`),
  `give.outbox_on_account_swap` trigger enqueueing one masked, zero-PII row
  per active `give.donation_plans` donor on approved account swaps
  (`idempotency_key = 'plan_account_swapped:<swap_request_id>:<plan_id>'`),
  and `give.claim_outbox` send-time re-checks (`plan_not_active`,
  `account_superseded`, `unsubscribed`, `no_recipient`, `expired`) minting a
  fresh 60-day one-use stop token in `give.plan_stop_tokens`, with 53 pgTAP
  assertions (#291 / DOS/DOS.Me#1871, on Beta). Migration
  `20261130130000_give_plan_account_swap_notice`.
- Atomic expected-status guard and pre-launch recovery queue: adds
  backwards-compatible `p_expected_status text DEFAULT NULL` to
  `give.transition_campaign` (raising `GIVE_CAMPAIGN_STATUS_CHANGED`, SQLSTATE
  `40001`, checked after authorization and before idempotent replay while
  preserving `#82` / `#120` staff-role lock order), allows non-owner
  `moderator`/`admin` `suspended -> changes_requested` recovery for never-live
  campaigns with `starts_at > now()` and zero contributions (preserving `#55`
  money-history immutability and `#264` owner-only boundaries), and adds
  `give.campaigns_needing_recovery()` (disjoint from
  `campaigns_waiting_for_account`, listing `approved_past_end` and
  `suspended_before_start`), with 62 pgTAP assertions (#77 / DOS/DOS.Me#1872,
  on Beta). Migration `20261130120000_give_campaign_sendback_and_suspended_recovery`.
- Email outbox follow-ups: adds partial index `give.outbox_purge_settled_idx`,
  `give.contribution_access_tokens_expires_idx` and `FOR UPDATE SKIP LOCKED`
  batching in `give.purge_outbox`, restricts `give.claim_outbox`
  `to_email_hash` writes to `category = 'notification'` while clearing
  deleted-account and legacy transactional hashes on purge, protects active
  in-flight sends (`status = 'sending' AND locked_until > now()`) from purge
  step 1, caps `pledge_payment_due` / `pledge_payment_reminder` holds under
  `payments_stopped_at` at 90 days (`skipped`/`expired`), and recomputes
  `pledge_payment_reminder` `payload->'day'` on claim from
  `outcome_at + payments_stopped_total`, with 31 pgTAP assertions (#273 /
  DOS/DOS.Me#1870, on Beta). Migration `20261130110000_give_outbox_followups`.
- Co-organizers and single-use invites: `give.campaign_members` (editors only,
  blocking owner self-membership) and `give.campaign_member_invites` (32-byte
  SHA-256 token hashes only, zero direct table grants), 9 `SECURITY DEFINER`
  RPCs (`create_campaign_member_invite`, `revoke_campaign_member_invite`,
  `preview_campaign_member_invite`, `accept_campaign_member_invite`,
  `remove_campaign_member`, `list_campaign_members`,
  `list_campaign_member_invites`, `my_campaign_roles`, `campaign_public_team`),
  editor RLS helpers and concurrent-removal lock triggers
  (`campaigns_check_editor_on_update`, `campaign_children_lock_campaign`,
  `campaign_children_verify_insert_auth`), while keeping all money, receiving
  accounts, statements, refunds, fulfillment, monthly plans, draft deletion,
  `transition_campaign` and team management strictly owner-only, with 172 pgTAP
  assertions (#264 / DOS/DOS.Me#1856, on Beta). Migration
  `20261129170000_give_campaign_members`.
- Organizer public profile handle and bio: adds `handle` (unique, 3–40-char
  lowercase slug with reserved-word check) and `bio` (`<= 500` chars) to
  `give.organizers` with authenticated column grants and unchanged
  `organizers_reset_verification` so editing `handle`/`bio` preserves
  `verification_status`; extends `give.public_organizer` and
  `give.public_campaign_organizers` with `handle` and adds
  `give.public_organizer_profile` (joining active non-deleted DOS ID avatar)
  and `give.list_organizer_public_campaigns` (public campaigns only), with 57
  pgTAP assertions (#261 / DOS/DOS.Me#1851, on Beta). Migration
  `20261129160000_give_organizer_public_profile`.
- Campaign comments and comment reporting: `give.campaign_comments` (plain-text
  1–2000 chars, composite FK enforcing one-level replies within the same
  campaign) and `give.comment_reports` (6 reason codes, 1 open report per
  reporter/comment, 20/24h limit), privacy-safe RLS omitting raw user IDs and
  withholding replies under hidden parents from non-moderators, and 10
  `SECURITY DEFINER` RPCs (`list_campaign_comments`, `create_campaign_comment`,
  `edit_campaign_comment`, `delete_campaign_comment`, `hide_campaign_comment`,
  `report_campaign_comment`, `moderate_campaign_comment`,
  `resolve_comment_report`, `list_comment_reports`,
  `list_comment_moderation_history`) with rate limiting, self-review guards and
  `give.audit_log` entries, with 171 pgTAP assertions (#262 / DOS/DOS.Me#1853,
  on Beta). Migration `20261129150000_give_campaign_comments`.
- Privacy-safe daily campaign analytics: zero-PII `give.campaign_daily_analytics`
  counters keyed by `(campaign_id, metric_date, event_type, referrer_bucket)`,
  `give.normalize_referrer_bucket` (5 fixed buckets with anti-spoofing checks),
  service-role `give.record_campaign_event` (public campaigns only) and
  authenticated organizer/staff `give.get_campaign_analytics` (zero-filled
  daily series, referrer breakdown and ledger-derived conversion/contributions
  with cross-day split-payment deduplication), with 99 pgTAP assertions
  (#263 / DOS/DOS.Me#1852, on Beta). Migration
  `20261129120000_give_campaign_analytics`.
- Monthly donation plans A: `give.donation_plans`, `give.plan_stop_tokens`,
  `campaigns.allow_monthly` (needs `ends_at`), plan donations as ordinary
  contributions (`plan_id`, `plan_period`, one per month), RPCs
  `set_campaign_monthly`, `create_donation_plan`, `update_donation_plan`,
  `cancel_donation_plan`, `plan_stop_token_status`,
  `cancel_donation_plan_by_token`, `issue_plan_donations`,
  `expire_plan_donations`, `plan_end_notices`, `plan_followups`,
  `campaign_plan_supporters`; plans end on close, cancel, turn-off, the end
  date and account deletion; `plan_reminder`, `plan_followup` and
  `plan_ended` emails through the outbox, re-checked at send time, with
  `claim_outbox` minting the stop token (#275 / DOS/DOS.Me#1824).
- Email outbox: `give.outbox` (unique idempotency key, lease, attempts,
  backoff, dead), `give.email_suppressions`, `give.contribution_access_tokens`;
  enqueue triggers on `contributions`, `notices` and `campaign_status_events`;
  `give.claim_outbox` (re-checks each row: a receipt whose donation is no
  longer received, a payment request no longer due and rows past their
  kind's maximum age are skipped; payment requests wait while a campaign's
  requests are stopped; records the address it sends to),
  `give.complete_outbox` (an outcome-unknown timeout waits at least an hour),
  `give.release_outbox`, `give.retry_outbox` (admin, audited, not past the
  maximum age), `give.unsubscribe_email` (suppresses the address the email
  went to; suppressions are stored as SHA-256), `give.purge_outbox`
  (retention). Only the triggers enqueue, validating rows instead of
  catching errors; `recipient_user_id` has no foreign key to `auth.users`.
  RLS on, service role only (#254 / DOS/DOS.Me#1782). Migration
  `20261123090000_give_email_outbox`.
- Finance can read why a bank transaction was refused:
  `give.bank_transaction_refusal_reasons(uuid[])`, finance and admin only,
  returns the `bank_transaction.account_owner_mismatch` and
  `bank_transaction.after_close` audit entries of the given transactions with
  their campaign and binding; every other `give.audit_log` entry stays
  admin-only (#138 / DOS/DOS.Me#1757). Migration
  `20261121160000_give_bank_transaction_refusal_reasons`.
- Staff lock on the owner-or-staff RPC paths: a role change and the
  owner-or-staff actions no longer race (#120 / DOS/DOS.Me#1652). Migration
  `20261112060000_give_owner_or_staff_role_revoke_lock`.
- Reconciliation checks the account owner: an inbound or outbound bank
  transaction is not attributed to, or matched on, a campaign whose organizer
  does not own the receiving account (#119 / DOS/DOS.Me#1662). Migration
  `20261112090000_give_reconciliation_account_owner`.
- Returned transfers: `give.returned_transfers`, `give.link_returned_transfer`
  and three `give.public_statement` columns (`return_of`, `returned_by`,
  `returned_at`) (#72 / DOS/DOS.Me#1680, on Beta). Migration
  `20261115150000_give_returned_transfers`. The Give app's #72 change reads
  them, so it needs this migration on Production before it is released.
- Bank fee on a returned refund: a linked refund is reversed in full and the
  fee is booked as spent; `give.public_statement` gains `return_bank_fee`
  (#195 / DOS/DOS.Me#1683, on Beta). Migration
  `20261115170000_give_returned_refund_bank_fee`. The Give app's #195 change
  reads the column, so it needs this migration on Production before it is
  released.
- Corrections of explanations: `give.inbound_explanation_corrections`,
  `give.correct_inbound_explanation`, and `give.public_statement` hides the
  kind of a corrected explanation (#71 / DOS/DOS.Me#1682, on Beta). Migration
  `20261116090000_give_correct_inbound_explanation`. The Give app's #71
  change reads the new table, so it needs this migration on Production
  before it is released.
- Statement-row `not_a_transaction` resolution:
  `give.resolve_statement_import_row` accepts `not_a_transaction` for
  `event_dismissed` rows that no active duplicate stands for, writes the
  audit row without a bank transaction, and refuses every resolution by
  the account's owner or the organizer of a campaign bound to it for the
  row's date (`GIVE_SELF_REVIEW`); staging never pairs a new row with a
  voided one, and a voided row no longer keeps `give.release_account_binding`
  waiting (#78 / DOS/DOS.Me#1684, on Beta). Migration
  `20261116120000_give_statement_row_not_a_transaction`. The Give app's #78
  change calls it, so it needs this migration on Production before it is
  released.
- Own guest contributions in the self-review rule: `give.is_own_contribution`
  (signed in, or a guest email equal to the actor's auth email after trim and
  lowercase), checked by `give.correct_inbound_explanation`,
  `give.match_transaction` (manual), `give.record_disbursement` (refund) and
  `give.link_returned_transfer` (returned refund) with `GIVE_SELF_REVIEW`; the
  last three also newly refuse the actor's own signed-in contribution
  (#199 / DOS/DOS.Me#1687, on Beta). Migration
  `20261116150000_give_self_review_guest_contribution`.
- Returning a mistaken explanation to unmatched:
  `give.inbound_explanation_returns` and `give.return_inbound_to_unmatched`
  (admin only, `GIVE_SELF_REVIEW` for the organizer and the explainer, once per
  transaction, refused once corrected or on a released binding). The money
  moves from `other_in` back to `unmatched_in`, totals unchanged; afterwards it
  is matched, never explained, corrected or linked as a returned transfer
  again (#196 / DOS/DOS.Me#1692, on Beta). Migration
  `20261117090000_give_return_inbound_to_unmatched`.
- Campaign reports and moderator queue: `give.campaign_reports` (RLS for
  moderator/admin with column grants omitting `reporter_id` and `handled_by`),
  `give.report_campaign` (20-per-24h serialized limit, idempotent while
  unresolved), `give.moderate_campaign_reports` (`dismiss`, `ask_organizer`,
  `suspend` mirroring `give.transition_campaign`, and `stop_payment_requests`),
  and the `moderator_inquiry` notice kind (#207 / DOS/DOS.Me#1722, on Beta).
  Migration `20261120090000_give_campaign_reports`.

### On Production (database only)

Promoted to DOS.Me `main` on 2026-11-13 with JOY's approval, by the selective
promotion DOS/DOS.Me#1666 (merge commit `dcd67080`; runbook
`docs/superpowers/runbooks/give-promotion-2026-11.md` in DOS/DOS.Me):
`20261111120000` (#106), `20261111173000` (#107), `20261112060000` (#120) and
`20261112090000` (#119). Function definitions only; the Give app itself still
has no Production deploy. Behaviour to know:

- Deleting an admin account during a role change fails fast with
  `GIVE_ACCOUNT_DELETION_BUSY`; retry it.
- A rare owner-moderator cancel race fails closed.
- A bank transaction on an account the campaign's organizer does not own is
  recorded unattributed, and a manual match on it is refused with
  `GIVE_ACCOUNT_OWNER_MISMATCH` (#119; follow-ups #137, #138).

### On Production (2026-11-17)

Promoted with JOY's approval. Database first: the selective promotion
DOS/DOS.Me#1742 (merge commit `d6732a30`) applied `20261115120000` (#84),
`20261115150000` (#72), `20261115170000` (#195), `20261116090000` (#71),
`20261116120000` (#78), `20261116150000` (#199), `20261117090000` (#196) and
`20261120090000` (#207), plus the CI fix of #174. Then Give `main` took `dev`
through #224 (merge commit `84e42a23`), which deploys give.vn on Vercel, and
later that day merged `dev` through #227 (merge commit `35916606`), deploying
the #225 promotion record and `hi@give.vn` contact updates (#205 / #226). The
test-only #135 and #144 changes reached DOS.Me `main` earlier (#155,
DOS/DOS.Me#1673).

### On Production (2026-11-18)

Promoted with JOY's approval. Database first: the selective promotion
DOS/DOS.Me#1769 (merge commit `a4c18cf5`) applied `20261121160000` (#138,
`give.bank_transaction_refusal_reasons`). Then Give `main` merged `dev` through
#238 (merge commit `51dfd645`), deploying refusal reasons on `/admin/unmatched`
(#138 / #230), the Techcombank Business statement parser `tcb-business`
(#17 / #231), home and campaign OpenGraph/canonical metadata (#232 / #236,
#233 / #237), and campaign report/UI test follow-ups (#228 / #229, #234 / #235).

### On Production (2026-11-19)

Promoted with JOY's approval. Database first: the selective promotion
DOS/DOS.Me#1779 (merge commit `dacc8b3a`) applied `20261122090000`
(`give_statement_import_followups`), `20261122100000`
(`give_statement_review_followups`) and `20261122120000`
(`give_statement_restore_token`) (#57). Then Give `main` merged `dev` through
#249 (merge commit `035ceaeb`), deploying statement import follow-ups and
finance review/trust-restore UI (#57 / #243, #245, #246), Tingee M2 channel
research (#239), and discovery, fulfillment and admin queue fixes (#240 / #247,
#241 / #244, #242 / #248).

### On Production (2026-11-22)

Promoted with JOY's approval in two waves:

- **Wave 1:** Database via DOS/DOS.Me#1869 (merge commit `1de1b0b4`) applied
  `20261129120000` (#263 analytics), `20261129150000` (#262 comments),
  `20261129160000` (#261 organizer public profiles), `20261129170000` (#264
  co-organizers/invites), and monotonic late-apply
  `20261129180000_give_outbox_and_donation_plans_late_apply` (consolidating
  `20261123090000` #254, `20261124090000` #254 hold, and `20261125120000` #275
  monthly plans A because `main` already carried `20261127130000`). Then Give
  `main` merged `dev` through #301 (merge commit `d2df5d88`), deploying
  Wave 1 campaigns features (#250–#253 / #295–#298, #299 / #300, #258–#260 /
  #265–#267, #268–#270 / #271–#272, #274, #281–#283 / #284–#286, #287 / #288),
  the email outbox (#254 / #257, #279; live sending still waits on AWS SES
  production access), monthly plans A (#255 / #256 design, #275 / #276 / #290),
  the `read-excel-file` bump (#289), and PO/agent docs updates (#280,
  #292 / #293, #294).
- **Wave 2:** Database via DOS/DOS.Me#1876 (merge commit `2cc2bb29`) applied
  `20261130110000` (#273 email outbox follow-ups), `20261130120000` (#77
  send-back race guard & pre-launch recovery), `20261130130000` (#291
  `plan_account_swapped` notice), and `20261130140000` (#92 `back` campaign
  account swaps & `payment_due` notices). Then Give `main` merged `dev` through
  #312 (merge commit `9493c5ea`), deploying Wave 2 (#273 / #305, #77 / #306,
  #291 / #307, #308 / #309, #92 / #310, #303 / #304, and #311).

### On Production (2026-11-23)

Promoted with JOY's approval in two releases:

- **Give v2 (Sprint 5):** Database via DOS/DOS.Me#1890 (merge commit `66da2c4a`)
  applied the consolidated monotonic late-apply migration
  `20261202150000_give_sprint5_consolidated_late_apply` (consolidating
  `20261201110000` #314, `20261201120000` #315, `20261201160000` #316,
  `20261202110000` #317, `20261202120000` #318, `20261202130000` #319, and
  `20261202140000` #320 in one atomic transaction because `main` already
  carried `20261202100000`). Then Give `main` merged `dev` through #330 (merge
  commit `7eb13347`), deploying Give v2 (#313–#320 / #321–#329).
- **Give v2.1 polish:** Give `main` merged `dev` through #333 (merge commit
  `55f4b609`), deploying #331 / #332 (`16a8357`, Sprint 5 P3 fixes, `/me`
  ambassador leaderboard visibility toggle, and `README.md` Production sync)
  with no new database migrations.

### On Production (2026-12-02)

Promoted with JOY's approval:

- **Give v3 (`#334`–`#338`):** Database via DOS/DOS.Me#2127 (merge commit
  `1b5a8445`) applied the monotonic late-apply migration
  `20261218100000_give_following_and_closing_reminders_late_apply` (`#337`,
  originally `20261204110000` in DOS/DOS.Me#1908). Then Give `main` merged `dev`
  through #352 (merge commit `d550b5bd`), deploying dynamic SEO (`#334` / #341),
  clickjacking-safe `/embed/[slug]` widget (`#335` / #342), formula-safe
  statement CSV export & print-friendly PDF view (`#336` / #340), `/start`
  Vietnamese campaign templates (`#338` / #343), `/me/following` hub & 48h
  closing-soon reminder cron (`#337` / #344), and v3 docs sync (#345, #346).

### On Production (2026-12-07)

Promoted with JOY's approval:

- **Give v4 (`#339`, `#353`, `#356`–`#360`, `#94` Step 1, `#167`):** Database
  via DOS/DOS.Me#2259 (merge commit `da8fadd4`) applied
  `20261228120000_give_backer_surveys` (`#339`, DOS/DOS.Me#2252) and
  `20261228130000_give_tombstone_deletion_trigger` (`#94` Step 1,
  DOS/DOS.Me#2255). Then Give `main` merged `dev` through #369 (merge commit
  `f806de56`), deploying post-funding backer surveys & owner-only
  fulfillment+survey CSV export (`#339` / #365), multi-photo campaign gallery
  (`#356` / #362), quick-pick VND amounts & live formatting (`#357` / #361,
  #367), public statement filter & search (`#358` / #364), Organizer
  Transparency Scorecard (`#359` / #363), pre-submission readiness checklist &
  live Markdown preview (`#360` / #366), Give v3 review follow-ups (`#353` /
  #354), Dependabot TypeScript ignore & updates (`#167` / #355, #347–#351), and
  Give v4 release docs (#368).

- **Give v5 (`#376`–`#380`, `#372`):** Database via DOS/DOS.Me#2273 (merge
  commit `a70a30dc`) selectively promoted
  `20261230120000_give_backers_only_updates` (`#377`, DOS/DOS.Me#2271). Then
  Give `main` merged `dev` through #387 (merge commit `6b426af2`), deploying
  Public Transparency Charter & Live Platform Ledger (`/transparency`, `#376` /
  #383), supporters-only campaign updates & shareable `#cap-nhat-<id>`
  permalinks (`#377` / #385), Organizer Action Center & live campaign health on
  `/me/campaigns` (`#378` / #384), donor contribution filters, personal CSV
  export & printable summary on `/me/contributions` (`#379` / #381), admin
  operations triage strip & role-scoped live pending queue badges across
  `/admin` (`#380` / #382), Dependabot Node 24 LTS maintenance (`#372` / #375,
  #370, #371, #373, #374), and Give v5 release docs (#386).

### On Production (2026-12-08)

Promoted with JOY's approval:

- **Give v6 (`#393`–`#397`, 100% App-only release):** Give `main` merged `dev`
  through #404 (merge commit `2369dc90`, zero new database migrations),
  deploying the disbursement breakdown chart & milestone allocation on
  `/campaigns/[slug]/statement` (`#393` / #399), related live campaigns & donor
  retention discovery on `/campaigns/[slug]` (`#394` / #398), printable verified
  reconciliation receipt on `/donations/[code]` (`#395` / #400), dynamic Open
  Graph preview cards for `/`, `/transparency`, and `/u/[handle]` with exact
  `proxy.ts` CDN cache exemption (`#396` / #401), smart notifications inbox on
  `/me/notices` (`#397` / #402), dependency/security maintenance (#388–#392), and
  Give v6 release docs (#403).
- **Give v7 (`#405`–`#409`, 100% App-only release):** Give `main` merged `dev`
  through #416 (merge commit `de95508b`, zero new database migrations),
  deploying the public Verified Organizers Directory on `/organizers` (`#405` /
  #411), printable verified backer pledge receipt & thank-you card on
  `/me/pledges/[code]` (`#406` / #413), organizer disbursement workbench with
  health strip, gap filters & owner-only zero-PII audit CSV on
  `/me/campaigns/[id]/disbursements` & `/export` (`#407` / #414), Following Hub
  2.0 with live updates stream, impact badges & status filters on
  `/me/following` (`#408` / #410), Organizer Analytics 2.0 with goal-pacing
  forecast, opt-in ambassador impact & owner-only CSV export on
  `/me/campaigns/[id]?tab=analytics` & `/analytics/export` (`#409` / #412), and
  Give v7 release docs (#415).

- **Give v8 (`#417`–`#421`, 100% App-only release):** Give `main` merged `dev`
  through #428 (merge commit `9301debe`, zero new database migrations),
  deploying the printable Decree 93/2021 Campaign Transparency & Closing Dossier
  on `/campaigns/[slug]/report` (`#417` / #424), embeddable Verified Organizer
  Transparency Widget on `/embed/u/[handle]` & copyable disclosure on
  `/u/[handle]` (`#418` / #423), Organizer Unmatched Reconciliation Workbench
  2.0 & owner-only zero-PII audit CSV on `/me/campaigns/[id]/unmatched` &
  `/export` (`#419` / #422), Backer Fulfillment Command Center 2.0 & printable
  A4 packing slips on `/me/campaigns/[id]/fulfillment` & `/packing-slips`
  (`#420` / #425), Admin Unified Audit Log Explorer & compliance CSV export on
  `/admin/audit` & `/export` (`#421` / #426), and Give v8 release docs (#427).

### On Production (2026-12-09)

Promoted with JOY's approval:

- **Give v9 (`#429`–`#433`, 100% App-only release):** Give `main` merged `dev`
  through #440 (merge commit `b6967310`, zero new database migrations),
  deploying the Public Open Transparency Data Portal & Downloadable Platform
  Ledger on `/transparency`, `/transparency/export`, and
  `/transparency/ledger.json` (`#429` / #435), Printable A4/A5 Offline
  Fundraising Poster & Ambassador Standee on `/campaigns/[slug]/poster` (`#430`
  / #434), Organizer Bank Statement Import Hub 2.0, Batch Row Inspector &
  Zero-PII Audit CSV on `/me/statements`, `/me/statements/[batchId]`, and
  `/export` (`#431` / #438), Printable A4 Annual Personal Giving & Impact
  Dossier on `/me/contributions/report` (`#432` / #436), Organizer Campaign
  Supporters & Pledges Roster + Zero-PII Reconciliation CSV on
  `/me/campaigns/[id]/supporters` & `/export` (`#433` / #437), and Give v9
  release docs (#439).
- **Give v10 (`#441`–`#445`, 100% App-only release):** Give `main` merged `dev`
  through #452 (merge commit `edb258bb`, zero new database migrations, verified
  live on `https://give.vn`), deploying the Verified Organizer Transparency
  Portfolio Dossier & Public Ledger CSV on `/u/[handle]/report` &
  `/u/[handle]/ledger.csv` (`#441` / #450), Public Cause & Category SEO Hubs on
  `/categories` & `/categories/[slug]` (`#442` / #449), Peer-to-Peer Ambassador
  Hub, Growth Kit & Printable A4 Impact Certificate on `/me/ambassadors`,
  `/me/ambassadors/certificate`, and `/me/ambassadors/export` (`#443` / #446),
  Donor Monthly Recurring Giving Hub, 30-Day Reminder Schedule & Plan Ledger CSV
  on `/me/plans` & `/me/plans/export` (`#444` / #447), Admin Finance Decree 93
  Compliance & Financial Risk Radar on `/admin/compliance` &
  `/admin/compliance/export` (`#445` / #448), and Give v10 release docs (#451).
- **Give v11 (`#453`–`#457`, 100% App-only release):** Give `main` merged `dev`
  through #464 (merge commit `1ed81816`, zero new database migrations, verified
  live on `https://give.vn`), deploying the Backer Reward Fulfillment Command
  Center & Backing Portfolio Hub on `/me/pledges` & `/me/pledges/export`
  (`#453` / #459), Organizer Multi-Bank Receiving Accounts & Lifecycle
  Verification Workbench on `/me/accounts` & `/me/accounts/export` (`#454` /
  #460), Admin Central Financial Reconciliation & Unmatched Clearing Workbench
  2.0 on `/admin/unmatched` & `/admin/unmatched/export` (`#455` / #462), Admin
  Disbursement Evidence & Personal Data Protection Moderation Command Center on
  `/admin/evidence` & `/admin/evidence/export` (`#456` / #458), Public Campaign
  Journey, Milestone Roadmap & Updates Hub on `/campaigns/[slug]/updates`
  (`#457` / #461), and Give v11 release docs (#463).
- **Give v12 (`#465`–`#469`, 100% App-only release):** Give `main` merged `dev`
  through #476 (merge commit `03a44a11`, zero new database migrations, verified
  live on `https://give.vn`), deploying Admin Refund Lifecycle & Unexplained
  Outgoing Command Center 2.0 on `/admin/refunds` & `/admin/refunds/export`
  (`#465` / #470), Admin Receiving-Account Verification & Governance Workbench
  2.0 on `/admin/accounts` & `/admin/accounts/export` (`#466` / #472), Admin
  Inbound Bank Feeds & Transactional Email Deliverability Health Monitor 2.0 on
  `/admin/emails`, `/admin/emails/export`, `/admin/inbound`, &
  `/admin/inbound/export` (`#467` / #474), Admin Payment Requests & Fraud-Stop
  Governance Workbench 2.0 on `/admin/payment-requests` &
  `/admin/payment-requests/export` (`#468` / #471), Supporter Notification
  Command Center & Action Digest 2.0 on `/me/notices` & `/me/notices/export`
  (`#469` / #473), and Give v12 release docs (#475).

### On Production (2026-12-10)

Promoted with JOY's approval:

- **Give v16 (`#511`–`#513`, 100% App-only release):** Give `main` merged `dev`
  through #518 (merge commit `d69ec082`, zero new database migrations, verified
  live on `https://give.vn`), deploying Zero-DB Partner Pilot Inquiry Engine &
  `PilotInquiryForm` (`#511` / #515), interactive `SponsorMatchCalculator`,
  `OrganizerFeeComparison`, and `PartnerFaqAccordion` (`#512` / #514),
  `/for-sponsors` & `/for-organizers` Vietnamese landing pages, Home/Footer
  partner links & `sitemap.ts` registration (`#513` / #516), and docs sync
  (#517).

- **Give v15 (`#496`–`#498`, `#503`–`#505`, 100% App-only release):** Give
  `main` merged `dev` through #510 (merge commit `6de44d9e`, zero new database
  migrations, verified live on `https://give.vn`), deploying Modern Web Platform
  & `shadcn/ui` Core Foundation Wave 1 (`#496` / #499, `#497` / #500, `#498` /
  #501) and Wave 2 (`#503` / #508, `#504` / #507, `#505` / #506), plus docs sync
  (#502, #509).

- **Give v14 (`#489`–`#491`, Corporate Sponsor Matching 1:1 MVP):** Database
  via DOS/DOS.Me#2415 (migration
  `20270103100000_give_corporate_sponsor_matching.sql`) applied
  `give.campaign_sponsor_matches`, `'sponsor_match'` inbound explanation kind,
  and reconciliation RPCs with 75 pgTAP tests. Then Give `main` merged `dev`
  via DOS/Give#495 (merge commit `716c022f`, verified live on `https://give.vn`),
  deploying Public Corporate Sponsor Matching 1:1 Card, interactive impact
  calculator, Decree 93 Section 2.1 disclosure, and `'sponsor_match'` statement
  label (`#490` / #492), and Admin Corporate Sponsor Matching & Bank Statement
  Reconciliation Workbench with strict `FINANCE_ROLES` RBAC, four-eyes guard,
  and 6 private/noindex CSV headers (`#491` / #493).

- **Give v13 (`#477`–`#481`, 100% App-only release):** Give `main` merged `dev`
  through #488 (merge commit `30869166`, zero new database migrations, verified
  live on `https://give.vn`), deploying Organizer Campaign Portfolio Command
  Center 2.0 on `/me/campaigns` & `/me/campaigns/export` (`#477` / #486),
  Supporter Followed Organizers & Campaign Watchlist Command Center 2.0 on
  `/me/following` & `/me/following/export` (`#478` / #485), Admin Account-Swap &
  Own-Transfer Governance Workbench 2.0 on `/admin/account-swaps`,
  `/admin/account-swaps/export`, `/admin/own-transfers`, &
  `/admin/own-transfers/export` (`#479` / #484), Admin Trust & Safety Campaign
  Reports Moderation Workbench 2.0 on `/admin/reports` & `/admin/reports/export`
  (`#480` / #483), Admin Staff RBAC Directory & Role-Audit Governance Workbench
  2.0 on `/admin/roles` & `/admin/roles/export` (`#481` / #482), and Give v13
  release docs (#487).

### On Production (2026-12-11)

Promoted with JOY's approval:

- **Give v19 (`#535`–`#537`, 100% App-only release):** Give `main` merged `dev`
  through #542 (merge commit `a898229e`, zero new database migrations, verified
  live on `https://give.vn`), deploying sticky-safe viewport overflow & header
  alignment fix (`#535` / #538), rich 6-project Vietnamese sample showcase 0-DB
  fallback on `/`, `/chien-dich`, and multi-project `/trai-nghiem` with built-in
  semantic-token SVG covers and strict non-transfer safety (`#536` / #539), full
  Vietnamese public URL slugs with 25 ordered HTTP 301 redirects in
  `next.config.ts`, synced `proxy.ts`, and canonical `sitemap.ts` (`#537` /
  #540), and release docs sync (#541).

- **Give v18 (`#527`–`#529`, 100% App-only release):** Give `main` merged `dev`
  through #534 (merge commit `73782139`, zero new database migrations, verified
  live on `https://give.vn`), deploying 4 new production Vietnamese bank
  statement parsers (MB Bank `970422`, Vietcombank `970436`, BIDV `970418`, ACB
  `970416`) alongside Techcombank (`#527` / #530), 100% browser-local
  privacy-first Statement Reconciliation Checker (`#528` / #531), dynamic OG
  card, exact `proxy.ts` CDN exemption, cross-links & `sitemap.ts` (`#529` /
  #532), and release docs sync (#533).

- **Give v17 (`#519`–`#521`, 100% App-only release):** Give `main` merged `dev`
  through #526 (merge commit `31204d0c`, zero new database migrations, verified
  live on `https://give.vn`), deploying Dynamic 1200x630 OpenGraph PNG cards for
  `/for-sponsors`, `/for-organizers`, and `/demo` + exact `proxy.ts` CDN
  exemption (`#519` / #523), Interactive 60-Second Showcase Demo at `/demo`
  with CSR 1:1 simulator, instant statement filter, milestone proofs, Decree 93
  dossier & strict non-payment safety (`#520` / #522), `/demo` cross-linking
  across `/for-sponsors`, `/for-organizers`, `SiteFooter`, and `sitemap.ts`
  (`#521` / #524), and release docs sync (#525).

### On Production (2026-12-12)

Promoted with JOY's approval:

- **Give v20 (`#543`–`#545`, 100% App-only release):** Give `main` merged `dev`
  through #550 (merge commit `0bb652ab`, zero new database migrations, verified
  live on `https://give.vn`), deploying the 100% browser-local Decree 93/2021
  Compliance Self-Assessment Tool & printable Article 17/19 templates on
  `/nghi-dinh-93` (`#543` / #547), 4 canonical Vietnamese Trust, Legal & Contact
  pages (`/gioi-thieu`, `/dieu-khoan`, `/bao-mat`, `/lien-he`) aligned with
  Decree 93/2021 & Decree 13/2023 (`#544` / #546), dynamic 1200×630 PNG OG
  cards, dual-synced `proxy.ts` CDN exemptions, `SiteFooter`, 6 explicit HTTP
  301 redirects, cross-links & `sitemap.ts` (`#545` / #548), and release docs
  sync (#549).
- **Give v21 (`#554`–`#558`, 100% App-only release):** Give `main` merged `dev`
  through #565 (merge commit `a187376b`, zero new database migrations, verified
  live on `https://give.vn`), deploying the 4-layer AI Trust & Anti-Fraud
  Screening Engine + SSRF-hardened DOSafe Ecosystem API client + Vercel AI SDK
  structured auditor (`#554` / #559), Public Community AI & DOSafe Trust Checker
  at `/kiem-tra-ai` (`#555` / #561), Admin AI Screening Workbench at
  `/admin/ai-screening` + inline triggers (`#556` / #562), Organizer
  Pre-Submission AI Self-Check in `/me/campaigns/[id]` with `#264` isolation
  (`#557` / #560), dynamic 1200×630 PNG OG card, dual-synced `proxy.ts` CDN
  exemption, `SiteFooter`, cross-links, 3 explicit HTTP 301 redirects &
  `sitemap.ts` (`#558` / #563), and release docs sync (#564).
- **Give v22 (`#566`, `#551`–`#553`, 100% App-only release):** Give `main` merged
  `dev` through #572 (merge commit `081d57d2`, zero new database migrations,
  verified live on `https://give.vn`), deploying the RFC 7523 ES256 DOS Claw
  `/v1/apps` primary AI Agent adapter with Vercel AI Gateway fallback (`#566` /
  #569), Browser-Local Transparent Campaign Budget & Milestone Planner at
  `/du-toan` (`#551` / #567), Browser-Local 1-Page Corporate 1:1 Sponsor
  Matching Proposal Generator at `/de-xuat-csr` (`#552` / #568), dynamic OG
  cards, dual-synced `proxy.ts` CDN exemptions, `SiteFooter`, cross-links, 4
  explicit HTTP 301 redirects (38 total) & `sitemap.ts` (17 static entries)
  (`#553` / #570), and release docs sync (#571).
- **Give v23 (`#573`–`#577`, 100% App-only release):** Give `main` merged `dev`
  through #584 (merge commit `8e582261`, zero new database migrations, verified
  live on `https://give.vn`), deploying the DOS Claw Multi-Turn Streaming AI
  Assistant backend & 4 `/api/assistant/*` routes (`#573` / #578), reusable
  RAM-only `DosClawChatPanel` streaming widget & Public AI Assistant page at
  `/tro-ly` (`#574` / #579), Organizer DOS Claw Assistant in
  `/me/campaigns/[id]` with `#264` isolation (`#575` / #581), Admin DOS Claw
  Investigation Assistant tab in `/admin/ai-screening` with Decree 13 PII
  scrubbing & reporter anonymity (`#576` / #582), `/tro-ly` OG card, dual-synced
  `proxy.ts` CDN exemption, `SiteFooter`, cross-links, 3 explicit HTTP 301
  redirects (41 total) & `sitemap.ts` (18 static entries) (`#577` / #580), and
  release docs sync (#583).

- **Give v24 (`#585`–`#587`, 100% App-only release):** Give `main` merged `dev`
  through #592 (merge commit `61cccb7c`, zero new database migrations, verified
  live on `https://give.vn`), deploying the Pure Browser-Local EMVCo VietQR
  Poster, 1080px Canvas/SVG & Caption Engine (`#585` / #588), strict Decree 13
  RAM-only Interactive VietQR Poster Studio at `/tao-poster-qr` (`#586` / #590),
  `/tao-poster-qr` OG card, dual-synced `proxy.ts` CDN exemption, `SiteFooter`,
  cross-links, 3 explicit HTTP 301 redirects (44 total) & `sitemap.ts` (19
  static entries) (`#587` / #589), and release docs sync (#591).

- **Give v25 (`#593`–`#595`, 100% App-only release):** Give `main` merged `dev`
  through #600 (merge commit `fbffd2c3`, zero new database migrations, verified
  live 14/14 on `https://give.vn`), deploying production CSV/XLSX parsers for
  VPBank (`970432`), TPBank (`970423`), VietinBank (`970415`), and Sacombank
  (`970403`) with 9×9 cross-bank refusal matrix & Decree 13 PII scrubbing
  (`#593` / #597), browser-local `/kiem-tra-sao-ke` 9-bank auto-detector & 4
  synthetic 1-tap presets (`#594` / #596), 9-bank OG card, metadata, FAQ &
  public copy refresh across all trust/partner pages (`#595` / #598), and
  release docs sync (#599).

- **Give v26 (`#601`–`#602`, 100% App-only release):** Give `main` merged `dev`
  through #606 (merge commit `19932ffb`, zero new database migrations, verified
  live in Desktop 1440×900 & Mobile 390×844 browsers on `https://give.vn` with
  `0.000px` progress-bar alignment delta), deploying 5-track CSS subgrid
  alignment on `CampaignCard` & `SampleCampaignCard` across all 7 parent grids
  (`#601` / #603), `globals.css` Baseline typography/scrollbar stability +
  secondary CSS subgrid alignment across 8 directory & marketing pages
  (`#602` / #604), and release docs sync (#605).

- **Give v27 (`#607`–`#609`, 100% App-only release):** Give `main` merged `dev`
  through #614 (merge commit `151ec16c`, zero new database migrations, verified
  live in Desktop 1440×900 & Mobile 390×844 browsers on
  `https://give.vn/kiem-tra-sao-ke` with `Agribank · BIN 970405` auto-detection
  & zero network calls), deploying dropzone-first `/kiem-tra-sao-ke` UX +
  47-bank NAPAS auto-detection + deterministic `BigInt` mathematical column
  inference (`#607` / #610), strictly opt-in Decree 13 double-scrubbed DOS Claw
  AI Column Mapper at `POST /api/statement-checker/ai-map-columns` (`#608` /
  #612), production `universal-vn` 47-bank statement parser + `/me/statements`
  auto-selection with cross-bank banner refusal (`#609` / #611), and release
  docs sync (#613).

### On Production (2026-12-13)

- **Give v28 (`#615`–`#617`, 100% App-only release):** Give `main` merged `dev`
  through #622 (merge commit `721d6109`, zero new database migrations, verified
  live on `https://give.vn/kiem-tra-ai`, `https://give.vn/kiem-tra-sao-ke`, and
  `https://give.vn/api/ai-checker/scan-image` CSRF `403` + `no-store`, plus
  Desktop 1440×900 & Mobile 390×844 visual verification), deploying ephemeral
  RAM-only Vision Screenshot Scanner API `POST /api/ai-checker/scan-image`
  (`#615` / #619), 3-tab `/kiem-tra-ai` paste/dropzone scanner + browser-local
  Square `1:1` & Story `9:16` Decree 13 PII-masked Verification Card modal
  (`#616` / #620), OG card, Decree 13 image privacy FAQ, `/kiem-tra-sao-ke`
  cross-link & DOS Claw guidance (`#617` / #618), and release docs sync (#621).

- **Give v29 (`#623`–`#625`, 100% App-only release):** Give `main` merged `dev`
  through #630 (merge commit `d9185932`, zero new database migrations, verified
  live on `https://give.vn/kiem-tra-sao-ke` in Desktop 1440×900 & Mobile 390×844
  browsers with real 2-page Vietcombank & scanned PDFs and 0 external network
  calls), deploying the lazy same-origin Web Worker `pdfjs-dist@6.5.438` engine
  - deterministic 47-bank table reconstructor (`#623` / #627), PDF dropzone UX +
    real-time page progress/cancel + scanned/encrypted diagnostics + zero-re-parse
    opt-in AI column mapping (`#624` / #628), PDF OG card, 4-question Decree 13
    FAQ JSON-LD, trust copy refresh & DOS Claw guidance (`#625` / #626), and
    release docs sync (#629).

- **Give v30 (`#631`–`#633`, 100% App-only release):** Give `main` merged `dev`
  through #638 (merge commit `314c1546`, zero new database migrations, verified
  live on `https://give.vn`: `POST /api/campaigns/ai-preflight` `403` CSRF +
  `401` unauth with `Cache-Control: no-store` & `nosniff`,
  `/don-vi-to-chuc/opengraph-image` `200 image/png`, `/tao-chien-dich` `307`
  auth redirect, and `200` SSR + `FAQPage` JSON-LD on `/don-vi-to-chuc`,
  `/gioi-thieu`, `/nghi-dinh-93`, and `/du-toan`), deploying the pure Decree 93
  scorer & authenticated `POST /api/campaigns/ai-preflight` (`#631` / #635),
  `CampaignPreflightAssistant` UI on `/tao-chien-dich` & `/me/campaigns/[id]`
  (`#632` / #636), `/don-vi-to-chuc` OG card, FAQ JSON-LD, cross-links & DOS
  Claw guidance (`#633` / #634), and release docs sync (#637).

- **Give v31A (`#639`–`#641`, 100% App-only release):** Give `main` merged
  `dev` through #646 (merge commit `b49c656f`, zero new database migrations,
  verified live on `https://give.vn`: `POST /api/campaigns/disbursement-ai-check`
  `403` CSRF + `401` unauth with `Cache-Control: no-store` & `nosniff`,
  `/me/campaigns/.../disbursements` `307` auth redirect, `/bao-mat` `200` with
  `xu-ly-cuc-bo`/`Canvas 2D`/`RAM máy chủ`/`EXIF`, `/nghi-dinh-93` `200` with
  6-question `FAQPage` JSON-LD, and `/don-vi-to-chuc` `200` with 8-question
  `FAQPage` JSON-LD & `#bo-cong-cu`), deploying the pure disbursement receipt
  reconciliation + Canvas 2D PII redaction engine & owner-only
  `POST /api/campaigns/disbursement-ai-check` (`#639` / #643),
  `PiiRedactionModal` + `DisbursementEvidenceAiMasker` UI on
  `/me/campaigns/[id]/disbursements` (`#640` / #644), `/bao-mat`,
  `/nghi-dinh-93`, `/don-vi-to-chuc` FAQ JSON-LD & DOS Claw guidance (`#641` /
  #642), and release docs sync (#645).

- **Give v31B (`#647`–`#649`, 100% App-only release):** Give `main` merged
  `dev` through #654 (merge commit `fd7c0940`, zero new database migrations,
  verified live on `https://give.vn`: `/chien-dich/[slug]/bao-cao` `200` with
  live vector SVG QR & non-payment notice, `/trai-nghiem` `200`, `/bao-mat`
  `200`, `/nghi-dinh-93` `200` 6-question `FAQPage` JSON-LD, `/don-vi-to-chuc`
  `200` 8-question `FAQPage` JSON-LD), deploying the pure `BigInt` Decree 93
  accounting engine, vector QR builder & anonymous public loader (`#647` /
  #650), printable A4 report upgrade, `VerificationQrCard`, `ReportToolbar`,
  public-gated entry points & `/trai-nghiem` preview QR (`#648` / #652),
  `/nghi-dinh-93`, `/don-vi-to-chuc`, `/bao-mat` & scoped DOS Claw guidance
  (`#649` / #651), and release docs sync (#653).

### On Production (2026-12-14)

- **Give v31C (`#655`–`#657`, 100% App-only release):** Give `main` merged
  `dev` through #662 (merge commit `5b6ab42c`, zero new database migrations,
  verified live on `https://give.vn`: `POST /api/campaigns/update-ai-check`
  `403 FORBIDDEN_ORIGIN` + `401 UNAUTHORIZED` with `Cache-Control: no-store` &
  `X-Content-Type-Options: nosniff`, `/bao-mat` `200` with v31C + v31A local
  privacy guarantees, `/nghi-dinh-93` `200` 6-question `FAQPage` JSON-LD,
  `/don-vi-to-chuc` `200` 8-question `FAQPage` JSON-LD), deploying the pure
  Decree 13 update PII guard, scorer & AI Coach API (`#655` / #659),
  `CampaignUpdateAssistant` UI on `/me/campaigns/[id]#updates` (`#656` / #660),
  `/bao-mat`, `/nghi-dinh-93`, `/don-vi-to-chuc` & scoped DOS Claw guidance
  (`#657` / #658), and release docs sync (#661).

- **Give v32A (`#663`–`#665`, 100% App-only release):** Give `main` merged
  `dev` through #670 (merge commit `6d127a0e`, zero new database migrations,
  verified live on `https://give.vn`: `POST /api/campaigns/impact-report-ai-check`
  `403 FORBIDDEN_ORIGIN` + `401 UNAUTHORIZED` with `Cache-Control: no-store` &
  `X-Content-Type-Options: nosniff`, `/bao-mat` `200`, `/nghi-dinh-93` `200`
  6-question `FAQPage` JSON-LD, `/don-vi-to-chuc` `200` 8-question `FAQPage`
  JSON-LD), deploying pure `BigInt` closing reconciliation, Decree 13 PII guard
  & AI Coach API (`#663` / #667), `ClosingImpactAssistant` UI on
  `/me/campaigns/[id]#impact-report` (`#664` / #668), `/bao-mat`, `/nghi-dinh-93`,
  `/don-vi-to-chuc` & scoped DOS Claw routing (`#665` / #666), and release docs
  sync (#669).

- **Give v32B (`#671`, 100% App-only release):** Give `main` merged `dev`
  through #674 (merge commit `41d9d1ab`, zero new database migrations, verified
  live on `https://give.vn`: `/`, `/chien-dich`, `/trai-nghiem` all `200` with
  zero `"Mẫu minh họa"` badges or yellow sample disclaimers, `(Dự án mẫu)`
  cleanly in all 6 titles, 6/6 `/images/demo/*.jpg` `200`, and `/_next/image`
  `200` 60 KB), deploying authentic editorial cover photography and clean sample
  project UI (`#671` / #672) and release docs sync (#673).

- **Give v33 (`#675`–`#678`, 100% App-only release):** Give `main` merged `dev`
  through #684 (merge commit `fe8fd6e8`, zero new database migrations, verified
  live on `https://give.vn`: `/`, `/du-toan`, `/nghi-dinh-93`, `/minh-bach` all
  `200` with responsive `role="region"` tables, `44px` `min-h-11` mobile touch
  targets, `text-balance` headings, and `tabular-nums` VND figures), deploying
  site-wide UI/UX, mobile 390px, `DESIGN.md` & `modern-web-guidance`
  standardization (`#675` / #682, `#676` / #680, `#677` / #679, `#678` / #681)
  and release docs sync (#683).

- **Give v34 (`#686`–`#689`, 100% App-only release):** Give `main` merged `dev`
  through #695 (merge commit `71b8a53d`, zero new database migrations, verified
  live on `https://give.vn`: `/` `200`, `/minh-bach` `200`,
  `/me/campaigns/.../unmatched` `307 -> /auth/login`,
  `/me/campaigns/.../unmatched/export` `401`), deploying the Smart Unmatched
  Transaction Reconciliation Assistant (`#686` / #691, `#687` / #690, `#688` /
  #693, `#689` / #692) and release docs sync (#694).

- **Give v35 (`#696`–`#699`, 100% App-only release):** Give `main` merged `dev`
  through #705 (merge commit `3a8f3a81`, zero new database migrations, zero new
  npm dependencies, verified live on `https://give.vn`: `/` `200`,
  `/tao-poster-qr` `200` with 23 native `InfoTip` popovers, `/kiem-tra-sao-ke`
  `200` with 7 `InfoTip`, `/du-toan` `200` with 8 `InfoTip`, `/nghi-dinh-93`
  `200` with 13 `InfoTip`, `/de-xuat-csr` `200` with 12 `InfoTip`,
  `/kiem-tra-ai` `200` with 6 `InfoTip`, `/tao-chien-dich` `307` auth redirect —
  69 live native `InfoTip` popovers), deploying site-wide UI declutter,
  progressive disclosure, and `InfoTip (i)/(?)` standardization (`#696` / #700,
  `#697` / #701, `#698` / #702, `#699` / #703) and release docs sync (#704).

- **Give v36 (`#706`–`#709`, 100% App-only release):** Give `main` merged `dev`
  through #715 (merge commit `f1eb6adc`, zero new database migrations, zero new
  npm dependencies, verified live on `https://give.vn`), deploying the 1-Click
  Decree 93 Audit Dossier `.zip` Archive + SHA-256 `MANIFEST.txt` &
  Browser-Local Integrity Verifier on `/minh-bach#kiem-chung-ho-so`:
  zero-dependency PKZIP `STORE`/`DEFLATE` + Web Crypto SHA-256 `MANIFEST.txt`
  core (`#706` / #711), zero-PII `BigInt` Decree 93 dossier serializers &
  anonymous public statement snapshot helper (`#707` / #710), anonymous
  CDN-cacheable `GET /chien-dich/[slug]/bao-cao/export` + `proxy.ts` OIDC
  exemption & 1-click download UI (`#708` / #712), browser-local SHA-256
  `DossierIntegrityVerifier` on `/minh-bach#kiem-chung-ho-so` (`#709` / #713),
  and release docs sync (#714).

### On Production (2026-12-15)

- **Give v37A (`#685`, `#716`, `#718`):** Database via DOS/DOS.Me#2754 (merge
  commit `823130244`) applied `20270112020000_give_ai_rate_limit_rpc.sql`
  (`DOS/DOS.Me#2739` / PR `#2740`, atomic `give.consume_ai_rate_limit` RPC and
  HMAC-hashed `give.rate_limit_counters`), paired with 4 live Vercel Edge WAF
  `429` rules on `metados/give`. Then Give `main` merged `dev` through #721
  (merge commit `85f84ae2`, verified live on `https://give.vn`), deploying the
  shared durable cross-instance AI rate limiter, global daily caps & public AI
  hardening (`#685` / #717, `0924d6b1`), authenticated organizer/staff AI
  endpoint migration (`#716` / #719, `7670e055`), and full removal of Vercel AI
  Gateway (`VERCEL_OIDC_TOKEN` / `AI_GATEWAY_API_KEY`) fallback across all 7 AI
  modules for `$0` Vercel AI Gateway spend (`#718` / #720, `ea5ed0f5`).

- **Give v38 (`#722`, `#723`, 100% App & Docs release):** Give `main` merged
  `dev` through #726 (merge commit `eacd3d12`, zero new database migrations,
  verified live on `https://beta.give.vn` & `https://give.vn` with live Beta DOS
  Claw `Give AI Beta` and `$0` Vercel AI Gateway spend), deploying the public
  `README.md` visual overhaul with Hero Banner & 4 live `give.vn` screenshots in
  `docs/assets/` + GitHub repo info update (`#722` / #725, `e6313d3f`), and DOS
  Claw 60s buffered timeout + `maxDuration = 90` + Vietnamese
  `GIVE_KNOWLEDGE_PRIMER_VI` + cross-Lambda `GIVE_ASSISTANT_SESSION_SECRET`
  (`#723` / #724, `7d404ce0`).

- **Give v38.1 (`#727`, `#17`, 100% App & Docs release):** Give `main` merged
  `dev` through #729 (merge commit `23b15f80`, Vercel deployment
  `give-eq2besl2x-metados.vercel.app`, zero new database migrations, verified
  live on `https://give.vn`), deploying human-readable Vietnamese bank names via
  `bankLabel(bankBin)` alongside BIN in `TransferDetails.tsx` with safe fallback
  for unknown BINs and syncing `CHANGELOG.md` through Give v38 (`#727` / #728,
  `bd894a65`), while closing stale legacy bootstrap PRs `#1` and `#2`.

- **Give v39A (`#730`–`#732`, 100% App-only release):** Give `main` merged `dev`
  through #737 (merge commit `c8acd655`, Vercel deployment
  `give-rb6snoe62-metados.vercel.app`, zero new database migrations, verified
  live on `https://give.vn`), deploying 47-bank NAPAS auto-detection,
  drag-and-drop dropzone & preflight preview on `/me/statements` (`#730` / #733,
  `d7a546f3`), 1-click Zalo/Copy share bar & 100% public route OpenGraph image
  coverage across `/chien-dich`, `/danh-muc`, `/danh-muc/[slug]`, `/to-chuc`, and
  trust/report pages (`#731` / #735, `e4aef20d`), and the 3-step launch stepper
  on `/tao-chien-dich`, 4-stage `CampaignReadinessCard`, & live VietQR donor card
  preview on `/me/campaigns/[id]` (`#732` / #734, `cfa7682c`).

- **Give v39B (`#736`, `#738`–`#740`, `#744`, 100% App & Docs release):** Give
  `main` merged `dev` through #748 (merge commit `d907fd5c`, zero new database
  migrations, `$0` Vercel AI Gateway spend, verified live on `https://give.vn`),
  deploying 1-click zero-PII AI statement summary on
  `/chien-dich/[slug]/sao-ke` and `/kiem-tra-sao-ke` with DOS Claw + `$0`
  deterministic fallback (`#738` / #743, `361463ba`), pre-submission AI
  campaign coach 1-tap FAQ drafts, Decree 93 disclosure snippet with Undo &
  editor bridge on `/me/campaigns/[id]` (`#739` / #742, `ddc28766`),
  zero-secret `diagnoseDosClawReadiness` Production cutover diagnostics + Give
  v38.1–v39A docs sync (`#740` / #741, `559ca601`), privacy-hardened
  Production-only GA4 integration (`#744` / #745, `ecb13570`), and sample
  campaign card metadata deduplication (`#736` / #746, `c802d58b`).

### On Production (2026-12-16)

- **Give v40 (`#747`, `#750`, `#751`, `#754`, `#755`, `#758`–`#761`, `#768`,
  `#769`, 100% App & CI release):** Give `main` merged `dev` through #772
  (merge commit `a4e27651`, zero new database migrations, zero new npm
  dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying the two-stage GCP `dos-ci` `vercel build --prebuilt`
  pipeline & `vercel.json` branch whitelist (`#747` / #749, `de25c30a`),
  `DESIGN.md` v2 modern CSS motion foundation & responsive mobile bottom-sheet
  (`#750` / #752, `29b403a1`), mobile header/search drawer & scroll edge-fade
  fixes (`#751` / #753, `7e98d60b`), `<Suspense>` below-fold campaign streaming
  & conservative public `SpeculationRules` (`#758` / #764, `ef05fa3d`), 7
  shimmer route `loading.tsx` skeletons & `<16ms` React 19 `useOptimistic`
  Wish/Follow (`#754` / #756, `84ae8393`), Next.js 16.5 native React 19
  `<ViewTransition>` morphs, scroll-driven header & `@container/card` cards
  (`#759` / #763, `6e28e70d`), above-the-fold `/kiem-tra-sao-ke` dropzone & 9
  bank quick-chips (`#755` / #757, `72a94a63`), homepage Hero/Money-Flow
  overhaul & consolidated `/chien-dich` `ExploreFilterSheet` (`#760` / #762,
  `ee3f7476`), `/trai-nghiem` sticky fundraising layout & ungated
  `/tao-chien-dich` Step 1 public preview (`#761` / #765, `0e6fe3d8`), Decree
  93 A4 Print/PDF SVG QR verification letterhead `PrintVerificationHeader`
  (`#768` / #770, `2610b5cb`), and Decree 13 allowlisted zero-PII GA4 public
  events `recordGaPublicEvent` (`#769` / #771, `8da3b2fe`).

- **Give v40.1 (`#766`, `#767`, 100% App-only release):** Give `main` merged
  `dev` through #775 (merge commit `1166552c`, zero new database migrations,
  zero new npm dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying Vercel Functions Singapore region pinning
  (`"regions": ["sin1"]` in `apps/web/vercel.json`, co-located with Production
  Supabase in `ap-southeast-1`), homepage sequential `listCategories` waterfall
  removal & dead `revalidate` cleanup (`#766` / #774, `e1066481`), and graceful
  free deterministic fallback (`HTTP 200`, `provider: "deterministic"`) on
  `POST /api/statement-checker/ai-summary` when DOS Claw is unconfigured, the
  global daily cap is reached, or the rate-limit store is unavailable (`#767` /
  #773, `0f381a65`).

- **Give v40.2 (`#776`–`#779`, 100% App & Docs release):** Give `main` merged
  `dev` through `PR #784` (merge commit `91d99c3b`, Vercel deployment
  `dpl_paP74wAVLTrD6bSVe6dADpREgom9`, zero new database migrations, zero new npm
  dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying Core Web Vitals `Be_Vietnam_Pro` 0-`.woff2`
  preload contention, 80 KB homepage demo bundle trim, 5,000-row precomputed NFD
  search haystacks + `useDeferredValue`, and lazy `next/dynamic` Markdown
  preview (`#776` / `PR #781`, `7e727e3c`), parallel `listPublicCampaigns()` +
  300s cached public categories (`5 -> 2` DB hops on `/chien-dich`) + 0
  `Set-Cookie` CDN-cached public OpenGraph routes in `proxy.ts` (`#777` /
  `PR #782`, `6205439b`), permanent `/kham-pha` & `/explore` HTTP `301`
  redirects, complete dossier/updates/organizer-report `sitemap.ts`,
  `/tao-chien-dich` OG metadata, `Organization` & `WebPage`/`Project` JSON-LD,
  and Hero LCP/`<ViewTransition>`/`<ImpactReportSkeleton />` polish (`#778` /
  `PR #783`, `9065e58a`), plus Give v40.1 changelog, roadmap, and architecture
  docs sync (`#779` / `PR #780`, `ca4b508a`).

- **M4 Transactional Email Outbox & AWS SES Production Live Verification (`#254`,
  closed):** AWS Support approved Production SES access for Case
  `179510877400994` (`50,000 messages/day`, `14 messages/sec`,
  `ap-southeast-1` Singapore, moved out of sandbox), and live end-to-end
  Production delivery on `https://give.vn` was verified through `give.outbox` ->
  Vercel Cron `/api/cron/send-outbox` -> AWS SES SMTP (`status: "sent"`,
  `attempts: 1`,
  `provider_message_id: 010e01a27e55a857-0bea3587-e2ea-42c4-8578-aae14b6ff1e9-000000`)
  with confirmed inbox delivery to `joy@dos.ai` (`From: Give <no-reply@give.vn>`,
  `message_id: 1a27e55ac0c3fe8c`), closing `#254`.

- **Give v40.3 (`#785`–`#787`, 100% App & Docs release):** Give `main` merged
  `dev` through `PR #792` (merge commit
  `0b883e8ca45540bb463ece8c7095710975cba577`, Vercel deployment
  `546VWpmwXtHekk6Te8JbmDdi2bom`, zero new database migrations, zero new npm
  dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying custom-host origin normalization
  (`resolveDisplayOrigin`) on `VerifiedReceiptCard`,
  `VerifiedPledgeReceiptCard`, `TrackingLinkButton`, and `ThankYouCardButton`
  (`#785` / `PR #789`, `26513778`), `next/dynamic` bundle code-splitting for
  `QrPosterModal`, `AmbassadorLinkDialog`, `EmbedWidgetPanel`, signed-in
  `ReportCampaignForm` (zero-JS `<details>` for guests), and 3 organizer AI
  Coaches (`>330 KB`) via `LazyOrganizerCoaches` plus tightened
  `SampleProjectCover` `sizes` (`#786` / `PR #790`, `2ebd8860`), and Give v40.2,
  `#254` AWS SES Production, and `#23` Beta M1 E2E documentation sync (`#787` /
  `PR #788`, `e9f4d41b`).

- **Give v41 (`#796`–`#799`, 100% App-only release):** Give `main` merged `dev`
  through `PR #804` (merge commit `ec98652da0e05031cc88871de18ab2d8adb6a279`,
  Vercel deployment `7udgQqbMvYus4F1c9EzwLk5sNsco`, zero new database
  migrations, zero new npm dependencies, `$0` Vercel AI Gateway spend, verified
  live on `https://give.vn`), deploying the `SponsorMatchCard` 1:1 matching
  calculator -> `DonateForm` bridge (`?amount=` + `give:prefill-donate-amount`),
  live `aria-live="polite"` impact preview, progressive `<InfoTip>` /
  `<Field info>` disclosures, mobile native Web Share Level 2 VietQR PNG sharing
  (`navigator.canShare({ files })` with `AbortError`-safe fallback), and 1-tap
  `"Sao chép đủ thông tin"` in `TransferDetails` (`#796` / `PR #802`,
  `c7f0f0b3`), offline Web Crypto SHA-256 reconciliation fingerprint, Decree 13
  PII-redacted UTF-8 BOM CSV export, and monochrome-friendly Decree 93/13 A4
  portrait print certificate (`DECREE_93_A4_PRINT_CSS`, `VerificationQrCard`) on
  `/kiem-tra-sao-ke` (`#797` / `PR #803`, `e6f21a54`), `/du-toan`
  `BudgetPlannerClient` -> `/tao-chien-dich` PII-scrubbed prefill return path,
  in-workbench Campaign Launch Kit (`#lan-toa`, `#264` co-organizer safe,
  `isPrintablePosterEligible` gating), and `AnalyticsTab` `needs_push` ->
  `#lan-toa` link (`#798` / `PR #800`, `5c566cd1`), plus the zero-PII CSR 1:1
  funnel (`/doanh-nghiep` ↔ `/de-xuat-csr` ↔ `#dang-ky`), `/u/[handle]`
  organizer profile `ShareButtons`, and `resolveDisplayOrigin` standardization
  across all 8 remaining client share/embed/poster/invite components (`#799` /
  `PR #801`, `be4bfec3`).

### On Production (2026-12-17)

- **Give v42 (`#805`, `#807`–`#810`, 100% App & Docs release):** Give `main`
  merged `dev` through `PR #815` (merge commit
  `78547d512141d029958ad5be03e6291228d8d0de`, Vercel deployment
  `2a29YtdJVqiqGUC9JFgp3kD4hTge`, zero new database migrations, zero new npm
  dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying `/kiem-tra-sao-ke` Decree 13 export hardening
  (canonical `DD/MM/YYYY` date-only emission with Vietnam `UTC+7` offset
  conversion, glued labeled-ID masking with mod-31 `GV` checksum sliding-window
  protection, opt-in Strict Zero-Memo CSV toggle + `<InfoTip>`, single-QR
  truthful independent-checker A4 verification card, synchronous `flushSync` +
  `beforeprint` timestamp, and atomic SHA-256 result binding) (`#807` /
  `PR #814`, `68fd83b9`), unified Firefox-safe DOM-attached blob downloads
  (`apps/web/src/lib/client-download.ts`) and hydration-safe 1-tap mobile Web
  Share Level 2 across `SaveQrButton`, `canvas-cards`, `ThankYouCardButton`,
  `QrPosterModal`, `PosterStudioClient` (PNG + SVG), and `VerificationCardModal`
  (`#808` / `PR #811`, `2708f24a`), plain-language copy on `/don-vi-to-chuc` &
  `PartnerFaqAccordion` per `DESIGN.md` v2, `OrganizerFeeComparison` ->
  `/tao-chien-dich` + `/du-toan` bridge, `/nghi-dinh-93` zero-PII launch bridge,
  and `/nghi-dinh-93` shortcut in `/tao-chien-dich` `SupportToolsBar` (`#809` /
  `PR #812`, `f12ecb04`), preserved `?ref=` ambassador attribution on
  `SponsorMatchCard` chips, aligned 13-digit `MAX_DONATION`
  (`1_000_000_000_000`) in `DonateForm`, glued bank-account scrubbing in
  `/du-toan` & launch kit, international phone blocking in `csr-funnel.ts`,
  `PilotInquiryFormClient` error-state fix, and
  deadline/`payments_stopped_at`-aware `organizer-launch-kit.ts` (`#810` /
  `PR #813`, `3e95f10b`), plus Give v40.3 & Give v41 docs sync (`#805` /
  `PR #806`, `f0af15fb`).

- **Give v43 (`#816`, `#818`–`#821`, 100% App & Docs release):** Give `main`
  merged `dev` through `PR #826` (merge commit
  `30c98e0a971736898641ecaae8972d1e9df25201`, Vercel deployment
  `5M287KCvDux28CSWAc6E955KTsVu`, zero new database migrations, zero new npm
  dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying `/kiem-tra-sao-ke` single-pass `O(n)` export
  date extraction & print loop, strict `GV-DEMO-` glued phone/CCCD/account PII
  redaction across `privacy-masker.ts`, `reconciliation-matcher.ts` & CSV
  exports, local-file checksum-valid mod-31 `GV` enforcement, ISO 8601 `±HH`
  conversion with fail-closed truncated offsets, honest Zero-Memo & conditional
  sample A4 QR copy, and Firefox-safe `triggerBlobDownload` reuse (`#818` /
  `PR #822`, `d5718348`), zero-PII browser-local `sessionStorage` pre-launch
  draft handoff (`/nghi-dinh-93` & `/du-toan` -> `/tao-chien-dich`, zero
  `?title=` in generated launch/login URLs, `history.replaceState` legacy
  `?title=` scrubbing) and `SAFE_CALENDAR_DATE_RE` dotted-phone bypass fix
  (`#819` / `PR #823`, `8760c6cc`), unauthenticated `PublicPledgePreview`
  (`PublicPledgePreview.tsx`) & dynamic campaign OG metadata
  (`robots: noindex, nofollow`) on `/chien-dich/[slug]/dong-hanh` with strict
  fail-closed privacy & campaign-kind boundaries (`#820` / `PR #824`,
  `9f34b26c`), sitewide `/kiem-tra-sao-ke` discovery (`SiteFooter`,
  `/minh-bach`, `/chien-dich/[slug]/sao-ke`), plain-language jargon cleanup
  (`/doanh-nghiep`, `/minh-bach`, `/gioi-thieu` with truthful Decree 13
  `/kiem-tra-ai` disclosure), `max-sm:min-h-11` mobile toolbars, `/to-chuc`
  polish & 4 root-only Vietnamese 301 aliases (`/ve-give`, `/sao-ke`,
  `/huong-dan`, `/dong-hanh`) (`#821` / `PR #825`, `60a64b7e`), plus Give v42
  docs sync (`#816` / `PR #817`, `c85e08ab`).

- **Give v44 (`#795`, `#827`–`#828`, `#831`, 100% App & Docs release):** Give
  `main` merged `dev` through `PR #834` (merge commit
  `67d0bf849fd0c31947ccae1caf78ec30625d1c96`, Vercel deployment
  `A1SU6zfEn8x8LcD9SfNws8dvqh1S`, zero new database migrations, zero new npm
  dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying Decree 93/2021 Article 8.2 (`Khoản 2 Điều 8`)
  90-day receiving-limit citations & disaster/epidemic/incident statutory
  scoping across Poster Studio (`/tao-poster-qr`, `vietqr-poster.ts`), the
  Decree 93 checklist (`/nghi-dinh-93`, `decree-93-checklist.ts`), and the CSR
  1:1 proposal builder (`/de-xuat-csr`, `csr-proposal.ts`) plus removal of
  donor-facing `>90 ngày` poster warning badges and `Zero-Custody` / `(RAM)`
  jargon (`#795` / `PR #830`, `ea585835`), `Khoản 2 Điều 8` 90-day citation &
  scope alignment across `campaign-preflight.ts` and `preflight-service.ts`
  (`#831` / `PR #833`, `2c8e5930`), plain-Vietnamese user-facing copy on
  `/kiem-tra-sao-ke` removing remaining `BigInt`, `RAM`, `PII`, `Web Crypto`,
  `64 ký tự hex`, `byte gốc`, and `digital PDF` jargon while preserving
  truthful Decree 13 disclosures for `/kiem-tra-sao-ke` and `/kiem-tra-ai`
  (`#828` / `PR #832`, `d04e08e2`), plus Give v43 docs sync (`#827` /
  `PR #829`, `d58d7cec`).

- **Give v45 (`#835`, `#837`–`#840`, 100% App & Docs release):** Give `main`
  merged `dev` through `PR #845` (merge commit
  `3a4041ef51ad63b870e1f436b06f8aba274162de`, Vercel deployment
  `DkyxDfrthKbxXi6gVsDbxz2pnfGk`, zero new database migrations, zero new npm
  dependencies, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`), deploying `VndAmountField` (`10tr`–`200tr` goal presets,
  live dot formatting, `VND`/`VNĐ`/`₫` paste sanitization, 44px mobile preset
  targets) on `PledgeForm` & `StartCampaignForm`, `<InfoTip>` progressive
  disclosure parity on `PledgeForm` & `MonthlyForm`, and `"Give không giữ tiền"`
  copy on `PublicLaunchStepPreview` (`#837` / `PR #842`, `5d31fc95`), removal of
  obsolete `"AI Gateway"` claims on `/bao-mat` (`17/12/2026`) & live `/tro-ly`
  (`guided-fallback.ts`) with truthful `DOSafe` + `DOS Claw` + local fallback &
  Decree 13 disclosures, `/tro-ly` Decree 93 Article 8.2 (`Khoản 2 Điều 8`)
  90-day scope alignment, plain Vietnamese across legal & pre-launch tools, and
  3 root-only HTTP 301 legal aliases (`/quyen-rieng-tu`, `/chinh-sach-bao-mat`,
  `/dieu-khoan-su-dung`) (`#838` / `PR #843`, `18e130d3`), source-truth plain
  Vietnamese in `statement-checker/export.ts`
  (`"Nội dung đã che dữ liệu cá nhân"` CSV header + print model, deleting
  `toPlainVietnamesePrintModel`) plus `/minh-bach`, dossier exports,
  `/kiem-tra-ai`, and `og-cards.ts` jargon cleanup (`#839` / `PR #844`,
  `a7b586da`), expired-live campaign defense across `/`, `/danh-muc/[slug]`,
  and `/u/[handle]` (moving expired rows to `"Đã kết thúc"` + scorecard sync),
  dynamic campaign OG/Twitter metadata on `/chien-dich/[slug]/ap-phich`, and
  44px mobile touch targets on `/danh-muc/[slug]` & `/donations/[code]`
  (`#840` / `PR #841`, `e0a1161c`), plus Give v44 docs sync (`#835` /
  `PR #836`, `ac1d7d29`).

- **Give v46 (`#24`, `#25`, `#29`, `#57`, `#846`, `#847`, Production Safe Mode —
  M2 Tingee Auto-Reconciliation & Security Hygiene):** Give `main` merged `dev`
  through `PR #857` (merge commit `c5109d8f5ab8f0ef37041b9d5f69efc045af0e0d`,
  Vercel deployment `dpl_J4kZeDtQW82MsDvPaaJ8TZEbmiea`, `$0` Vercel AI Gateway
  spend, verified live on `https://give.vn`) after selective DB promotion
  `DOS/DOS.Me#2920` (merge commit `c5d74430888031b98dcf27ff2b0d3f7e21a470cd`,
  4 additive M2 Tingee migrations live on Supabase Production
  `gulptwduchsjcsbndmua`: `20270118100000_give_tingee_channels.sql`,
  `20270118150000_give_tingee_channels_p1_hardening.sql`,
  `20270118160000_give_cross_channel_pairing.sql`,
  `20270118190000_give_tingee_batch3b_p1_hardening.sql` adding
  `give.tingee_links`, `give.tingee_credentials`,
  `give.bank_transaction_sources`, and `give.tingee_bank_id_rules`). Runs in
  **Production Safe Mode** (`0` `TINGEE_*` env vars on Vercel Production;
  `isTingeeConfigured() = false`; `POST /api/webhooks/tingee` fails closed with
  `503`; `GET /api/cron/reconcile-accounts` skips cleanly with `200`;
  `/me/accounts` hides `TingeeLinkPanel` cleanly), deploying M2 Tingee core
  channel, Open API client, HMAC-SHA512 verifier & webhook route (`#25` /
  `PR #850`, `60429ffc`), realtime `<60s` donor confirmation & daily
  `reconcile-accounts` cron (`#29` / `PR #852`, `d3467bf2`), Bank Link SDK &
  organizer settings UI (`#25` / `PR #851`, `c4a2ad98`), 2-key unsigned
  `url-validation` challenge support (`#25` / `PR #853`, `843189f3`),
  cross-channel Tingee ↔ statement-import pairing & upload UI (`#57` /
  `PR #854`, `ad9cf878`), Safe-Mode `/me/accounts` hardening (`#25` /
  `PR #856`, `9b7c9f5b`), `vite` `8.4.4` / `semver` `7.8.6` lockfile security
  bump (`#846` / `PR #848`, `87e37904`), and Give v45 docs sync (`#847` /
  `PR #849`, `c626d9a8`). Live UAT E2E verified on Beta (`https://beta.give.vn`);
  initial Safe Mode awaited only Tingee Production Master Merchant enablement
  for `Công ty TNHH DOS` (`baas.tingee.vn`), which was subsequently activated
  in Give v47–v48 below.

### On Production (2026-12-18)

- **Give v47 (`#855`, `#859`, M2 Tingee Production Activation & Durable
  Reconcile Staff Alerts):** Give `main` merged `dev` through `PR #861` (merge
  commit `8d77747f3ab7f7e73f825d76ef8e88e97bda496b`, Vercel deployment
  `dpl_EovuXN81XSJJE4wEj2SepHgM4ipW`, `$0` Vercel AI Gateway spend, verified
  live on `https://give.vn`, `2026-12-18`) after DB promotion `DOS/DOS.Me#2938`
  (merge commit `30eb5849`, closes `DOS/DOS.Me#2926`, migration
  `20270119000000_give_tingee_reconcile_alerts.sql` verified live on Supabase
  Production `gulptwduchsjcsbndmua`), deploying durable Tingee reconcile staff
  alerts persistence + `/admin/inbound` admin alert UI (`#855` / `PR #858`,
  `99f0e5fd`) and Give v46 docs sync (`#859` / `PR #860`, `c596ba11`). Activated
  **M2 Tingee on Production** under Master Merchant `Công ty TNHH DOS` on
  `https://baas.tingee.vn`, with DNS TXT `_tingee-verification.give.vn`
  verified, isolated `Give` API credentials active, and `Give Production M2`
  webhook (`https://give.vn/api/webhooks/tingee`) active.

- **Give v48 (`#862`, `#863`, Per-Organizer Tingee Sub-Merchants, Multi-Tenant
  Webhook Allowlist & 15-Bank VA VietQR):** Give `main` merged `dev` through
  `PR #867` (merge commit `b2db8936cf856e3174629186da857215f0e9e78d`, Vercel
  deployment `dpl_mVge4c9Z4W89WC6waiu5oetgDnUX`, `$0` Vercel AI Gateway spend,
  verified live on `https://give.vn`, `2026-12-18`) after DB promotion
  `DOS/DOS.Me#2949` (merge commit `3f60a6ae`, closes `DOS/DOS.Me#2943`,
  migration `20270120000000_give_tingee_submerchant_and_va.sql`, `58` new pgTAP
  tests, `5,060/5,060` total across `68` suites, verified live on Supabase Beta
  & Production `gulptwduchsjcsbndmua`), deploying per-organizer Tingee
  sub-merchant auto-provisioning (`TINGEE_AUTO_PROVISION_SUB_MERCHANT=true`,
  fail-closed default `false`, pre-call schema probe) and multi-tenant webhook
  allowlist silently dropping non-Give Master Merchant traffic with zero DB
  writes (`#862` / `PR #864` `82050cb4` + promo hardening `PR #866` `889d59b2`),
  plus 15-bank Tingee expansion (`TINGEE_ENABLED_BANKS`: 4 real-account banks
  ACB/TPBank/PGBank/Co-opBank + 11 VA banks
  MBBank/BIDV/Vietcombank/OCB/VPBank/Sacombank/Agribank/VIB/MSB/HDBank/ShinhanBank;
  excluding VietinBank, Techcombank, Bảo Kim) and automatic VA VietQR rendering
  via `give.payment_account()` (`#863` / `PR #865`, `2fd27f11`). Updated
  Production webhook `Give Production M2` to `QR code` -> `Tất cả` +
  `Liên kết ngân hàng` ON, retry `10s / 5 / 60s`, Blacklist empty, auth `Give`.

- **Give v49 (`#868`, `#869`, Give v47–v48 Docs Sync & Tingee Opus P2
  Hardening):** Give `main` merged `dev` through `PR #872` (merge commit
  `cc8fc6a09dd52e7b6ac772ae65e052a3f2b3e2b8`, Vercel deployment
  `dpl_7ZbW3X58JQZksAD83LCMPD9fcWX8`, zero new database migrations, zero new
  environment variables, `$0` Vercel AI Gateway spend, verified live on
  `https://give.vn`, `2026-12-18`), deploying Give v47–v48 docs sync + Tingee
  Production 7 public webhook sender IPs (`#868` / `PR #870`, `cf252bc8`) and
  3 Opus P2 hardening items across `reconcile.ts` (pivot-anchored
  `reconcile_deadline_exceeded` + `alertsAlreadyDismissed` counter),
  `api/webhooks/tingee/route.ts` (bare-nonce `bank-link` pre-insert allowlist),
  and `links.ts` (post-`createMerchant` `getVaPaging` cross-product conflict
  guard `TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT`) (`#869` / `PR #871`,
  `f1ab173a`).

- **Give v50 (`#875`, `#873`, Concurrent `createMerchant` Race Guard,
  `/admin/inbound` Paused-Account Display & CI Bump):** Give `main` merged `dev`
  through `PR #877` (merge commit `f66433cc1d4b3b73cb1e16bff46e8dbefc09329a`,
  Vercel deployment `dpl_6N2eadmZSAkfVVyhTycmYC82XnwQ`, zero new database
  migrations, zero new environment variables, `$0` Vercel AI Gateway spend,
  verified live on `https://give.vn`, `2026-12-18`), deploying the concurrent
  `createMerchant` double-click race guard in `links.ts` + caller-authenticated
  (`dbAs`) `resume_link:<uuid>` paused-account display & safe Vietnamese
  redaction on `/admin/inbound` (`#875` / `PR #876`, `e34d6ef0`, `6,580/6,580`
  Vitest tests) and Dependabot SHA-pinned `actions/setup-python` `7.0.0 -> 7.1.0`
  (`PR #873`, `0b51680c`).

- **Give v51 (`#878`–`#881`, 15-Bank Realtime GTM, Campaign Trust Badges,
  `/me/accounts` Bank Grouping & Give v49–v50 Docs Sync):** Give `main` merged
  `dev` through `PR #887` (merge commit
  `6b61c9043cb90102e259d2b91bc513feaf83ce57`, initial Vercel deployment
  `dpl_28Ke2535uuEiunrLRQ5ouYPkjavE` -> verified 15-bank `TINGEE_ENABLED_BANKS`
  Production redeploy `dpl_CpkCFKgVWxPUGHmg68hZtDFwtoL4`, zero new database
  migrations, zero new environment variables, `$0` Vercel AI Gateway spend,
  `6,605/6,605` Vitest tests across `569` files, verified live on
  `https://give.vn`, `2026-12-18`), deploying 15-bank realtime reconciliation
  public copy & `/tro-ly` updates (`#878` / `PR #885`, `ccd69781`), `"Đối soát
tự động <60 giây"` trust badges on `/chien-dich`, `/chien-dich/[slug]`, and
  `/chien-dich/[slug]/sao-ke` (`#879` / `PR #884`, `c25de451`), grouped 15-bank
  `<optgroup>` selector on `/me/accounts` (`#880` / `PR #883`, `41bc9877`), and
  Give v49–v50 docs sync (`#881` / `PR #882`, `6a6a5c21`).

- **Give v51.1 (`#886`, Runtime-Driven Tingee Realtime Bank Copy & Dynamic
  `generateMetadata()`):** Give `main` merged `dev` through `PR #889` (merge
  commit `8f161c7035c278b19fbd675431a5e465aaa9b339`, Vercel deployment
  `dpl_5x6YV5sDs8cgcnywnxqTiAW6hHp1`, zero new database migrations, zero new
  environment variables, `$0` Vercel AI Gateway spend, `6,624/6,624` Vitest
  tests across `571` files, verified live on `https://give.vn`, `2026-12-18`),
  deploying runtime `TINGEE_ENABLED_BANKS` single-source-of-truth public copy
  (`tingee-public-copy.ts` + `public-copy.ts`) and dynamic `generateMetadata()`
  (`#886` / `PR #888`, `1a4f71a0`), with live Production SSR runtime proof of
  exact 15-bank / 4 real-account / 11 VA dynamic copy across `/`,
  `/don-vi-to-chuc`, `/gioi-thieu`, `/minh-bach`, and `/tro-ly`.

- **Give v52 (`#890`, `#892`–`#895`, M2 Tingee SLA Panel & CSV, `/minh-bach`
  `<60s` Coverage + Vercel Custom Metrics, Give Back `<60s` Pledge Polling &
  `StretchGoalProgressCard`):** Give `main` merged `dev` through `PR #900`
  (merge commit `86d72afd48326c1db64d2de32676ee7b6c9962e2`, Vercel deployment
  `dpl_BtHVdvKbadcHqJkvs6obbuQcX6LL`, zero new database migrations, zero new
  required environment variables, `$0` Vercel AI Gateway spend, `6,694/6,694`
  Vitest tests across `576` files, verified live on `https://give.vn`,
  `2026-12-18`), deploying Give v51–v51.1 docs sync (`#890` / `PR #891`,
  `46fc90be`), Give Back `StretchGoalProgressCard` & Safe-Mode-gated `<60s`
  pledge signal on `/chien-dich/[slug]` & `/dong-hanh` (`#895` / `PR #896`,
  `a630312c`), public `<60s` M2 realtime campaign coverage on `/minh-bach` &
  additive `ledger.json` fields + `@vercel/functions@^4.0.4` Custom Metrics on
  Tingee webhook & `reconcile-accounts` cron (`#893` / `PR #897`, `c6fe84e8`),
  caller-authenticated `dbAs` M2 Tingee live SLA health panel (7d/30d) &
  DDE-safe CSV export on `/admin/inbound` (`#892` / `PR #898`, `f28c2ae7`), and
  owner-only `GET /api/pledges/[code]/status` + visibility-aware
  `PledgeLiveStatus` `<60s` polling & instant receipt/`#khao-sat` reveal on
  `/me/pledges/[code]` (`#894` / `PR #899`, `2f9bf67b`).

- **Cross-Repo Production Closure (`#94`) & DOS Claw Production Pre-Staging
  (`#874`) (`2026-12-18`):**
  - Closed `DOS/Give#94` (`done:`) after confirming both halves of Give
    account-deletion protection are LIVE on Production: Step 1 Give DB
    tombstone trigger & `give.account_deletion_blockers(uuid)` (`DOS/DOS.Me#2255`
    -> Prod `DOS/DOS.Me#2259`, `da8fadd4`) and Step 2 DOS.Me deletion preflight,
    `DELETE /account` retry/409 blocker contract & `id.dos.me` UI
    (`DOS/DOS.Me#2769`, `PR #2772` -> Prod `PR #2786`, `aebfd99d`, LIVE on
    `https://id.dos.me` & `https://api.dos.me`).
  - Pre-staged `DOS/Give#874` (DOS Claw Production `give-prod` activation):
    EC P-256 `DOSCLAW_PRIVATE_KEY_PEM` (`kid: give-prod-2026-12`) stored
    encrypted in Vercel Production (`metados/give`) alongside
    `GIVE_ASSISTANT_SESSION_SECRET`; `DOS/DOS.Me#2967` (8
    `dosai.admin_app_chat_*_v1` RPCs for `DOS/DOS.Me#2965`) has merged to
    `DOS.Me` `dev`, while `parseDosClawConfig()` continues to fail closed into
    `deterministic_fallback` (`$0` Vercel AI Gateway spend) until
    `DOS/DOS.AI#10062` / `#7053` and `DOS.Me` Production promotion unblock
    Production `agent_id` & `grant_id` issuance.

- **Give v53 (`#901`–`#905`, CSR 1:1 Discovery Badges & Live Showcase,
  Standalone A4/PDF CSR 1:1 Impact Certificate, Embed Widget 2.0 & Give v52 Opus
  P2 Hardening):** Give `main` merged `dev` through `PR #911` (merge commit
  `3ef6f8bda51335bd667b72e42a093be557351fa7`, `dev` `b7ccd0bd`, Vercel
  deployment `dpl_5fU9RBeobegxekKu4pRosksHyq7G` in `sin1`, zero new database
  migrations, zero new environment variables, `$0` Vercel AI Gateway spend,
  `6,740/6,740` Vitest tests across `578` files, verified live on
  `https://give.vn`, `2026-12-18`; rollback target Give v52
  `dpl_BtHVdvKbadcHqJkvs6obbuQcX6LL` / `86d72afd`), deploying Give v52 LIVE docs
  sync (`#905` / `PR #906`, `6ad5d79f`), Give v52 Opus P2 hardening (parallel
  SLA batching cap `4` + fail-closed single RBAC check on `/admin/inbound`,
  `paidAt` -> `lastUpdatedAt` on `/api/pledges/[code]/status` &
  `PledgeLiveStatus`) (`#904` / `PR #907`, `a52bff08`), standalone A4/PDF CSR
  1:1 Impact Certificate (`/chien-dich/[slug]/doi-ung`) with dual SSR vector
  ledger QRs, exact `BigInt` cap/eligible/open/settled separation, honest
  zero-custody & non-tax-invoice disclaimers, `robots: noindex, nofollow`, and
  `print:hidden` cross-link from `/bao-cao` (`#902` / `PR #908`, `5fe4201c`),
  Embed Widget 2.0 (`/embed/[slug]` Safe-Mode-gated `<60s` badge, active
  `Đối ứng 1:1` chip, `"Sao kê công khai"` button with `@container/card` wrap
  safety) + hydration-safe lazy live `<iframe>` previews in `EmbedWidgetPanel`,
  `OrganizerEmbedDisclosure`, and `#lan-toa` (`#903` / `PR #909`, `d8f065ca`),
  and CSR 1:1 discovery badges on `/` & `/chien-dich` + live public-ledger CSR
  showcase (`#chien-dich-doi-ung`) on `/doanh-nghiep` via strictly anonymous
  `dbAs()`, `import "server-only"`, bounded concurrency `cap = 6`, and
  throw-on-error `unstable_cache` 180s TTL (`#901` / `PR #910`, `b7ccd0bd`).

### On Production (2026-12-19)

- **Give v54 (`#912`–`#916`, Interactive `<60s` & CSR 1:1 Walkthrough on
  `/trai-nghiem`, 4-Step Organizer Launch Readiness & Bank `<60s` Preview,
  Enhanced `/me/accounts` `AccountReadinessChecklist` & Give v53 P2 CSR
  Hardening):** Give `main` merged `dev` through `PR #922` (merge commit
  `6f024aed7a032a1ef1303d48c39f79455135a1eb`, `dev` `56433127`, Vercel
  Production deployment `dpl_3LL7tysC9un3PDXuS91jwtpd22Ce` at
  `https://give-j8gf61rzx-metados.vercel.app` in `sin1`, `● Ready`, zero new
  database migrations — `DOS/DOS.Me` `main` `3f60a6ae` unchanged, zero new
  required environment variables, `$0` Vercel AI Gateway spend, `6,758/6,758`
  Vitest tests across `579` files, verified live on `https://give.vn`,
  `2026-12-19`; rollback target Give v53 `dpl_5fU9RBeobegxekKu4pRosksHyq7G` /
  `3ef6f8bd`), deploying Give v53 LIVE docs sync (`#916` / `PR #917`,
  `f8ed33d8`), 4-step organizer launch readiness strip (`#lo-trinh`) on
  `/don-vi-to-chuc` + Safe-Mode-aware `<60s` vs 47-bank NAPAS compatibility
  preview on `/tao-chien-dich` Step 1 (`#913` / `PR #919`, `193cd8b8`), Give
  v53 P2 CSR ledger accounting alignment (`computePublicCsrShowcase`), strict
  `/chien-dich/[slug]/doi-ung` RPC error propagation
  (`fetchPublicCampaignSponsorMatchesStrict` + fail-closed `generateMetadata`),
  and active `1:1` `CampaignCard` badge gating (`remaining_cap_vnd > 0`, live &
  non-expired `give` campaigns) (`#914` / `PR #918`, `bed50a42`), enhanced
  4-step `AccountReadinessChecklist` on `/me/accounts` with Safe-Mode `<60s`
  guidance, direct vs VA & 47-bank `<InfoTip>`, contextual campaign CTAs, and
  progressive-disclosure Decree 93 details (`#915` / `PR #920`, `5671f23a`),
  and interactive client-only `<60s` auto-reconcile & CSR 1:1 walkthrough on
  `/trai-nghiem` (synthetic `GV-DEMO-901`..`920`, zero network/QR,
  Safe-Mode-aware bank scope, Tab 4 A4 CSR Certificate & Embed Widget 2.0
  highlights) (`#912` / `PR #921`, `56433127`).

- **Give v55 (`#923`–`#927`, Donor `<60s` Verification & Public Ledger Link,
  Workbench Launch Kit & Readiness `<60s` Guidance, Statement CSR 1:1
  Cross-Link & Empty-Ledger UX, and Give v54 P2 Hardening):** Give `main`
  merged `dev` through `PR #933` (merge commit
  `699a23b77316ea2bb593a5f9ba8e2cdae172ad97`, `dev` `619b3097`, Vercel
  Production deployment `dpl_2tKaSce42UwBej9SKs8mBVHajVMA` at
  `https://give-g11qxxw7n-metados.vercel.app` in `sin1`, `● Ready`, zero new
  database migrations — `DOS/DOS.Me` `main` `3f60a6ae` unchanged, zero new
  required environment variables, `$0` Vercel AI Gateway spend, `6,778/6,778`
  Vitest tests across `579` files, verified live on `https://give.vn`,
  `2026-12-19`; rollback target Give v54 `dpl_3LL7tysC9un3PDXuS91jwtpd22Ce` /
  `6f024aed`), deploying Give v54 LIVE docs sync (`#927` / `PR #928`,
  `b097b180`), Safe-Mode-gated `<60s` `RealtimeReconcileBadge` & live
  verification copy plus post-confirmation `"Xem trên sao kê công khai →"` link
  on `/donations/[code]` (public campaigns only, guest zero-PII & A4 receipt
  print isolation preserved) (`#924` / `PR #931`, `5561238a`), public CSR 1:1
  A4/PDF certificate cross-link (`/doi-ung`, anonymous `dbAs()`, fail-closed) &
  first-transfer empty-ledger guidance on `/chien-dich/[slug]/sao-ke` (`#926` /
  `PR #930`, `478ed10a`), Give v54 P2 hardening across `/doanh-nghiep` active
  CSR cap accounting (`status === "active" && remaining_cap_vnd > 0`),
  `/me/accounts` eligible-BIN link counting (`bankEligible`), and `/trai-nghiem`
  Safe-Mode copy + hiding Tab 4 CSR card on `back` projects (`#923` /
  `PR #929`, `a66c2cef`), and Safe-Mode `<60s` badge + outreach templates in
  `CampaignLaunchKitPanel` (`#lan-toa`) plus owner-only reconciliation mode
  guidance in `CampaignReadinessCard` on `/me/campaigns/[id]` (owners via
  `dbAs()`, strict `#264` co-organizer isolation preserved) (`#925` /
  `PR #932`, `619b3097`).

- **Give v56 (`#934`–`#937`, Tingee Runtime BIN Check & 4-State Workbench
  Readiness, `/doanh-nghiep` CSR Badge & `BigInt` Alignment, Give Back
  Empty-Ledger UX, and Give v55 LIVE Docs Sync):** Give `main` merged `dev`
  through `PR #942` (merge commit `d3640e7cb823505bca6d5b9e39544a30a7409076`,
  `dev` `c7640f65`, Vercel Production deployment
  `dpl_3tpyDderecAKbzDZUfGddsmjACf5` at
  `https://give-aporuyes1-metados.vercel.app` in `sin1`, `● Ready`, zero new
  database migrations — `DOS/DOS.Me` `main` `3f60a6ae` unchanged, zero new
  required environment variables, `$0` Vercel AI Gateway spend, `6,783/6,783`
  Vitest tests across `579` files, verified live on `https://give.vn`,
  `2026-12-19`; rollback target Give v55 `dpl_2tKaSce42UwBej9SKs8mBVHajVMA` /
  `699a23b7`), deploying Give v55 LIVE docs sync (`#937` / `PR #938`,
  `9961b464`), `/doanh-nghiep` `CsrShowcaseCampaignCard` exhausted-cap
  (`"Đã chạm trần đối ứng"`) & unreconciled-fulfilled (`"Chờ đối soát"`) badge
  alignment, `BigInt` showcase totals, and `partitionSponsorMatches`
  open-active-first ordering (`#935` / `PR #940`, `717a67cb`), Give Back
  empty-ledger CTA/copy & `encodeURIComponent(slug)` on
  `/chien-dich/[slug]/sao-ke` (`#936` / `PR #939`, `363bcebd`), and Tingee
  `TINGEE_ENABLED_BANKS` BIN verification in `public-status.ts`, 4-state
  owner-only `CampaignReadinessCard` differentiation (strict `#264`
  co-organizer isolation, `active`-only QR preview), and `/donations/[code]`
  lookup guard (`#934` / `PR #941`, `c7640f65`).

- **Give v57 (`#943`–`#945`, `/chien-dich/[slug]` Runtime BIN Check &
  `/me/campaigns/[id]` `bank_bin` Guards, `SponsorMatchCard` & `/doi-ung` CSR
  Badge Parity, and Give v56 LIVE Docs Sync):** Give `main` merged `dev` through
  `PR #949` (merge commit `deb4e95becbafc34b4524a51ef225b1da04f97bb`, `dev`
  `970ecc30`, Vercel Production deployment `dpl_9GD9cRFSaRJjJnGqqbHKygmvr5Fu` at
  `https://give-iade9dnzn-metados.vercel.app` in `sin1`, `● Ready`, zero new
  database migrations — `DOS/DOS.Me` `main` `3f60a6ae` unchanged, zero new
  required environment variables, `$0` Vercel AI Gateway spend, `6,791/6,791`
  Vitest tests across `579` files, verified live on `https://give.vn`,
  `2026-12-19`; rollback target Give v56 `dpl_3tpyDderecAKbzDZUfGddsmjACf5` /
  `d3640e7c`), deploying Give v56 LIVE docs sync (`#945` / `PR #946`,
  `b5707363`), `SponsorMatchCard` (primary, `others` list, footer disclosures) &
  `/chien-dich/[slug]/doi-ung` exhausted-cap (`"Đã chạm trần đối ứng"`,
  `neutral`, hiding calculator/CTA) and unreconciled-fulfilled (`"Chờ đối soát"`,
  `warning`, showing `matched_commitment_vnd`) badge parity with `/doanh-nghiep`
  while preserving exact `BigInt` A4/PDF totals (`#944` / `PR #947`,
  `79598be3`), and `/chien-dich/[slug]` `TINGEE_ENABLED_BANKS` BIN enforcement
  via `getPublicTingeeRealtimeSummary()` (zero extra DB queries, closing the
  final public surface gap) plus `/me/campaigns/[id]` `bank_bin` trimming,
  `boundTingeeLink.bank_bin` cross-check (`active` & `pending`), and
  `channel !== "crypto"` readiness hint guard with strict `#264` co-organizer
  isolation preserved (`#943` / `PR #948`, `970ecc30`).

- **Give v58 (`#950`–`#951`, Decree 93 Dossier `/bao-cao` & `.zip` Export CSR
  Badge Parity, and Give v57 LIVE Docs Sync):** Give `main` merged `dev` through
  `PR #954` (merge commit `53d25d4ac2739cd2b2a4af428fa63e6bd2559ad1`, `dev`
  `cfc60bae`, Vercel Production deployment `dpl_CvG3ne5nRvnvC2QpR9hMnjMinNRf` at
  `https://give-70c08zqq6-metados.vercel.app` in `sin1`, `● Ready`, 1m9s, zero
  new database migrations — `DOS/DOS.Me` `main` `6b8f59a0` LIVE with `#2949` &
  `#2965`/`PR #3044`, zero new required environment variables, `$0` Vercel AI
  Gateway spend, `6,795/6,795` Vitest tests across `579` files, verified live on
  `https://give.vn`, `2026-12-19`; rollback target Give v57
  `dpl_9GD9cRFSaRJjJnGqqbHKygmvr5Fu` / `deb4e95b`), deploying Give v57 LIVE docs
  sync (`#951` / `PR #952`, `4dce71b9`) and Decree 93 dossier
  (`campaign-dossier.ts`, `/chien-dich/[slug]/bao-cao`,
  `decree-93-dossier-files.ts` `.zip` export) exhausted-cap
  (`"Đã chạm trần đối ứng"`, `neutral`) and unreconciled-fulfilled
  (`"Chờ đối soát"`, `warning`) CSR badge & section parity with `/doanh-nghiep`,
  `SponsorMatchCard`, and `/chien-dich/[slug]/doi-ung` while preserving `BigInt`
  Decree 93 ledger math, explicit `0 ₫` reconciled settlements, and print styles
  (`#950` / `PR #953`, `cfc60bae`).

- **Give v59 (`#955`–`#957`, Decree 93 Dossier Null `remaining_cap_vnd` Guard &
  Open-Table Footnote, `/admin/matches` CSR Badge Parity & `BigInt` Summary
  Separation, and Give v58 LIVE Docs Sync):** Give `main` merged `dev` through
  `PR #961` (merge commit `0a41d8a10a2ed8dd243014eced9c180fcd627751`, `dev`
  `a6cfae6a`, Vercel Production deployment `dpl_cGHPDKtGaV2eTELGgxCnftPHyH5m` at
  `https://give-p9xgxn13z-metados.vercel.app` in `sin1`, `● Ready`, 1m3s, zero
  new database migrations — `DOS/DOS.Me` `main` `6b8f59a0` unchanged, zero new
  required environment variables, `$0` Vercel AI Gateway spend, `6,808/6,808`
  Vitest tests across `580` files, verified live on `https://give.vn`,
  `2026-12-19`; rollback target Give v58 `dpl_CvG3ne5nRvnvC2QpR9hMnjMinNRf` /
  `53d25d4a`), deploying Give v58 LIVE docs sync (`#957` / `PR #958`,
  `0f40f5e4`), Decree 93 dossier null/malformed `remaining_cap_vnd` guard
  (`remaining_cap_known: false`, shared dossier predicates) and accurate
  unreconciled open-table footnote on `/chien-dich/[slug]/bao-cao` & `.zip`
  `02-bao-cao-minh-bach.md` (`#955` / `PR #960`, `270ed405`), and
  `/admin/matches` (`SponsorMatchCard.tsx`, `AdminMatchesWorkbench.tsx`,
  `admin-matches-workbench.ts`) exhausted-cap (`"Đã chạm trần đối ứng"`,
  `neutral`) & unreconciled-fulfilled (`"Chờ đối soát"`, `warning` + callout)
  CSR badge parity, `BigInt` summary separation, priority & `verified_desc`
  sorting, explicit `0 ₫` reconciled settlement preservation, four-eyes guard,
  `dbAs()` caller auth, and DDE-safe CSV export (`#956` / `PR #959`,
  `a6cfae6a`).

- **Give v60 (`#962`–`#963`, Dedicated Give.vn Onboarding Emails
  `give_welcome` & `organizer_welcome`, `proxy.test.ts` 15s Timeout Flake Fix,
  and Give v59 LIVE Docs Sync):** Give `main` merged `dev` through `PR #966`
  (merge commit `91217b2c1e416726f0684f5e8bd2c59459a53a3e`, `dev` `07c96f61`,
  Vercel Production deployment `dpl_5nejgQQgHzgMQvJYsUQGp4wkxpKe` at
  `https://give-rhy9616nt-metados.vercel.app` in `sin1`, `● Ready`, 1m12s, `0`
  new required environment variables, `$0` Vercel AI Gateway spend,
  `6,822/6,822` Vitest tests across `582` files, `14/14` live routes HTTP 200
  verified on `https://give.vn`, `2026-12-19`; rollback target Give v59
  `dpl_cGHPDKtGaV2eTELGgxCnftPHyH5m` / `0a41d8a1`) alongside companion DB
  migration LIVE on Supabase Production (`gulptwduchsjcsbndmua`):
  **`DOS/DOS.Me#3060`** (`PR #3061` `69a50ab7` → isolated `selective-promotion`
  `PR #3063`, `DOS/DOS.Me` `main` `d887471b5985e1af7766cf13199b28ab91bcbdd1`,
  migration `20270120580000_give_welcome_emails.sql` +
  `give_welcome_emails.test.sql`, `39` pgTAP assertions, `5,099/5,099` total
  Give pgTAP tests across `69` suites, `0` failures;
  `give.enqueue_give_welcome_email()` &
  `give.enqueue_organizer_welcome_email()`, `SECURITY DEFINER`,
  `search_path=""`, `authenticated`-only, permanent idempotency surviving
  `purge_outbox`), deploying Give v59 LIVE docs sync (`#963` / `PR #964`,
  `e3117fd1`) and dedicated Give.vn onboarding emails (`give_welcome` &
  `organizer_welcome` via `Give <no-reply@give.vn>`, fail-open non-blocking
  Next.js 16 `after()` + `dbAs(token)` RPC triggers in `auth/callback`,
  `/tao-chien-dich`, and `/me/accounts`, plus `proxy.test.ts` 15s timeout flake
  fix, `#962` / `PR #965`, `07c96f61`).

- **Give v61 (`#967`–`#969`, `/admin/emails` Onboarding Email Summary, 1-Click
  Kind Filters & Safe Read-Only Preview, First-Time Organizer `<InfoTip>`
  Polish on `/tao-chien-dich` & `/me/accounts`, and Give v60 LIVE Docs Sync):**
  Give `main` merged `dev` through `PR #973` (merge commit
  `a182d71e4552399d311faf879b2bd20759975973`, `dev` `96668c45`, Vercel
  Production deployment `dpl_AbtQ6uhFNdZpYtX8gGYazThduqTm` at
  `https://give-e49kvrtnx-metados.vercel.app` in `sin1`, `● Ready`, 1m25s,
  aliased to `https://give.vn`, `0` new DB migrations, `0` new required
  environment variables, `$0` Vercel AI Gateway spend, `6,829/6,829` Vitest
  tests across `582` files, live smoke test verified on `https://give.vn`
  including unauthenticated `/admin/emails` RBAC gate, unsigned Tingee webhook
  HTTP `401`, and unauthenticated donation status HTTP `404`, `2026-12-20`;
  rollback target Give v60 `dpl_5nejgQQgHzgMQvJYsUQGp4wkxpKe` / `91217b2c`),
  deploying Give v60 LIVE + `DOS/DOS.Me#3060` LIVE docs sync (`#967` /
  `PR #970`, `d8c03140`), first-time organizer progressive-disclosure
  `<InfoTip>` polish on `/tao-chien-dich` & `/me/accounts` (`#969` / `PR #971`,
  `c445cf7a`), and `/admin/emails` onboarding email deliverability summary
  (`give_welcome` & `organizer_welcome`), 1-click kind filter chips (`0` extra
  DB queries, strict `isAdminOnlyStrict` RBAC), and collapsible `"server-only"`
  read-only template preview (`<iframe sandbox="" srcDoc={...}
referrerPolicy="no-referrer" />` + plain text fallback, `#968` / `PR #972`,
  `96668c45`).

- **Give v62 (`#974`–`#975` & `#874`, DOS Claw Direct Agent API Key (`dos_ag_*`)
  Support, Give v61 LIVE Docs Sync & DOS Claw Production LIVE on
  `https://give.vn`):** Give `main` merged `dev` through `PR #978` (merge commit
  `b212fa16b15633468583200584ac706f96f982a2`, `dev` `6c0de11d`, initial Vercel
  Production deployment `dpl_AXBp4ak5c57idBb16KuRPwqDFYPR` at
  `https://give-csdxuos0m-metados.vercel.app` in `sin1`, `● Ready`, 1m 2s;
  followed by Production redeploy `dpl_B7wLcYdThC7v2889oT8WzXfRhMPe` at
  `https://give-6exfcxvy3-metados.vercel.app`, `● Ready`, aliased to
  `https://give.vn`, after activating `DOSCLAW_AGENT_API_KEY` (Secret),
  `DOSCLAW_AGENT_ID` (`d1266d5c-ce11-46a2-9598-2e88717eac75`, Config), and
  `DOSCLAW_API_BASE_URL` (`https://api.dos.ai`, Config) alongside existing
  `GIVE_ASSISTANT_SESSION_SECRET`; `0` new DB migrations, `$0` Vercel AI Gateway
  spend, `6,842/6,842` Vitest tests across `582` files, `2026-12-20`; rollback
  target Give v61 `dpl_AbtQ6uhFNdZpYtX8gGYazThduqTm` / `a182d71e`), deploying
  Give v61 LIVE docs sync (`#975` / `PR #976`, `d9448fdf`) and dual-mode DOS
  Claw Direct Agent API Key (`dos_ag_*`) support alongside `/v1/apps` ES256
  OAuth (`#974` / `PR #977`, `6c0de11d`). Following the Production redeploy,
  **`#874`** was **CLOSED (`done:`, `2026-12-20`)** with DOS Claw Production
  Agent **`Give Assistant`** (`give-assistant`, `agent_id`:
  `d1266d5c-ce11-46a2-9598-2e88717eac75`, DOS.AI Org `Give`
  `ace28ba7-2ea0-46b6-9d01-4b0463d3b40b`, OpenClaw `Agent S`, Primary model
  `dos-ai/dos`, key `give-vn-production` masked prefix `dos_ag_1759...`) LIVE on
  `https://give.vn` with `$0` Vercel AI Gateway spend (live-verified
  `POST https://give.vn/api/assistant/sessions` HTTP `200` returning
  `provider: "dosclaw"` and `POST https://give.vn/api/assistant/messages` HTTP
  `200` SSE stream `runId: app-7fecb9322937d77c71472eae88330ebb`).

- **Give v63 (`#979`–`#980`, Unwrap `<untrusted_user_message>` Priming Envelope
  in `GET /api/assistant/events` History & Give v62 LIVE / `#874` DOS Claw LIVE
  Docs Sync):** Give `main` merged `dev` through `PR #983` (merge commit
  `ff596c904a0fe1d62147d2e4cf4bf4d038515102`, `dev` `866d881d`, Vercel
  Production deployment `dpl_6FZvniysdwsL1ZDPmVEvWmXAYoug` at
  `https://give-hw6jfpj38-metados.vercel.app` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `6,844/6,844` Vitest tests across
  `582` files, `2026-12-20`; rollback target Give v62 + DOS Claw LIVE
  `dpl_B7wLcYdThC7v2889oT8WzXfRhMPe` / `b212fa16`), deploying Give v62 LIVE +
  `#874` DOS Claw Production LIVE docs sync (`#980` / `PR #981`, `7a067fdb`) and
  `unwrapPrimedUserMessage` strictly on `role === "user"` events in
  `listAssistantSessionEvents()` (`#979` / `PR #982`, `866d881d`). Live-verified
  end-to-end on `https://give.vn`: `POST /api/assistant/sessions` → HTTP `200`
  (`provider: "dosclaw"`, `mode: "public"`), `POST /api/assistant/messages` →
  HTTP `200` SSE (`runId: app-0f9c7fbbd0dc1c15fe117b51174d8877`), and
  `GET /api/assistant/events` (`X-Give-Assistant-Session`) → HTTP `200` where
  `evt_1` (`role: "user"`) returned the exact clean user prompt with zero leaked
  internal priming instructions or `<untrusted_user_message>` tags while `evt_2`
  (`role: "assistant"`) remained intact.

- **Give v64 (`#984`–`#987`, `#992`, Clean `/trai-nghiem/[slug]` Demo URLs &
  Rich Showcase, DOSafe `detect-doc-forgery` Receipt & Voucher Verification,
  `/chien-dich/[slug]` Kickstarter/GoFundMe UX Upgrade & Give v63 LIVE Docs
  Sync):** Give `main` merged `dev` through `PR #994` (merge commit
  `5ed8e7f6d2420b0fa244f8dfcc58983c9b921972`, `dev` `f669ef73`, Vercel
  Production deployment `dpl_BfVmZMUvhmj6MvrwzqaUP3smynYC` in `sin1`, `● Ready`,
  aliased to `https://give.vn`; `0` new DB migrations, `0` new required
  environment variables, `$0` Vercel AI Gateway spend, `6,915/6,915` Vitest
  tests across `589` files, `2026-12-20`; rollback target Give v63
  `dpl_6FZvniysdwsL1ZDPmVEvWmXAYoug` / `ff596c90`), deploying Give v63 LIVE
  docs sync (`#987` / `PR #988`, `84d0efc4`), clean `/trai-nghiem/[slug]` demo
  URLs with 6 static slugs, legacy `?du-an=` `308` redirects, `sitemap.ts`, and
  enriched Story/TOC, Updates + modal, FAQ, Comments, and Recent/Top Supporters
  (`#984` / `PR #990`, `65962379`), DOSafe `POST /v1/dosafe/detect-doc-forgery`
  integration across disbursement proofs (`$0` Vercel AI Gateway when Vision OCR
  is disabled) and `/me/statements` (`POST /api/me/statements/verify-receipt` +
  `ReceiptForgeryVerifier.tsx`) with `summaryVi` 600-char alignment & defensive
  clamping (`#985` / `PR #991`, `c9d02558`; `#992` / `PR #993`, `f669ef73`), and
  the real public campaign `/chien-dich/[slug]` Kickstarter/GoFundMe UX upgrade
  (`#986` / `PR #989`, `c18d60c3`). Live-verified on `https://give.vn`:
  `/trai-nghiem/bua-com-vung-cao` HTTP `200`, legacy
  `/trai-nghiem?du-an=bua-com-vung-cao` HTTP `308` →
  `/trai-nghiem/bua-com-vung-cao`, unknown slug HTTP `404`/`noindex`,
  `/sitemap.xml` listing all 6 clean demo slug URLs,
  `POST /api/me/statements/verify-receipt` mounted with HTTP `401` +
  `Cache-Control: no-store` auth gate, and core public routes HTTP `200`.

- **Give v65 (`#995`–`#997`, Edge HTTP `308` Demo Redirect, Recent-Window Top
  Supporters Labels, DOSafe `referenceCodeMatches()` Boundary Hardening &
  Explicit `"timeout"` Coverage, and Give v64 LIVE Docs Sync):** Give `main`
  merged `dev` through `PR #1001` (merge commit
  `3f430866e0a3f7cb1047d016373602f90229979a`, `dev` `234643bd`, Vercel
  Production deployment `dpl_73D9zVQFLXyuVV5QJek5Gy8WyE8G` in `sin1`, `● Ready`,
  aliased to `https://give.vn`; `0` new DB migrations, `0` new required
  environment variables, `$0` Vercel AI Gateway spend, `6,920/6,920` Vitest
  tests across `589` files, `2026-12-20`; rollback target Give v64
  `dpl_BfVmZMUvhmj6MvrwzqaUP3smynYC` / `5ed8e7f6`), deploying Give v64 LIVE docs
  sync (`#995` / `PR #998`, `ba1de31e`), Edge HTTP `308` permanent redirect in
  `proxy.ts` (`demo-campaign-slugs.ts`, zero `Set-Cookie`) + recent-window
  `Lớn nhất gần đây` / `Top ủng hộ gần đây` labels in
  `FundingRailSupporters.tsx` (`#996` / `PR #999`, `02cb75d0`), and tightened
  `referenceCodeMatches()` boundary matching in `dosafe-doc-forgery.ts`,
  explicit `"timeout"` service status (`408`/`504`/`TimeoutError`/
  `timeoutSignal.aborted`) in `dosafe-client.ts`, and degraded-state +
  pre-upstream rate-limit coverage in `verify-receipt/route.test.ts` (`#997` /
  `PR #1000`, `234643bd`). Live-verified on `https://give.vn`:
  `GET /trai-nghiem?du-an=bua-com-vung-cao` → HTTP/2 `308`
  `Location: /trai-nghiem/bua-com-vung-cao` (zero `Set-Cookie`), legacy alias
  `GET /trai-nghiem?du-an=nuoc-sach-vung-cao-ban-may-demo` → HTTP/2 `308`
  `Location: /trai-nghiem/nuoc-sach-ban-may` (zero `Set-Cookie`),
  `/trai-nghiem/bua-com-vung-cao` HTTP `200`, and
  `POST /api/me/statements/verify-receipt` HTTP `401` +
  `Cache-Control: no-store`.

- **Give v66 (`#1002`, `#1003`, `#1006` & `#793`, Vietnamese `/quan-ly/*`
  Dashboard URLs + Edge HTTP `308` Redirects, Draft Decree 93/2021 Replacement
  Legal Watch Memo, Give v65 LIVE Docs Sync & Production 2-Admin Bootstrap
  Closed):** Give `main` merged `dev` through `PR #1008` (merge commit
  `8c883cd20afda0a6e49800a397251203812456de`, `dev` `e3e46019`, Vercel
  Production deployment `dpl_J6BNx4HcVPZP7FU3SmgEbkcSRHq8` in `sin1`, `● Ready`,
  aliased to `https://give.vn`; `0` new DB migrations, `0` new required
  environment variables, `$0` Vercel AI Gateway spend, `6,968/6,968` Vitest
  tests across `590` files, `2026-12-20`; rollback target Give v65
  `dpl_73D9zVQFLXyuVV5QJek5Gy8WyE8G` / `3f430866`), deploying Give v65 LIVE docs
  sync (`#1003` / `PR #1004`, `5c09bf71`), the draft Decree 93/2021 replacement
  legal watch memo (`docs/research/decree-93-replacement-watch.md` +
  `docs/Give-Technical-Design.md` Section 9 cross-references, `#1002` /
  `PR #1005`, `74aeaa13`), and Vietnamese `/quan-ly/*` localization of all 35
  addressable `/me/*` dashboard routes + Edge `GET`/`HEAD`-only HTTP `308`
  permanent redirects via `dashboard-routes.ts` & `proxy.ts` (`#1006` /
  `PR #1007`, `e3e46019`). Live-verified on `https://give.vn`: `GET /me` →
  HTTP/2 `308` `Location: /quan-ly`, `GET /me/accounts?tingee=returned` → HTTP/2
  `308` `Location: /quan-ly/tai-khoan?tingee=returned`,
  `GET /me/campaigns/40c9ff9a-b065-4150-ba93-e43d342fbc4b` → HTTP/2 `308`
  `Location: /quan-ly/chien-dich/40c9ff9a-b065-4150-ba93-e43d342fbc4b`, and
  `GET /me/statements` → HTTP/2 `308` `Location: /quan-ly/sao-ke` (all zero
  `Set-Cookie`), `POST /api/me/statements/verify-receipt` HTTP `401` +
  `Cache-Control: no-store` (`/api/me/*` untouched), and `/robots.txt`
  disallowing both `/quan-ly` and `/me`. Also closed **`#793`** (`done:`,
  `2026-12-20`) on Production after verifying end-to-end 2-admin bootstrap on
  `https://give.vn`: `joy@dos.ai` (`admin`) opened `/admin` and `/admin/roles`
  via DOS ID OAuth and granted `joy@joy.vn` (`moderator`) directly from the
  `/admin/roles` UI with `give.audit_log` recorded (`give.admins` on Production
  Supabase `gulptwduchsjcsbndmua` now has `2` rows: `1 admin` +
  `1 moderator`).

- **Give v67 (`#1009`, `#1010`, `#1013`, `#1014`, Honest Vietnamese DOSafe
  Entity Labels & Noisy Free-Text Org Filter, 3-Layer Organization Verification
  Engines, `DOS/DOS.Me#3084`/`#3083` Self-Serve Gatekeeper Workflow & Give v66
  LIVE Docs Sync):** Give `main` merged `dev` through `PR #1017` (merge commit
  `034c3fb5cc692c09f855606b20eca2bd87a90bbb`, `dev` `3acfc86a`, Vercel
  Production deployment `dpl_BwzG4JrxqwwzLS3SShqndEbsX4fm` in `sin1`, `● Ready`,
  aliased to `https://give.vn`; `0` new DB migrations, `0` new required
  environment variables, `$0` Vercel AI Gateway spend, `7,007/7,007` Vitest
  tests across `594` files, `2026-12-20`; rollback target Give v66
  `dpl_J6BNx4HcVPZP7FU3SmgEbkcSRHq8` /
  `8c883cd20afda0a6e49800a397251203812456de`), deploying honest Vietnamese
  DOSafe entity labels, neutral `Chưa thấy cảnh báo` badges, `"info"`
  `SignalSeverity`, and noisy free-text org lookup filtering (`#1009` /
  `PR #1011`, `d92ee75e`), adoption of the `DOS/DOS.Me#3084` Cross-Repo
  Self-Serve PR Gatekeeper workflow & `#3083` pgTAP auto-discovery (`#1010` /
  `PR #1012`, `751599f8`), Give v66 LIVE docs sync (`#1014` / `PR #1015`,
  `7d1788dd`), and the 3-Layer Organization Verification engines (client-safe
  `org-verification.ts` + `"server-only"` Layer 1 VietQR MST `tax-lookup.ts`,
  Layer 2A DNS TXT `domain-dns.ts`, and Layer 2B DOSafe GPKD forgery
  `license-verifier.ts`, `#1013` / `PR #1016`, `3acfc86a`).

- **Give v68 (`#1018`, `#1020`, `#1021`, MST Tax-ID Auto-Fill on
  `/tao-chien-dich`, 3-Layer Organization Verification Workbench on
  `/admin/ai-screening` & Give v67 Opus P2 Polish / Docs Sync):** Give `main`
  merged `dev` through `PR #1025` (merge commit
  `8f0002f9ca9d15ec55150947e8eb153eb5ce9c6e`, `dev` `b7e15747`, Vercel
  Production deployment `dpl_2GDuYRS3iJXLTzcoTv8Ta6xdTgJ1` in `sin1`, `● Ready`,
  aliased to `https://give.vn`; `0` new DB migrations, `0` new required
  environment variables, `$0` Vercel AI Gateway spend, `7,070/7,070` Vitest
  tests across `599` files, `2026-12-20`; rollback baseline Give v67
  `dpl_BwzG4JrxqwwzLS3SShqndEbsX4fm` /
  `034c3fb5cc692c09f855606b20eca2bd87a90bbb`), deploying Give v67 Opus P2
  polish & v67 LIVE docs sync (`#1018` / `PR #1019`, `ecb3fe0e`), MST tax-ID
  auto-fill on `/tao-chien-dich` + `POST /api/me/org-verification/tax-lookup`
  (`#1020` / `PR #1023`, `8c756d5f`), and the 3-Layer Organization Verification
  workbench (`OrgVerificationCard.tsx` + `/api/admin/org-verification/{check,verify-license}`)
  on `/admin/ai-screening` Tab 2 (`#1021` / `PR #1024`, `b7e15747`). Note:
  companion org-verification DB migrations `DOS/DOS.Me#3119` (`PR #3121`) and
  `DOS/DOS.Me#3124` (`PR #3127`, `b99e81d5`) are merged on `DOS/DOS.Me` `dev`
  (Beta Supabase branch only; Give v68 has zero Production DB dependency on
  them).

- **Give v69 (`#1026`, `#1027`, `#1028`, `#1032`, `#1033`, `#1034`, Complete
  6-Wave Non-Tech UX Overhaul across Admin, Home, Discovery, Campaign Detail,
  Accounts & AI Checker):** Give `main` merged `dev` through `PR #1038` (merge
  commit `aedad3ae68803f3bc6dc9385d8749bdc0a7c7c32`, `dev` `173ec557`, Vercel
  Production deployment `dpl_7cKR38y8FpPtym12weFyvU6Euiz8` in `sin1`, `● Ready`,
  aliased to `https://give.vn`; `0` new DB migrations, `0` new required
  environment variables, `$0` Vercel AI Gateway spend, `7,102/7,102` Vitest
  tests across `605` files, `2026-12-20`; rollback baseline Give v68
  `dpl_2GDuYRS3iJXLTzcoTv8Ta6xdTgJ1` /
  `8f0002f9ca9d15ec55150947e8eb153eb5ce9c6e`), deploying Wave 1A `/admin`
  3-cluster sidebar & `/admin/accounts` declutter (`#1026` / `PR #1031`,
  `96ece838`), Wave 1B plain-Vietnamese copy sweep, `<TrustLine>`, cleaner
  Home/Header/Cards & AST jargon guard (`#1027` / `PR #1030`, `183df15a`),
  Wave 1C focused `/tao-chien-dich` Step 1 & single `account_kind` checkbox
  (`#1028` / `PR #1029`, `340b6323`), Wave 2A 3-tap `DonateSheet`, minimal
  Funding Box, print-safe `<CampaignDisclosure>` & 4-tab `/trai-nghiem/[slug]`
  (`#1032` / `PR #1037`, `c3aa681d`), Wave 2B state-driven `"Bước tiếp theo"`
  card & progressive complexity on `/quan-ly/tai-khoan` (`#1033` / `PR #1035`,
  `cf3efef7`), and Wave 2C Zalo-style 1-box Smart AI Checker & neutral-safe
  Traffic-Light verdict on `/kiem-tra-ai` (`#1034` / `PR #1036`, `173ec557`).

### On Production (2026-12-21)

- **Give v70 (`#1022`, `#1039`, Decree 13 DOSafe `organization` Lookup Guard &
  Give v68+v69 Opus/Promo P2 Polish / v69 LIVE Docs Sync):** Give `main` merged
  `dev` through `PR #1042` (merge commit
  `941bfd316de3db33c22ef11268e65221468d30a9`, `dev` `f23a2d86`, Vercel
  Production deployment `dpl_TP42CN1MPZNoHr6ix99xLxfSG4wN` at
  `https://give-msjkp5wvn-metados.vercel.app` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `7,111/7,111` Vitest tests across
  `605` files, `2026-12-21`; rollback target Give v69
  `dpl_7cKR38y8FpPtym12weFyvU6Euiz8` /
  `aedad3ae68803f3bc6dc9385d8749bdc0a7c7c32`), deploying Give v68+v69
  Opus/Promo P2 polish & v69 LIVE docs sync (`#1039` / `PR #1040`, `f0745421`)
  and the Decree 13 `organizerKind` guard on DOSafe `organization` lookups
  (`#1022` / `PR #1041`, `f23a2d86`).

- **Give v71 (`#1043`, `#1045`, Speculation-Rules HTTP Header
  `/api/speculation-rules` & Give v70 Opus/CodeRabbit P2 Polish / v70 LIVE Docs
  Sync):** Give `main` merged `dev` through `PR #1047` (merge commit
  `4c146c6577324ae02f197def6550a4e8c5ccec4e`, `dev` `b9336a67`, Vercel
  Production deployment `dpl_Bf84Ui7xHNtZW5y3mD6hmk2s3CKL` at
  `https://give-kf2yhe0oh-metados.vercel.app` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `7,126/7,126` Vitest tests across
  `606` files, `2026-12-21`; rollback target Give v70
  `dpl_TP42CN1MPZNoHr6ix99xLxfSG4wN` /
  `941bfd316de3db33c22ef11268e65221468d30a9`), deploying Give v70
  Opus/CodeRabbit P2 polish & v70 LIVE docs sync (`#1043` / `PR #1044`,
  `55179968`) and out-of-band `Speculation-Rules` HTTP header delivery via
  `GET /api/speculation-rules` (`#1045` / `PR #1046`, `b9336a67`).

- **Give v72 (`#1048`–`#1053`, UX Waves 3A–3D, Growth & CSR Bridge & Give v71
  Opus/Promo P2 Polish / v71 LIVE Docs Sync):** Give `main` merged `dev`
  through `PR #1060` (merge commit `50374cd9a6f489c98caa57eddec98f2f1aa38762`,
  `dev` `1cdbf85e`, Vercel Production deployment
  `dpl_22JHWJKRNsomw7vz6UgZj1qd99PY` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `7,168/7,168` Vitest tests across
  `606` files, `2026-12-21`; rollback target Give v71
  `dpl_Bf84Ui7xHNtZW5y3mD6hmk2s3CKL` /
  `4c146c6577324ae02f197def6550a4e8c5ccec4e`), deploying UX Waves 3A–3D
  (`#1049`–`#1052` / `PR #1054`, `#1056`, `#1057`, `#1059`), Growth & CSR
  Bridge (`#1053` / `PR #1058`), and Give v71 Opus/Promo P2 polish & v71 LIVE
  docs sync (`#1048` / `PR #1055`, `b009d58c`).

- **Give v73 (`#1061`–`#1065`, UX Wave 3E Plain-Language Sweep, UX Waves
  4A–4C & Give v72 P2 Polish / v72 LIVE Docs Sync):** Give `main` merged `dev`
  through `PR #1071` (merge commit `05813e34f5a224d046957a204580de1e8530e1a1`,
  `dev` `5cf42fad`, Vercel Production deployment
  `dpl_HApgEvRjV3tcZMq6Gxs5t2fpTLU6` at
  `https://give-5lue8wsox-metados.vercel.app` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `7,196/7,196` Vitest tests across
  `609` files, `2026-12-21`; rollback target Give v72
  `dpl_22JHWJKRNsomw7vz6UgZj1qd99PY` /
  `50374cd9a6f489c98caa57eddec98f2f1aa38762`), deploying Give v72 P2 polish &
  v72 LIVE docs sync (`#1061` / `PR #1066`, `81980964`), UX Wave 3E
  plain-language sweep & AST guard expansion (`#1062` / `PR #1067`,
  `25da7ffa`), UX Wave 4A chat-first `/tro-ly` assistant with role tabs
  (`#1063` / `PR #1068`, `af9acacc`), UX Wave 4B guided disbursement next-step
  card & progressive-disclosure evidence flow (`#1064` / `PR #1069`,
  `d284a2fc`), and UX Wave 4C verified directory filter sheet & campaign-first
  organizer profile (`#1065` / `PR #1070`, `5cf42fad`).

- **Give v74 (`#1072`–`#1076`, UX Waves 5A–5D & Give v73 P2 Polish / v73 LIVE
  Docs Sync):** Give `main` merged `dev` through `PR #1082` (merge commit
  `f1c26ebce3ac616b69a0f7915aa9ed78341951a9`, `dev` `051fb331`, Vercel Production
  deployment `dpl_2Pq1pQTZiE17ePo1xAoivYctdz4p` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `7,238/7,238` Vitest tests across
  `611` files, `2026-12-21`; rollback target Give v73
  `dpl_HApgEvRjV3tcZMq6Gxs5t2fpTLU6` /
  `05813e34f5a224d046957a204580de1e8530e1a1`), deploying Give v73 P2 polish &
  v73 LIVE docs sync (`#1072` / `PR #1077`, `fc929f02`), UX Wave 5A guided
  unmatched reconciliation next-step card & progressive disclosure (`#1073` /
  `PR #1081`, `051fb331`), UX Wave 5B everyday-Vietnamese sweep & mobile
  tool-first polish for free organizer tools (`#1074` / `PR #1079`, `6c7b6bba`),
  UX Wave 5C campaign-first category discovery & mobile filter sheet (`#1075` /
  `PR #1078`, `8cce21ce`), and UX Wave 5D mobile-first supporter inbox &
  watchlist declutter (`#1076` / `PR #1080`, `e849dd5b`).

- **Give v75 (`#1083`–`#1087`, UX Waves 6A–6D & Give v74 P2 Polish / v74 LIVE
  Docs Sync):** Give `main` merged `dev` through `PR #1093` (merge commit
  `07661fdeb34082b4f4e1bc23c0cea60055a27b2f`, `dev` `9e0192d9`, Vercel Production
  deployment `dpl_HtXwQwN7kM5azpPw39PyyTiPRK4Z` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `7,262/7,262` Vitest tests across
  `612` files, `2026-12-21`; rollback target Give v74
  `dpl_2Pq1pQTZiE17ePo1xAoivYctdz4p` /
  `f1c26ebce3ac616b69a0f7915aa9ed78341951a9`), deploying Give v74 P2 polish &
  v74 LIVE docs sync (`#1083` / `PR #1091`, `9e0192d9`), UX Wave 6A
  plain-Vietnamese & scannable trust hub on `/gioi-thieu` and `/lien-he`
  (`#1084` / `PR #1088`, `810ef18c`), UX Wave 6B donor monthly giving & backer
  pledges hub polish (`#1085` / `PR #1090`, `fd0f354c`), UX Wave 6C organizer
  supporters & backer fulfillment workbench polish (`#1086` / `PR #1092`,
  `d69eb4fa`), and UX Wave 6D organizer profile hub, ambassador kit &
  co-organizer invite polish (`#1087` / `PR #1089`, `1b6df6c1`).

- **Give v76 (`#1094`–`#1098`, UX Waves 7A–7D & Give v75 P2 Polish / v75 LIVE
  Docs Sync):** Give `main` merged `dev` through `PR #1104` (merge commit
  `208a9b7fa1abb8339346c07952d2e42f1a3a9d74`, `dev` `5441bb29`, Vercel Production
  deployment `dpl_7MbnKLQaTa8tSpA9gRcKbrk98f8Q` in `sin1`, `● Ready`, aliased to
  `https://give.vn`; `0` new DB migrations, `0` new required environment
  variables, `$0` Vercel AI Gateway spend, `7,285/7,285` Vitest tests across
  `613` files, `2026-12-21`; rollback target Give v75
  `dpl_HtXwQwN7kM5azpPw39PyyTiPRK4Z` /
  `07661fdeb34082b4f4e1bc23c0cea60055a27b2f`), deploying Give v75 P2 polish &
  v75 LIVE docs sync (`#1094` / `PR #1100`, `f7e470b7`), UX Wave 7A
  plain-Vietnamese scannable legal & privacy trust hub on `/bao-mat`,
  `/dieu-khoan`, and `/email/unsubscribe` (`#1095` / `PR #1103`, `5441bb29`),
  UX Wave 7B plain-language Open Transparency Portal & progressive auditor
  disclosure on `/minh-bach` (`#1096` / `PR #1099`, `89447a28`), UX Wave 7C
  mobile-first backer pledge flow, updates hub & printable poster polish
  (`#1097` / `PR #1101`, `111bb5e2`), and UX Wave 7D action-first backer pledge
  detail, plain-language statement batch inspector & 1-tap annual report
  (`#1098` / `PR #1102`, `261314d4`).
