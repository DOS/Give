import type { Metadata } from "next"
import { cookies, headers } from "next/headers"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { cache } from "react"

import { AccountChanges } from "@/components/AccountChanges"
import {
  formatLatestPublicAccountTarget,
  PrintVerificationHeader,
  type PrintVerificationSummaryItem,
} from "@/components/campaign/PrintVerificationHeader"
import { MoneyTotals } from "@/components/MoneyTotals"
import { PublicEvidenceList } from "@/components/PublicEvidence"
import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { ShareButtons } from "@/components/ShareButtons"
import { DisbursementBreakdownCard } from "@/components/statement/DisbursementBreakdownCard"
import { StatementAiSummaryCard } from "@/components/statement/StatementAiSummaryCard"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Dropdown } from "@/components/ui/Dropdown"
import { EmptyState } from "@/components/ui/EmptyState"
import {
  CheckBadgeIcon,
  ChevronDownIcon,
  CloseIcon,
  CodeIcon,
  DownloadIcon,
  SearchIcon,
  ShieldIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PledgeStatusBadge } from "@/components/ui/PledgeStatusBadge"
import { RefCode } from "@/components/ui/RefCode"
import { FilterNav, TabNav } from "@/components/ui/Tabs"
import { TagLink } from "@/components/ui/Tag"
import { listPublicAccountChanges } from "@/lib/account-swaps"
import { siteOrigin } from "@/lib/auth/origin"
import { getSession, type Session } from "@/lib/auth/session"
import { campaignReportHref, ORGANIZER_KIND_LABELS } from "@/lib/campaign-dossier"
import {
  getCampaignBySlug,
  getPublicOrganizer,
  isPublicStatus,
  listCampaignStatementFreshness,
  listMilestones,
  type Milestone,
} from "@/lib/campaigns"
import { donationStatusLabel } from "@/lib/contributions"
import { csvFilenameSlug } from "@/lib/csv"
import { computeDecree93LedgerBigInt, sanitizeDecree93Origin } from "@/lib/decree-93-report"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { buildBreadcrumbListJsonLd, buildStatementDatasetJsonLd, safeJsonLd } from "@/lib/jsonld"
import { campaignStatementLedgerJsonHref } from "@/lib/public-json-exports"
import { SLUG_PATTERN } from "@/lib/slug"
import { listPublicCampaignSponsorMatches, type PublicCampaignSponsorMatch } from "@/lib/sponsor-matching"
import {
  categoryLabel,
  countActiveStatementFilters,
  counterpartyLabel,
  DISBURSEMENT_CATEGORIES,
  explainedNotDonation,
  formatStatementDateParam,
  getMoneyTotals,
  listPublicEvidence,
  listStatement,
  listStatementPairs,
  parseStatementParams,
  remainingAmount,
  returnedTransferText,
  STATEMENT_FILTER_LABELS,
  STATEMENT_FILTERS,
  STATEMENT_PAGE_SIZE,
  STATEMENT_SEARCH_MAX_LENGTH,
  statementExportHref,
  statementHref,
  type DisbursementCategory,
  type PublicEvidence,
  type StatementPair,
  type StatementRow,
  type StatementSearchFilters,
} from "@/lib/statement"
import { computeStatementBreakdown, fetchStatementBreakdownRows } from "@/lib/statement-breakdown"
import { dbAs, dbService } from "@/lib/supabase"
import { isTingeeConfigured } from "@/server/channels/tingee/config"
import { hasCampaignRealtimeReconcile } from "@/server/channels/tingee/public-status"
import { donationCookieToken, guestContribution, hostnameFrom } from "@/server/contributions"
import { isDonationCode } from "@/server/vietqr"

import { PrintStatementButton } from "./PrintStatementButton"
import { StatementCardExportButton } from "./StatementCardExportButton"
import { reportEvidence } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")

const CATEGORY_ENTRIES = Object.entries(DISBURSEMENT_CATEGORIES) as [DisbursementCategory, string][]

const EXPORT_MENU_ITEM_CLASS =
  "flex min-h-11 w-full items-center justify-start gap-2 rounded px-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-4 motion-reduce:transition-none"

interface StatementGvMatch {
  kind: "donation" | "pledge"
  reference_code: string
  status: string
  intended_amount: number
  received_amount: number
  created_at: string
}

type StatementGvLookupResult = { status: "matched"; match: StatementGvMatch } | { status: "private"; code: string }

/**
 * Zero-leak `GV…` quick lookup for `/chien-dich/[slug]/sao-ke` (DOS/Give#1052).
 *
 * `give.public_statement` intentionally never exposes `reference_code` so
 * anonymous donors remain protected under Decree 13. When a visitor enters a
 * valid `GV…` code in `?q=`, we verify ownership strictly via:
 * 1. The signed-in donor's own RLS-scoped contribution (`contributor_user_id`), or
 * 2. The visitor's httpOnly guest status-token cookie (constant-time hash check).
 *
 * Cross-campaign or unowned codes always resolve to `{ status: "private" }`
 * without leaking whether the code exists elsewhere.
 */
async function lookupOwnStatementCode(
  campaignId: string,
  code: string,
  session: Session | null
): Promise<StatementGvLookupResult> {
  if (session) {
    try {
      const { data, error } = await dbAs(session.accessToken)
        .from("contributions")
        .select("id, kind, campaign_id, intended_amount, received_amount, reference_code, status, created_at")
        .eq("reference_code", code)
        .eq("contributor_user_id", session.user.id)
        .eq("campaign_id", campaignId)
        .maybeSingle()
      if (!error && data) {
        const row = data as unknown as StatementGvMatch & { campaign_id: string }
        if (row.campaign_id === campaignId) {
          return {
            status: "matched",
            match: {
              kind: row.kind === "pledge" ? "pledge" : "donation",
              reference_code: row.reference_code,
              status: row.status,
              intended_amount: Number(row.intended_amount ?? 0),
              received_amount: Number(row.received_amount ?? 0),
              created_at: row.created_at,
            },
          }
        }
      }
    } catch {
      // Fail-open: never break public statement rendering if private lookup errors.
    }
  }

  try {
    const token = donationCookieToken(await cookies(), code, hostnameFrom((await headers()).get("host")))
    if (token) {
      const guest = await guestContribution(dbService(), code, token)
      if (guest && guest.campaign_id === campaignId) {
        return {
          status: "matched",
          match: {
            kind: "donation",
            reference_code: guest.reference_code,
            status: guest.status,
            intended_amount: Number(guest.intended_amount ?? 0),
            received_amount: Number(guest.received_amount ?? 0),
            created_at: guest.created_at,
          },
        }
      }
    }
  } catch {
    // Request headers/cookies unavailable (e.g., static render/unit test) or lookup failed -> private fallback.
  }

  return { status: "private", code }
}

/**
 * Route-scoped A4 portrait print stylesheet for `/chien-dich/[slug]/sao-ke`
 * (DOS/Give#768). Kept route-local so `globals.css` stays untouched while
 * forcing crisp dark-on-white ink, repeating table headers/footers, and
 * clean row/KPI page-break protection.
 */
const STATEMENT_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  .statement-print-root {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .statement-print-root thead {",
  "    display: table-header-group;",
  "  }",
  "  .statement-print-root tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  .statement-print-root tr,",
  "  .statement-print-root .statement-ledger-item {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  .statement-print-root h2,",
  "  .statement-print-root h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  .statement-print-root .statement-keep-together {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  .statement-print-root [data-disbursement-breakdown] {",
  "    break-inside: auto;",
  "    page-break-inside: auto;",
  "    overflow: visible !important;",
  "  }",
  "  .statement-print-root .overflow-x-auto,",
  '  .statement-print-root [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "  }",
  "  @supports selector(::details-content) {",
  "    .statement-print-root details[data-statement-row-details]::details-content {",
  "      display: block !important;",
  "      opacity: 1 !important;",
  "      block-size: auto !important;",
  "      content-visibility: visible !important;",
  "    }",
  "    .statement-print-root details[data-statement-row-details] > summary {",
  "      display: none;",
  "    }",
  "  }",
  "  @supports not selector(::details-content) {",
  "    .statement-print-root details[data-statement-row-details]:not([open]) {",
  "      display: none;",
  "    }",
  "    .statement-print-root details[data-statement-row-details]:not([open]) + [data-statement-row-print-fallback] {",
  "      display: block !important;",
  "    }",
  "  }",
  "}",
].join("\n")

function dateRangeLabel(from: string | null, to: string | null): string {
  if (from && to) {
    return from === to
      ? `Ngày ${formatStatementDateParam(from)}`
      : `Từ ${formatStatementDateParam(from)} đến ${formatStatementDateParam(to)}`
  }
  if (from) return `Từ ngày ${formatStatementDateParam(from)}`
  if (to) return `Đến ngày ${formatStatementDateParam(to)}`
  return ""
}

/**
 * Public statement of a campaign (design section 2.4): every transaction of
 * its receiving account, in and out, as an anonymous visitor reads it from
 * give.public_statement, with the evidence images of each explained
 * disbursement from give.public_disbursement_evidence. Only public campaigns
 * have one. The session only decides whether the report form is shown.
 */
const loadCampaign = cache(async (slug: string) => {
  if (!SLUG_PATTERN.test(slug) || slug.length > 80) return null
  const db = dbAs()
  const campaign = await getCampaignBySlug(db, slug)
  return campaign && isPublicStatus(campaign.status) ? { campaign, db } : null
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const loaded = await loadCampaign((await params).slug)
  if (!loaded) return { title: "Không tìm thấy" }
  const canonicalPath = `/chien-dich/${encodeURIComponent(loaded.campaign.slug)}/sao-ke`
  const ogImageUrl = `/chien-dich/${encodeURIComponent(loaded.campaign.slug)}/sao-ke/opengraph-image`
  const title = `Sao kê: ${loaded.campaign.title}`
  const description = "Mọi khoản tiền vào và ra của tài khoản nhận, kèm giải trình chi của người tổ chức."
  return {
    title,
    description,
    alternates: { canonical: canonicalPath },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title,
      description,
      url: canonicalPath,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: loaded.campaign.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  }
}

async function loadCampaignRealtimeReconcile(publicCampaignId: string): Promise<boolean> {
  if (!isTingeeConfigured()) return false
  try {
    return await hasCampaignRealtimeReconcile(dbService(), publicCampaignId)
  } catch (error: unknown) {
    console.error("statement page: realtime reconciliation status lookup failed", error)
    return false
  }
}

export default async function StatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const loaded = await loadCampaign((await params).slug)
  if (!loaded) notFound()
  const { campaign, db } = loaded
  const { filter, page, milestone, category, from, to, q } = parseStatementParams(await searchParams)
  const activeFilters: StatementSearchFilters = { milestone, category, from, to, q }
  const activeSearchCount = countActiveStatementFilters({ milestone, category, from, to, q })
  const hasAnyFilter = filter !== "all" || activeSearchCount > 0

  const [
    totals,
    { rows, total },
    session,
    accountChanges,
    milestones,
    breakdownRows,
    organizer,
    isRealtimeReconciled,
    sponsorMatches,
    statementFreshness,
  ] = await Promise.all([
    getMoneyTotals(db, campaign.id),
    listStatement(db, campaign.id, filter, page, activeFilters),
    getSession(),
    // A failed read hides the notice rather than the statement.
    listPublicAccountChanges(db, campaign.id).catch(() => []),
    listMilestones(db, campaign.id).catch(() => [] as Milestone[]),
    // Fail-open: a breakdown loader error hides the breakdown card without breaking the statement.
    fetchStatementBreakdownRows(db, campaign.id).catch(() => null),
    // Fail-open: public organizer card enriches the A4 verification letterhead without blocking statement reads.
    getPublicOrganizer(db, campaign.id).catch(() => null),
    // Fail-closed realtime (<60s) reconciliation status for this already-authorized public campaign (DOS/Give#879).
    loadCampaignRealtimeReconcile(campaign.id),
    // Fail-closed: public corporate sponsor matching rounds for `give` campaigns only via anonymous db (DOS/Give#926).
    campaign.type === "give"
      ? listPublicCampaignSponsorMatches(db, campaign.id).catch(() => [] as PublicCampaignSponsorMatch[])
      : Promise.resolve([] as PublicCampaignSponsorMatch[]),
    // Verified statement freshness for Dataset JSON-LD dateModified (DOS/Give#1162).
    listCampaignStatementFreshness(db, [campaign.id]).catch(() => new Map<string, string>()),
  ])
  if (!totals) notFound()
  const breakdown = breakdownRows
    ? computeStatementBreakdown(breakdownRows.rows, milestones, {
        isTruncated: breakdownRows.isTruncated,
        maxRows: breakdownRows.maxRows,
      })
    : null
  const pages = Math.max(1, Math.ceil(total / STATEMENT_PAGE_SIZE))
  // A stale link past the end (rows were explained since) goes to the last page.
  if (page > pages) redirect(statementHref(campaign.slug, filter, pages, activeFilters))
  const [evidence, pairs, gvLookup] = await Promise.all([
    listPublicEvidence(
      db,
      campaign.id,
      // Refund evidence is never public (it would name the donor); the view leaves it out too.
      rows.filter((row) => row.direction === "out" && row.explained && !row.is_refund).map((row) => row.id)
    ),
    // A failed read leaves out the other row's amount and day, not the returned-transfer note.
    listStatementPairs(db, campaign.id, rows).catch(() => new Map<string, StatementPair>()),
    q && isDonationCode(q.trim().toUpperCase())
      ? lookupOwnStatementCode(campaign.id, q.trim().toUpperCase(), session)
      : Promise.resolve(null as StatementGvLookupResult | null),
  ])
  const milestoneById = new Map(milestones.map((m) => [m.id, m.title]))
  const selectedMilestoneTitle = milestone ? (milestoneById.get(milestone) ?? "Mốc đã chọn") : null
  const showDisbursementFilters = filter === "all" || filter === "out"
  const showCategoryControl = showDisbursementFilters || category !== null
  const showMilestoneControl = (showDisbursementFilters && milestones.length > 0) || milestone !== null
  const hasAdvancedFilters = Boolean(milestone || category || from || to)
  const advancedFilterCount = (milestone ? 1 : 0) + (category ? 1 : 0) + (from || to ? 1 : 0)
  const formKey = [filter, milestone ?? "", category ?? "", from ?? "", to ?? "", q ?? ""].join("\0")
  const rangeText = dateRangeLabel(from, to)
  const printFilterParts: string[] = []
  if (filter !== "all") printFilterParts.push(STATEMENT_FILTER_LABELS[filter])
  if (selectedMilestoneTitle) printFilterParts.push(`Mốc: ${selectedMilestoneTitle}`)
  if (category) printFilterParts.push(`Danh mục: ${DISBURSEMENT_CATEGORIES[category]}`)
  if (rangeText) printFilterParts.push(rangeText)
  if (q) printFilterParts.push(`Từ khoá: “${q}”`)

  const loginHref = `/auth/login?return_path=${encodeURIComponent(statementHref(campaign.slug, filter, page, activeFilters))}`
  const exportHref = statementExportHref(campaign.slug, filter, activeFilters)
  const ledgerJsonHref = campaignStatementLedgerJsonHref(campaign.slug, filter, { ...activeFilters, q: null })
  const safeSlug = csvFilenameSlug(campaign.slug, "sao-ke")
  const canonicalPath = `/chien-dich/${encodeURIComponent(campaign.slug)}/sao-ke`
  const origin = siteOrigin()
  const resolvedOrigin = sanitizeDecree93Origin(origin)
  const canonicalUrl = `${resolvedOrigin}${canonicalPath}`
  const printedAtIso = new Date().toISOString()
  const printedAt = formatDateTime(printedAtIso)
  const campaignPath = `/chien-dich/${encodeURIComponent(campaign.slug)}`
  const lastStatementAt = statementFreshness.get(campaign.id) ?? null
  const statementJsonLd = buildStatementDatasetJsonLd({
    origin,
    slug: campaign.slug,
    title: campaign.title,
    organizer: organizer
      ? {
          displayName: organizer.display_name,
          kind: organizer.kind,
          handle: organizer.handle,
        }
      : null,
    dateModified: lastStatementAt,
    exportPath: statementExportHref(campaign.slug, "all"),
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(origin, [
    { name: "Trang chủ", path: "/" },
    { name: "Khám phá", path: "/chien-dich" },
    { name: campaign.title, path: campaignPath },
    { name: "Sao kê", path: canonicalPath },
  ])

  const printContextParts: string[] = []
  if (printFilterParts.length > 0) printContextParts.push(`Bộ lọc: ${printFilterParts.join(" · ")}`)
  if (pages > 1) printContextParts.push(`Trang ${page}/${pages} (${rows.length}/${total} giao dịch)`)

  const printSummaryItems: PrintVerificationSummaryItem[] = [
    { label: "Đã nhận", value: formatVnd(totals.paid_amount) },
    { label: "Đã chi", value: formatVnd(totals.disbursed_amount) },
    { label: "Đã hoàn", value: formatVnd(totals.refunded_amount) },
    { label: "Còn lại", value: formatVnd(remainingAmount(totals)) },
    ...(totals.unexplained_out_count > 0
      ? [
          {
            label: "Chưa giải trình",
            value: `${formatVnd(totals.unexplained_out_amount)} (${totals.unexplained_out_count} khoản)`,
            tone: "warning" as const,
          },
        ]
      : []),
  ]
  const statementShareLedger = computeDecree93LedgerBigInt({ totals })

  return (
    <div className="statement-print-root container-page pt-6 pb-16 sm:pt-8 lg:pb-24 print:pt-0 print:pb-0">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(statementJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      <style data-statement-print-css>{STATEMENT_A4_PRINT_CSS}</style>
      <PrintVerificationHeader
        variant="statement"
        campaignSlug={campaign.slug}
        campaignTitle={campaign.title}
        organizerName={organizer?.display_name ?? null}
        organizerVerified={organizer?.verification_status === "verified"}
        organizerMeta={organizer ? ORGANIZER_KIND_LABELS[organizer.kind] : null}
        receivingAccountMasked={formatLatestPublicAccountTarget(accountChanges)}
        printedAtText={printedAt}
        printedAtIso={printedAtIso}
        origin={resolvedOrigin}
        canonicalUrl={canonicalUrl}
        contextNote={printContextParts.length > 0 ? printContextParts.join(" · ") : null}
        summaryItems={printSummaryItems}
      />
      <p className="min-w-0 print:hidden">
        <Link
          href={`/chien-dich/${campaign.slug}`}
          className="-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm break-words text-muted hover:text-fg hover:underline"
        >
          <span aria-hidden>←</span>
          {campaign.title}
        </Link>
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <h1 className="text-h1-phone tracking-tight sm:text-h1">Sao kê chiến dịch</h1>
        <div className="flex flex-wrap items-center gap-3 print:hidden" data-statement-export-menu>
          <Dropdown
            title="Xuất & in sao kê"
            panelClassName="md:right-0 md:left-auto"
            summary={
              <>
                <DownloadIcon width={16} height={16} aria-hidden />
                <span>Xuất &amp; in sao kê</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  aria-hidden
                  className="text-muted transition-transform duration-150 group-open/dropdown:rotate-180 motion-reduce:transition-none"
                />
              </>
            }
          >
            <div className="flex flex-col gap-1">
              <Link href={campaignReportHref(campaign.slug)} className={EXPORT_MENU_ITEM_CLASS}>
                <ShieldIcon width={16} height={16} aria-hidden className="shrink-0 text-muted" />
                <span>Báo cáo NĐ 93 (A4/PDF)</span>
              </Link>
              {sponsorMatches.length > 0 && (
                <Link
                  href={`/chien-dich/${encodeURIComponent(campaign.slug)}/doi-ung`}
                  data-statement-csr-certificate-link
                  className={`${EXPORT_MENU_ITEM_CLASS} print:hidden`}
                >
                  <CheckBadgeIcon width={16} height={16} aria-hidden className="shrink-0 text-muted" />
                  <span>Chứng nhận CSR 1:1 (A4/PDF)</span>
                </Link>
              )}
              <a href={exportHref} download={`sao-ke-${safeSlug}.csv`} className={EXPORT_MENU_ITEM_CLASS}>
                <DownloadIcon width={16} height={16} aria-hidden className="shrink-0 text-muted" />
                <span>Tải CSV sao kê</span>
              </a>
              <a
                href={ledgerJsonHref}
                target="_blank"
                rel="noopener noreferrer"
                data-statement-ledger-json-link
                data-no-prefetch=""
                className={EXPORT_MENU_ITEM_CLASS}
              >
                <CodeIcon width={16} height={16} aria-hidden className="shrink-0 text-muted" />
                <span className="min-w-0">
                  <span>Dữ liệu JSON sao kê</span>
                  {q && (
                    <span className="block text-xs font-normal text-muted" data-statement-ledger-json-q-note>
                      Bỏ qua từ khóa tìm kiếm
                    </span>
                  )}
                </span>
              </a>
              <PrintStatementButton menuItem />
            </div>
          </Dropdown>
          <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center px-1 text-sm link">
            Kiểm tra sao kê →
          </Link>
        </div>
      </div>
      <TabNav
        label="Nội dung chiến dịch"
        className="mt-6 print:hidden"
        items={[
          { href: `/chien-dich/${campaign.slug}`, label: "Câu chuyện", current: false },
          { href: statementHref(campaign.slug, "all"), label: "Sao kê", current: filter !== "in" },
          {
            href: statementHref(campaign.slug, "in"),
            label: campaign.type === "give" ? "Người ủng hộ" : "Người đồng hành",
            current: filter === "in",
          },
        ]}
      />
      <div
        data-statement-trust-strip
        className="mt-4 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 text-sm text-muted print:hidden"
      >
        {isRealtimeReconciled && <RealtimeReconcileBadge showInfoTip />}
        <span className="inline-flex items-center gap-1.5 text-fg">
          <ShieldIcon width={16} height={16} aria-hidden className="shrink-0 text-primary" />
          <span>Give không giữ tiền · Sao kê gốc từ tài khoản nhận, ẩn thông tin cá nhân theo NĐ 13.</span>
        </span>
        <InfoTip label="Giải thích nguyên tắc sao kê công khai và bảo vệ dữ liệu cá nhân">
          Đây là bản sao sao kê tài khoản nhận của chiến dịch. Give không giữ tiền và không sửa số liệu: mỗi khoản chi
          do người tổ chức tự giải trình, kèm ảnh chứng từ. Tiền vào hiện tên hiển thị người ủng hộ đã chọn, hoặc
          &quot;Ẩn danh&quot;; tên chủ tài khoản ngân hàng, số tài khoản của người ủng hộ và nội dung chuyển khoản không
          được công khai.
        </InfoTip>
      </div>

      {/* Detail page, 8/4 (DESIGN.md 2.2): the figures come first on phones, beside the rows from 1024px. */}
      <div className="mt-8 flex flex-col gap-8 lg:grid lg:grid-cols-12 lg:gap-x-6 print:mt-0 print:block print:space-y-6">
        <div className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:self-start print:static">
          <div className="statement-keep-together print:break-inside-avoid" data-statement-kpi-totals>
            <MoneyTotals totals={totals} />
          </div>
          {accountChanges.length > 0 && (
            <div className="statement-keep-together print:break-inside-avoid" data-statement-account-changes>
              <AccountChanges changes={accountChanges} />
            </div>
          )}
          <section
            aria-label="Chia sẻ sao kê công khai"
            data-statement-share
            className="space-y-3 card p-4 print:hidden"
          >
            <p className="text-sm font-semibold text-fg">Chia sẻ sao kê công khai</p>
            <ShareButtons
              path={canonicalPath}
              title={`Sao kê: ${campaign.title}`}
              origin={origin}
              campaignId={campaign.id}
              shareText={`Xem sao kê công khai và chứng từ giải ngân của chiến dịch "${campaign.title}" trên Give.`}
              statementCaption={{
                title: campaign.title,
                slug: campaign.slug,
                variant: "statement",
                asset: statementShareLedger.asset,
                paidVnd: statementShareLedger.paidVnd.toString(),
                disbursedVnd: statementShareLedger.disbursedVnd.toString(),
                refundedVnd: statementShareLedger.refundedVnd.toString(),
                remainingVnd: statementShareLedger.remainingVnd.toString(),
                unexplainedOutCount: statementShareLedger.unexplainedOutCount,
                unexplainedOutVnd: statementShareLedger.unexplainedOutVnd.toString(),
                explainedPercent: statementShareLedger.disbursementsExplainedPercent,
                isReconciled: statementShareLedger.isReconciled,
              }}
            />
            <StatementCardExportButton
              className="sm:flex sm:w-full"
              input={{
                campaignTitle: campaign.title,
                slug: campaign.slug,
                organizerName: organizer?.display_name ?? null,
                organizerVerified: organizer?.verification_status === "verified",
                organizerKindLabel: organizer ? ORGANIZER_KIND_LABELS[organizer.kind] : null,
                isReconciled: statementShareLedger.isReconciled,
                asset: statementShareLedger.asset,
                isNonVndCampaign: statementShareLedger.isNonVndCampaign,
                excludedNonVndCount: breakdown?.excludedNonVndCount ?? null,
                paidVnd: statementShareLedger.paidVnd.toString(),
                disbursedVnd: statementShareLedger.disbursedVnd.toString(),
                refundedVnd: statementShareLedger.refundedVnd.toString(),
                remainingVnd: statementShareLedger.remainingVnd.toString(),
                explainedOutVnd: statementShareLedger.explainedOutVnd.toString(),
                unexplainedOutVnd: statementShareLedger.unexplainedOutVnd.toString(),
                unexplainedOutCount: statementShareLedger.unexplainedOutCount,
                disbursementsExplainedPercent: statementShareLedger.disbursementsExplainedPercent,
                lastStatementAt,
                generatedAt: printedAtIso,
                origin: resolvedOrigin,
              }}
            />
          </section>
        </div>

        <div className="min-w-0 space-y-6 lg:col-span-8 lg:row-start-1">
          <StatementAiSummaryCard request={{ mode: "public_campaign", slug: campaign.slug }} headingLevel="h2" />
          {breakdown && (
            <DisbursementBreakdownCard
              slug={campaign.slug}
              breakdown={breakdown}
              activeFilter={filter}
              activeCategory={category}
              activeMilestone={milestone}
            />
          )}
          <section className="min-w-0" aria-labelledby="statement-heading">
            <h2 id="statement-heading" className="sr-only">
              Giao dịch
            </h2>

            <form
              key={formKey}
              action={`/chien-dich/${campaign.slug}/sao-ke`}
              method="get"
              role="search"
              aria-label="Tìm kiếm và lọc sao kê"
              data-statement-quick-lookup
              className="space-y-4 card p-4 sm:p-6 print:hidden"
            >
              {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
              <div className="min-w-0">
                <label htmlFor="statement-q" className="label">
                  Tìm khoản ủng hộ của tôi
                </label>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
                  <div className="relative min-w-0 flex-1">
                    <SearchIcon
                      className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
                      aria-hidden
                    />
                    <input
                      id="statement-q"
                      name="q"
                      type="search"
                      defaultValue={q ?? ""}
                      maxLength={STATEMENT_SEARCH_MAX_LENGTH}
                      enterKeyHint="search"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="Tìm mã ủng hộ GV… hoặc tên của bạn"
                      className="field pl-10"
                    />
                  </div>
                  <button type="submit" className={buttonClass({ variant: "primary", className: "shrink-0 sm:px-5" })}>
                    Tìm kiếm
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <p className="text-muted tabular-nums">{COUNT.format(total)} giao dịch</p>
                {hasAnyFilter && (
                  <Link href={statementHref(campaign.slug, "all")} className="inline-flex min-h-11 items-center link">
                    Xoá bộ lọc
                  </Link>
                )}
              </div>

              <details
                className="group/adv border-t border-border pt-3"
                open={hasAdvancedFilters || undefined}
                data-statement-advanced-filters
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-medium text-muted transition-colors duration-150 hover:text-fg motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                  <span>
                    Lọc nâng cao theo ngày, danh mục hoặc mốc
                    {advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ""}
                  </span>
                  <ChevronDownIcon
                    width={16}
                    height={16}
                    aria-hidden
                    className="shrink-0 text-muted transition-transform duration-150 group-open/adv:rotate-180 motion-reduce:transition-none"
                  />
                </summary>

                <div className="mt-4 space-y-4">
                  {(showCategoryControl || showMilestoneControl) && (
                    <div
                      className={
                        showCategoryControl && showMilestoneControl
                          ? "grid gap-4 sm:grid-cols-2 [&>*]:min-w-0"
                          : "grid gap-4 [&>*]:min-w-0"
                      }
                    >
                      {showCategoryControl && (
                        <div>
                          <label htmlFor="statement-category" className="label">
                            Danh mục chi
                          </label>
                          <select
                            id="statement-category"
                            name="category"
                            className="field"
                            defaultValue={category ?? ""}
                          >
                            <option value="">Tất cả danh mục</option>
                            {CATEGORY_ENTRIES.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {showMilestoneControl && (
                        <div>
                          <label htmlFor="statement-milestone" className="label">
                            Mốc mục tiêu
                          </label>
                          <select
                            id="statement-milestone"
                            name="milestone"
                            className="field"
                            defaultValue={milestone ?? ""}
                          >
                            <option value="">Tất cả mốc mục tiêu</option>
                            {milestones.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.title}
                              </option>
                            ))}
                            {milestone && !milestoneById.has(milestone) && (
                              <option value={milestone}>Mốc đã chọn</option>
                            )}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                    <div>
                      <label htmlFor="statement-from" className="label">
                        Từ ngày
                      </label>
                      <input id="statement-from" name="from" type="date" className="field" defaultValue={from ?? ""} />
                    </div>
                    <div>
                      <label htmlFor="statement-to" className="label">
                        Đến ngày
                      </label>
                      <input id="statement-to" name="to" type="date" className="field" defaultValue={to ?? ""} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button type="submit" className={buttonClass({ variant: "secondary" })}>
                      Áp dụng bộ lọc
                    </button>
                  </div>
                </div>
              </details>
            </form>

            <FilterNav
              label="Lọc giao dịch"
              className="mt-4 print:hidden"
              items={STATEMENT_FILTERS.map((value) => ({
                href: statementHref(
                  campaign.slug,
                  value,
                  1,
                  value === "in" || value === "unexplained"
                    ? { ...activeFilters, milestone: null, category: null }
                    : activeFilters
                ),
                label: STATEMENT_FILTER_LABELS[value],
                current: filter === value,
                count: value === "unexplained" ? totals.unexplained_out_count : undefined,
              }))}
            />

            {activeSearchCount > 0 && (
              <div
                className="mt-4 flex flex-wrap items-center gap-2 text-sm print:hidden"
                aria-label="Bộ lọc đang áp dụng"
              >
                <span className="text-muted tabular-nums">Đang lọc ({activeSearchCount}):</span>
                {milestone && selectedMilestoneTitle && (
                  <TagLink
                    href={statementHref(campaign.slug, filter, 1, { ...activeFilters, milestone: null })}
                    aria-label={`Bỏ lọc mốc ${selectedMilestoneTitle}`}
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">Mốc: {selectedMilestoneTitle}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {category && (
                  <TagLink
                    href={statementHref(campaign.slug, filter, 1, { ...activeFilters, category: null })}
                    aria-label={`Bỏ lọc danh mục ${DISBURSEMENT_CATEGORIES[category]}`}
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">Danh mục: {DISBURSEMENT_CATEGORIES[category]}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {rangeText && (
                  <TagLink
                    href={statementHref(campaign.slug, filter, 1, { ...activeFilters, from: null, to: null })}
                    aria-label="Bỏ lọc khoảng thời gian"
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">{rangeText}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {q && (
                  <TagLink
                    href={statementHref(campaign.slug, filter, 1, { ...activeFilters, q: null })}
                    aria-label={`Bỏ tìm “${q}”`}
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">“{q}”</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                <Link href={statementHref(campaign.slug, filter)} className="inline-flex min-h-11 items-center link">
                  Xoá tất cả
                </Link>
              </div>
            )}

            {gvLookup?.status === "matched" && (
              <div className="mt-4 print:hidden" data-statement-gv-lookup="matched">
                <Callout
                  tone={gvLookup.match.status === "received" || gvLookup.match.status === "paid" ? "success" : "info"}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">Đã tìm thấy khoản ủng hộ của bạn</span>
                    {gvLookup.match.kind === "pledge" ? (
                      <PledgeStatusBadge status={gvLookup.match.status} />
                    ) : (
                      <Badge tone={gvLookup.match.status === "received" ? "brand" : "warning"} wrap>
                        {donationStatusLabel(gvLookup.match.status)}
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-fg tabular-nums">
                    Mã <RefCode>{gvLookup.match.reference_code}</RefCode>
                    {" · "}
                    {gvLookup.match.status === "received" || gvLookup.match.status === "paid"
                      ? `Đã ghi nhận ${formatVnd(gvLookup.match.received_amount)}`
                      : `Dự định ${formatVnd(gvLookup.match.intended_amount)}`}
                    {" · "}
                    {formatDate(gvLookup.match.created_at)}
                  </p>
                  <p className="text-sm text-muted">
                    Mã GV luôn được giữ riêng tư trên sao kê công khai để bảo vệ người ủng hộ ẩn danh; chỉ mình bạn thấy
                    kết quả đối chiếu này.
                  </p>
                  <p>
                    <Link
                      href={
                        gvLookup.match.kind === "pledge"
                          ? `/quan-ly/ung-ho/${encodeURIComponent(gvLookup.match.reference_code)}`
                          : `/donations/${encodeURIComponent(gvLookup.match.reference_code)}`
                      }
                      className="inline-flex min-h-11 items-center text-sm link font-semibold"
                    >
                      Xem chi tiết &amp; biên nhận →
                    </Link>
                  </p>
                </Callout>
              </div>
            )}

            {gvLookup?.status === "private" && (
              <div className="mt-4 print:hidden" data-statement-gv-lookup="private">
                <Callout tone="neutral">
                  <p className="font-semibold text-fg">
                    Mã <RefCode>{gvLookup.code}</RefCode> được giữ riêng tư trên sao kê công khai
                  </p>
                  <p className="text-sm text-muted">
                    Để bảo vệ người ủng hộ ẩn danh, sao kê công khai không hiển thị mã chuyển khoản GV của người khác.{" "}
                    {session ? (
                      <>
                        Nếu mã này thuộc về bạn ở chiến dịch khác hoặc một tài khoản khác, bạn có thể kiểm tra trong{" "}
                        <Link href="/quan-ly/dong-gop" className="link">
                          Ủng hộ của tôi
                        </Link>{" "}
                        hoặc mở lại liên kết theo dõi đã lưu.
                      </>
                    ) : (
                      <>
                        Hãy{" "}
                        <Link href={loginHref} className="link">
                          đăng nhập tài khoản đã tạo mã
                        </Link>{" "}
                        hoặc mở liên kết theo dõi đã lưu khi chuyển khoản. Bạn cũng có thể tìm theo tên hiển thị công
                        khai của mình trên sao kê.
                      </>
                    )}
                  </p>
                </Callout>
              </div>
            )}

            {rows.length === 0 ? (
              gvLookup ? null : activeSearchCount > 0 ? (
                <EmptyState
                  title="Không có giao dịch nào khớp bộ lọc"
                  icon={<SearchIcon width={40} height={40} />}
                  action={
                    <Link
                      href={statementHref(campaign.slug, "all")}
                      className={buttonClass({ variant: "secondary", className: "print:hidden" })}
                    >
                      Xoá bộ lọc
                    </Link>
                  }
                >
                  Thử từ khoá ngắn hơn, đổi khoảng ngày hoặc bỏ bớt bộ lọc.
                </EmptyState>
              ) : filter === "all" ? (
                <div data-statement-empty-state>
                  <EmptyState
                    title="Chưa có giao dịch nào trong sao kê"
                    action={
                      campaign.status === "live" ? (
                        <Link
                          href={`/chien-dich/${encodeURIComponent(campaign.slug)}`}
                          className={buttonClass({ variant: "secondary", className: "print:hidden" })}
                        >
                          {campaign.type === "back"
                            ? "Về trang dự án để đồng hành →"
                            : "Về trang chiến dịch để ủng hộ →"}
                        </Link>
                      ) : undefined
                    }
                  >
                    {campaign.type === "back"
                      ? isRealtimeReconciled
                        ? "Khi dự án đạt mục tiêu và mở đợt thu VietQR, các khoản chuyển khoản đã xác minh sẽ tự động hiện công khai trên sao kê trong vòng <60 giây."
                        : "Khi dự án đạt mục tiêu và mở đợt thu VietQR, các khoản chuyển khoản đã xác minh sẽ hiện công khai ngay khi người tổ chức tải lên sao kê ngân hàng của dự án."
                      : isRealtimeReconciled
                        ? "Các khoản chuyển khoản VietQR đúng mã đối chiếu GV sẽ tự động hiện trên sao kê trong vòng <60 giây."
                        : "Các giao dịch sẽ hiện công khai ngay khi người tổ chức tải lên sao kê ngân hàng của chiến dịch."}
                  </EmptyState>
                </div>
              ) : (
                <p className="mt-6 text-muted">
                  {filter === "unexplained"
                    ? "Không có khoản chi nào chưa giải trình."
                    : "Chưa có giao dịch nào trong sao kê."}
                </p>
              )
            ) : (
              <ol className="mt-6 divide-y divide-border card">
                {rows.map((row, index) => (
                  <StatementItem
                    key={row.id}
                    row={row}
                    deferOffscreen={index >= 6}
                    evidence={evidence.get(row.id) ?? []}
                    pair={pairs.get(row.id) ?? null}
                    milestoneTitle={row.milestone_id ? (milestoneById.get(row.milestone_id) ?? null) : null}
                    report={session ? reportEvidence : null}
                    loginHref={loginHref}
                  />
                ))}
              </ol>
            )}

            {pages > 1 && (
              <nav className="mt-6 flex items-center justify-between gap-3 print:hidden" aria-label="Trang">
                {page > 1 ? (
                  <Link
                    href={statementHref(campaign.slug, filter, page - 1, activeFilters)}
                    className={buttonClass({ variant: "secondary" })}
                  >
                    ← Mới hơn
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-muted tabular-nums">
                  Trang {page} / {pages}
                </span>
                {page < pages ? (
                  <Link
                    href={statementHref(campaign.slug, filter, page + 1, activeFilters)}
                    className={buttonClass({ variant: "secondary" })}
                  >
                    Cũ hơn →
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </section>
        </div>
      </div>

      <footer
        data-statement-print-footer
        className="statement-keep-together mt-8 hidden border-t border-border pt-4 text-xs text-muted tabular-nums print:block print:break-inside-avoid"
      >
        <p className="font-semibold text-fg">
          Give không giữ tiền · Sao kê công khai đối chiếu theo tinh thần Nghị định 93/2021/NĐ-CP
        </p>
        <p className="mt-1 break-words">
          Bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP: không công khai tên chủ tài khoản ngân hàng gốc, số điện
          thoại, CCCD hay số tài khoản đầy đủ của người ủng hộ. Đối chiếu trực tiếp tại{" "}
          <span className="font-medium text-fg">{canonicalUrl}</span> · In lúc: {printedAt}.
        </p>
      </footer>
    </div>
  )
}

function StatementItem({
  row,
  deferOffscreen = false,
  evidence,
  pair,
  milestoneTitle,
  report,
  loginHref,
}: {
  row: StatementRow
  /** Skip off-screen layout/paint for long ledger pages while keeping print intact. */
  deferOffscreen?: boolean
  evidence: PublicEvidence[]
  /** The other row of a returned transfer, when this row is one. */
  pair: StatementPair | null
  milestoneTitle: string | null
  report: typeof reportEvidence | null
  loginHref: string
}) {
  const incoming = row.direction === "in"
  const category = categoryLabel(row.category)
  // A transfer between the campaign's own accounts after a swap (DOS/Give#84):
  // neither a donation nor spending, so neither green nor an explanation block.
  const ownTransfer = Boolean(row.own_transfer_label)
  const bookedText = row.booked_date_only ? formatDate(row.booked_at) : formatDateTime(row.booked_at)
  const counterparty = counterpartyLabel(row)
  const isNotDonation = !ownTransfer && explainedNotDonation(row)
  const isExplainedOut = !ownTransfer && !incoming && Boolean(row.explained)
  const isUnexplainedOut = !ownTransfer && !incoming && !row.explained
  const isReturnedIn = incoming && Boolean(row.return_of)
  const isAfterCloseDonation = incoming && !ownTransfer && !row.return_of && row.after_close

  const primaryLabel =
    isReturnedIn && pair
      ? `Ngân hàng trả lại ${pair.is_refund ? "khoản hoàn tiền" : "khoản chi"}`
      : isExplainedOut && row.purpose
        ? row.purpose
        : counterparty

  let sublineStatus: { label: string; warn?: boolean }
  if (ownTransfer) {
    sublineStatus = { label: "Chuyển tài khoản" }
  } else if (isReturnedIn) {
    sublineStatus = { label: "Ngân hàng trả lại" }
  } else if (isNotDonation) {
    sublineStatus = { label: "Không phải tiền ủng hộ" }
  } else if (incoming) {
    sublineStatus = isAfterCloseDonation
      ? { label: "Sau khi kết thúc", warn: true }
      : row.matched
        ? { label: "Tiền ủng hộ" }
        : { label: "Chưa khớp mã" }
  } else if (isExplainedOut) {
    if (row.returned_by) {
      sublineStatus = { label: "Bị ngân hàng trả lại" }
    } else if (row.is_refund) {
      sublineStatus = { label: "Hoàn tiền" }
    } else {
      sublineStatus = { label: category ?? "Đã chi" }
    }
  } else {
    sublineStatus = { label: "Chưa giải trình", warn: true }
  }

  const showRecipientInDetails = isExplainedOut && Boolean(row.purpose)
  const showCategoryInDetails = isExplainedOut && Boolean(row.returned_by && category)
  const hasDetails =
    ownTransfer ||
    isReturnedIn ||
    isUnexplainedOut ||
    isAfterCloseDonation ||
    (isNotDonation && Boolean(row.in_explained_at)) ||
    Boolean(row.counterparty_account_masked) ||
    (isExplainedOut &&
      Boolean(
        showRecipientInDetails ||
        showCategoryInDetails ||
        milestoneTitle ||
        row.explained_at ||
        evidence.length > 0 ||
        row.returned_by
      ))

  const detailsSummaryLabel = evidence.length > 0 ? `Xem chứng từ (${evidence.length})` : "Chi tiết"

  const auditDetailLines = (
    <>
      {(showRecipientInDetails || row.counterparty_account_masked) && (
        <p className="break-words">
          {showRecipientInDetails && (
            <>
              <span className="font-medium text-fg">Người nhận:</span> {counterparty}
            </>
          )}
          {row.counterparty_account_masked && (
            <span className={showRecipientInDetails ? "ml-2 tabular-nums" : "tabular-nums"}>
              TK {row.counterparty_account_masked}
            </span>
          )}
        </p>
      )}
      {showCategoryInDetails && <p className="break-words">Danh mục: {category}</p>}
      {ownTransfer && (
        <>
          <p className="text-fg">
            {incoming
              ? "Tiền từ tài khoản cũ của chiến dịch, không tính là tiền ủng hộ mới."
              : "Chuyển sang tài khoản mới của chiến dịch, không tính là khoản chi."}
          </p>
          {row.own_transfer_at && <p className="tabular-nums">Give xác nhận ngày {formatDate(row.own_transfer_at)}</p>}
        </>
      )}
      {isExplainedOut && milestoneTitle && <p className="break-words">Mốc: {milestoneTitle}</p>}
      {isExplainedOut && row.explained_at && (
        <p className="tabular-nums">Giải trình ngày {formatDate(row.explained_at)}</p>
      )}
      {isExplainedOut && row.returned_by && <ReturnedNote row={row} pair={pair} />}
      {isUnexplainedOut && <p className="text-warning">Người tổ chức chưa giải trình khoản chi này.</p>}
      {isNotDonation && row.in_explained_at && (
        <p className="tabular-nums">Give giải trình ngày {formatDate(row.in_explained_at)}</p>
      )}
      {isReturnedIn && <ReturnedNote row={row} pair={pair} />}
      {isAfterCloseDonation && <p className="text-warning">Tiền về sau khi chiến dịch đã kết thúc.</p>}
    </>
  )

  return (
    <li
      className={
        deferOffscreen
          ? "statement-ledger-item flex items-start justify-between gap-3 p-4 [contain-intrinsic-size:auto_96px] [content-visibility:auto] print:break-inside-avoid print:[content-visibility:visible]"
          : "statement-ledger-item flex items-start justify-between gap-3 p-4 print:break-inside-avoid"
      }
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium break-words text-fg">{primaryLabel}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-muted tabular-nums">
          <span>{bookedText}</span>
          <span aria-hidden>·</span>
          <span className={sublineStatus.warn ? "font-medium text-warning" : undefined}>{sublineStatus.label}</span>
        </p>
        {hasDetails && (
          <>
            <details
              data-statement-row-details
              className="group/row pt-0.5 text-sm print:[&::details-content]:block print:[&::details-content]:opacity-100 print:[&::details-content]:[block-size:auto] print:[&::details-content]:[content-visibility:visible]"
            >
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                <span>{detailsSummaryLabel}</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  aria-hidden
                  className="shrink-0 text-muted transition-transform duration-150 group-open/row:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="mt-2 space-y-1.5 rounded-md bg-surface p-3 text-sm text-muted">
                {auditDetailLines}
                {isExplainedOut && evidence.length > 0 && (
                  <PublicEvidenceList evidence={evidence} report={report} loginHref={loginHref} />
                )}
              </div>
            </details>
            <div
              data-statement-row-print-fallback
              className="mt-2 hidden space-y-1.5 rounded-md bg-surface p-3 text-sm text-muted"
            >
              {auditDetailLines}
              {isExplainedOut && evidence.length > 0 && (
                <p className="tabular-nums">Chứng từ công khai đính kèm: {evidence.length} ảnh (xem trên give.vn).</p>
              )}
            </div>
          </>
        )}
      </div>
      <p className={`shrink-0 font-semibold tabular-nums ${incoming && !ownTransfer ? "text-primary" : "text-fg"}`}>
        {incoming ? "+" : "−"}
        {formatVnd(row.amount)}
      </p>
    </li>
  )
}

/**
 * Both rows of a returned transfer (DOS/Give#72), with the bank fee when the
 * bank kept one (DOS/Give#195); the words are returnedTransferText's.
 */
function ReturnedNote({ row, pair }: { row: StatementRow; pair: StatementPair | null }) {
  const incoming = row.direction === "in"
  const recorded = row.returned_at ? ` Give ghi nhận ngày ${formatDate(row.returned_at)}.` : ""
  const text = returnedTransferText(row, pair)
  return (
    <p className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted tabular-nums">
      {incoming ? (
        <Badge wrap>Không phải tiền ủng hộ</Badge>
      ) : (
        <Badge tone="info" wrap>
          Bị ngân hàng trả lại
        </Badge>
      )}
      <span>
        {text}
        {recorded}
      </span>
    </p>
  )
}
