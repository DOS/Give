import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ThankYouCardButton } from "@/components/ThankYouCardButton"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { ChevronDownIcon, DownloadIcon, HeartIcon, LedgerIcon, SparkIcon } from "@/components/ui/icons"
import { PageHeader } from "@/components/ui/PageHeader"
import { PledgeStatusBadge } from "@/components/ui/PledgeStatusBadge"
import { SkeletonList } from "@/components/ui/Skeleton"
import { annualGivingReportHref } from "@/lib/annual-giving-report"
import { siteOrigin } from "@/lib/auth/origin"
import { requireSession, type Session } from "@/lib/auth/session"
import { isPublicStatus, type CampaignStatus } from "@/lib/campaigns"
import { donationStatusLabel } from "@/lib/contributions"
import {
  getMyDonorImpactSummary,
  listMyFollowedOrganizers,
  type DonorImpactSummary,
  type FollowedOrganizer,
} from "@/lib/follows"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import {
  applyMyContributionFilters,
  filterScopeDescription,
  hasActiveMyContributionFilters,
  MY_CONTRIBUTION_PAGE_LIMIT,
  MY_CONTRIBUTION_STATUS_LABELS,
  MY_CONTRIBUTION_STATUSES,
  MY_CONTRIBUTION_TYPE_LABELS,
  MY_CONTRIBUTION_TYPES,
  myContributionsExportFilename,
  myContributionsExportHref,
  myContributionsHref,
  parseMyContributionFilters,
  publicCampaignStatementLink,
  selectableContributionYears,
  summarizeMyContributions,
  vnCurrentYear,
  type MyContributionFilters,
} from "@/lib/my-contributions"
import { periodLabel, planDonationPayable, vnMonthStart } from "@/lib/plans"
import { fulfillmentLabel, offersPayment, pledgeListSummary, withoutReplacedPledges } from "@/lib/pledges"
import { dbAs, dbService } from "@/lib/supabase"
import {
  isSurveyFulfillmentLocked,
  listOpenSurveysForCampaigns,
  listRespondedContributionIds,
  type CampaignSurvey,
} from "@/lib/surveys"
import { isThankYouCardEligible } from "@/lib/viral-sharing"
import { paymentAccounts } from "@/server/contributions"
import { pledgeBalances, type PledgeBalance } from "@/server/pledges"

import { MePage } from "../_components/MePage"
import { DONATION_TONES, toneOf } from "../_components/tones"
import { RefCode } from "@/components/ui/RefCode"

import { DonorImpactCard } from "./DonorImpactCard"
import { currentPlanDonation, PlanList, type MyPlan } from "./PlanList"
import { PrintContributionsButton } from "./PrintContributionsButton"

export const metadata: Metadata = { title: "Ủng hộ của tôi", robots: { index: false } }

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/dong-gop` (DOS/Give#1263).
 * Kept local to this route so `globals.css` and other pages stay untouched while
 * enforcing A4 margins, crisp dark-on-white ink, full-width print flow inside
 * `MePage`, and page-break protection on headers, contribution rows, and footer.
 */
const MY_CONTRIBUTIONS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-my-contributions-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-my-contributions-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-my-contributions-root]) > div:not(:has([data-my-contributions-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-my-contributions-root]) > div:has([data-my-contributions-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-my-contributions-root] h1,",
  "  [data-my-contributions-root] h2,",
  "  [data-my-contributions-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-my-contributions-root] [data-contributions-print-header],",
  "  [data-my-contributions-root] [data-contributions-print-footer],",
  "  [data-my-contributions-root] [data-contribution-item] {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

interface MyContribution {
  id: string
  kind: "donation" | "pledge"
  campaign_id: string
  reference_code: string
  intended_amount: number
  received_amount: number
  status: string
  public_name?: string | null
  is_anonymous: boolean
  payment_due_at: string | null
  fulfillment_status: string | null
  reward_tier_id: string | null
  created_at: string
  /** Set on a monthly plan's donation (DOS/Give#276). */
  plan_id: string | null
  plan_period: string | null
  campaign: { slug: string; title: string; status: CampaignStatus } | null
}

export default async function MyContributionsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseMyContributionFilters(searchParams ? await searchParams : {})
  const session = await requireSession(myContributionsHref(filters))
  const exportHref = myContributionsExportHref(filters)
  const exportFilename = myContributionsExportFilename(filters)
  const reportYear = filters.year ?? vnCurrentYear()
  const reportHref = annualGivingReportHref(reportYear)

  return (
    <MePage section="contributions">
      <div data-my-contributions-root className="space-y-12 print:space-y-6 print:bg-bg print:text-fg">
        <style data-my-contributions-print-style>{MY_CONTRIBUTIONS_A4_PRINT_CSS}</style>
        <div className="print:hidden">
          <PageHeader
            title="Ủng hộ của tôi"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Link href={reportHref} className={buttonClass({ variant: "secondary", size: "sm" })}>
                  <LedgerIcon aria-hidden />
                  <span>Hồ sơ năm {reportYear}</span>
                </Link>
                <a
                  href={exportHref}
                  download={exportFilename}
                  className={buttonClass({ variant: "secondary", size: "sm" })}
                >
                  <DownloadIcon aria-hidden />
                  <span>Tải CSV</span>
                </a>
                <PrintContributionsButton />
              </div>
            }
          >
            Các lượt ủng hộ chiến dịch từ thiện và cam kết dự án sáng tạo của bạn, mới nhất ở trên.
          </PageHeader>
        </div>
        <Suspense fallback={<SkeletonList label="Đang tải lượt ủng hộ…" />}>
          <ContributionList session={session} filters={filters} reportYear={reportYear} reportHref={reportHref} />
        </Suspense>
      </div>
    </MePage>
  )
}

/**
 * Marks each active plan whose current-month donation is otherwise payable
 * with whether its campaign has a usable account (give.payment_account, as
 * the service role, deduped and bounded in parallel), so "Chuyển khoản tháng
 * này" is offered only when the payment page can show a QR, as
 * give.plan_donation_payable decides. Plans without an awaiting current-month
 * donation skip the lookup; a failed lookup leaves it unknown and the payment
 * page checks again.
 */
async function withUsableAccounts(plans: MyPlan[], donations: readonly MyContribution[], now: Date): Promise<MyPlan[]> {
  const month = vnMonthStart(now)
  const ids = plans
    .filter((p) => {
      if (p.status !== "active" || !p.campaign) return false
      const current = currentPlanDonation(p.campaign_id, donations, month)
      return current !== null && planDonationPayable({ ...current, campaign: p.campaign }, now)
    })
    .map((p) => p.campaign_id)
  if (ids.length === 0) return plans

  const accounts = await paymentAccounts(dbService(), ids, {
    onError: (campaignId, error) => {
      const rawCode = (error as { code?: unknown } | null)?.code
      const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : undefined
      console.error(
        JSON.stringify({
          event: "contributions.payment_account_lookup_failed",
          campaign_id: campaignId,
          ...(code ? { code } : {}),
        })
      )
    },
  })
  return plans.map((p) =>
    p.campaign && accounts.has(p.campaign_id)
      ? { ...p, campaign: { ...p.campaign, usable_account: accounts.get(p.campaign_id) !== null } }
      : p
  )
}

/**
 * The signed-in user's donations and pledges, read with their own token under
 * RLS. Pledges that change_pledge replaced are hidden; the current one shows
 * its payment and, once paid, its delivery status (section 4.2 step 7).
 * Pledge amounts are net of refunds and the stop on payment requests is
 * shown (give.pledge_balances, DOS/Give#89), read as the service role for the
 * user the RLS read above has just proved.
 *
 * Monthly plans (DOS/Give#276) come first, also read under RLS; this month's
 * donation of each is among the newest contributions.
 */
async function ContributionList({
  session,
  filters,
  reportYear,
  reportHref,
}: {
  session: Session
  filters: MyContributionFilters
  reportYear: number
  reportHref: string
}) {
  const db = dbAs(session.accessToken)
  const hasActiveFilters = hasActiveMyContributionFilters(filters)
  const contributionsQuery = applyMyContributionFilters(
    db
      .from("contributions")
      .select(
        "id, kind, campaign_id, reference_code, intended_amount, received_amount, status, public_name, is_anonymous, payment_due_at, " +
          "fulfillment_status, reward_tier_id, created_at, plan_id, plan_period, campaign:campaigns(slug, title, status)"
      )
      .eq("contributor_user_id", session.user.id),
    filters
  )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(MY_CONTRIBUTION_PAGE_LIMIT + 1)

  const [{ data, error }, plansRead, impactSummary, followedOrganizers] = await Promise.all([
    contributionsQuery,
    hasActiveFilters
      ? Promise.resolve({ data: [] as unknown[], error: null })
      : db
          .from("donation_plans")
          .select(
            "id, campaign_id, amount, day_of_month, status, ended_reason, next_period, created_at, ended_at, " +
              "campaign:campaigns(slug, title, status, ends_at)"
          )
          .eq("contributor_user_id", session.user.id)
          .order("created_at", { ascending: false })
          .limit(50),
    hasActiveFilters
      ? Promise.resolve(null as DonorImpactSummary | null)
      : getMyDonorImpactSummary(db).catch((e: unknown) => {
          console.error("contributions: donor impact summary lookup failed", e)
          return null as DonorImpactSummary | null
        }),
    hasActiveFilters
      ? Promise.resolve([] as FollowedOrganizer[])
      : listMyFollowedOrganizers(db).catch((e: unknown) => {
          console.error("contributions: followed organizers lookup failed", e)
          return [] as FollowedOrganizer[]
        }),
  ])
  if (error) throw error
  if (plansRead.error) throw plansRead.error
  const now = new Date()
  const rawRows = (data ?? []) as unknown as MyContribution[]
  const hasMoreRows = rawRows.length > MY_CONTRIBUTION_PAGE_LIMIT
  const boundedRows = hasMoreRows ? rawRows.slice(0, MY_CONTRIBUTION_PAGE_LIMIT) : rawRows
  const contributions = withoutReplacedPledges(boundedRows)
  const planDonations = contributions.filter((c) => c.plan_id !== null)
  const surveyEligiblePledges = contributions.filter(
    (c) =>
      c.kind === "pledge" &&
      c.status === "paid" &&
      c.campaign?.status === "succeeded" &&
      !isSurveyFulfillmentLocked(c.fulfillment_status)
  )
  const [plans, balances, openSurveys, respondedSurveyIds] = await Promise.all([
    hasActiveFilters
      ? Promise.resolve([] as MyPlan[])
      : withUsableAccounts((plansRead.data ?? []) as unknown as MyPlan[], planDonations, now),
    contributions.some((c) => c.kind === "pledge")
      ? pledgeBalances(dbService(), session.user.id).catch((e: unknown) => {
          // The list still renders; pledge lines leave out what refunds could change.
          console.error("contributions: pledge balances lookup failed", e)
          return new Map<string, PledgeBalance>()
        })
      : Promise.resolve(new Map<string, PledgeBalance>()),
    surveyEligiblePledges.length > 0
      ? listOpenSurveysForCampaigns(
          db,
          surveyEligiblePledges.map((p) => p.campaign_id)
        ).catch((e: unknown) => {
          console.error("contributions: open surveys lookup failed", (e as { code?: unknown } | null)?.code)
          return new Map<string, CampaignSurvey>()
        })
      : Promise.resolve(new Map<string, CampaignSurvey>()),
    surveyEligiblePledges.length > 0
      ? listRespondedContributionIds(
          db,
          surveyEligiblePledges.map((p) => p.id)
        ).catch((e: unknown) => {
          console.error("contributions: survey responses lookup failed", (e as { code?: unknown } | null)?.code)
          return null as Set<string> | null
        })
      : Promise.resolve(new Set<string>() as Set<string> | null),
  ])
  const pendingSurveyPledges =
    respondedSurveyIds !== null
      ? surveyEligiblePledges.filter((p) => openSurveys.has(p.campaign_id) && !respondedSurveyIds.has(p.id))
      : []

  const showImpactCard =
    !hasActiveFilters &&
    impactSummary !== null &&
    (contributions.length > 0 ||
      plans.length > 0 ||
      impactSummary.total_matched_vnd > 0 ||
      impactSummary.followed_campaigns_count > 0 ||
      impactSummary.followed_organizers_count > 0)

  const origin = siteOrigin()
  const summary = summarizeMyContributions(contributions, balances)
  const scopeLabel = filterScopeDescription(filters)
  const printedAt = formatDateTime(now.toISOString())
  const dossierUrl = origin ? `${origin}${reportHref}` : reportHref

  const printSummaryHeader = (
    <div
      data-contributions-print-header
      className="print-only hidden border-b border-border bg-bg pb-4 text-fg print:block print:break-inside-avoid print:bg-bg print:text-fg"
    >
      <p className="text-sm font-semibold text-muted print:text-muted">Give · Tổng hợp ủng hộ cá nhân</p>
      <p className="mt-1 text-h3 text-fg print:text-fg">Lịch sử ủng hộ của tôi</p>
      <p className="mt-1 text-sm text-muted print:text-muted">
        Phạm vi lọc: {scopeLabel}
        {" · "}
        In lúc: {printedAt}
        {hasMoreRows ? ` · Hiển thị ${summary.totalCount} lượt mới nhất` : ""}
      </p>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm tabular-nums">
        <div>
          <dt className="inline text-muted print:text-muted">Tổng đã xác nhận: </dt>
          <dd className="inline font-semibold text-fg print:text-fg">{formatVnd(summary.verifiedTotalVnd)}</dd>
        </div>
        <div>
          <dt className="inline text-muted print:text-muted">Số lượt đã ghi nhận / đã thanh toán: </dt>
          <dd className="inline font-semibold text-fg print:text-fg">
            {summary.verifiedCount}/{summary.totalCount} lượt
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-muted print:text-muted">
        Lưu ý: Bảng tổng hợp này là bản ghi minh bạch từ sổ cái Give, không phải hóa đơn thuế.
      </p>
    </div>
  )

  const printSummaryFooter = (
    <div
      data-contributions-print-footer
      className="print-only hidden border-t border-border bg-bg pt-4 text-sm text-muted print:mt-6 print:block print:break-inside-avoid print:bg-bg print:text-muted"
    >
      <p className="font-semibold text-fg print:text-fg">Cần hồ sơ tổng hợp năm khổ A4 kèm mã QR đối chiếu độc lập?</p>
      <p className="mt-1">
        Mở trang Hồ sơ năm {reportYear} có sẵn mã QR đối chiếu sao kê công khai tại{" "}
        <span className="font-medium break-all text-fg print:text-fg">{dossierUrl}</span>.
      </p>
      <p className="mt-1 tabular-nums">
        Bản in lịch sử ủng hộ từ Give · In lúc {printedAt} · Bản ghi minh bạch từ sổ cái Give, không phải hóa đơn thuế.
      </p>
    </div>
  )

  if (!hasActiveFilters && contributions.length === 0 && plans.length === 0) {
    return (
      <div>
        <div className="space-y-8 print:space-y-6">
          {printSummaryHeader}
          {showImpactCard && (
            <div className="print:hidden">
              <DonorImpactCard summary={impactSummary} followedOrganizers={followedOrganizers} />
            </div>
          )}
          <EmptyState
            level={2}
            title="Bạn chưa ủng hộ chiến dịch hay dự án nào."
            action={
              <ButtonLink href="/chien-dich" className="print:hidden">
                Khám phá chiến dịch
              </ButtonLink>
            }
          >
            Mỗi lượt ủng hộ có một mã riêng; bạn theo dõi tiền đã đến đâu ngay tại đây.
          </EmptyState>
        </div>
        {printSummaryFooter}
      </div>
    )
  }

  const showFilterSection = contributions.length > 0 || hasActiveFilters
  const collapseFilters = contributions.length <= 3 && !hasMoreRows && !hasActiveFilters

  return (
    <div>
      <div className="space-y-10 print:space-y-6">
        {printSummaryHeader}

        {pendingSurveyPledges.length > 0 && (
          <div className="print:hidden">
            <Callout tone="warning">
              <p className="font-semibold">
                {pendingSurveyPledges.length === 1
                  ? "Bạn có 1 khảo sát nhận quà đang chờ trả lời."
                  : `Bạn có ${pendingSurveyPledges.length} khảo sát nhận quà đang chờ trả lời.`}
              </p>
              <p>Điền thông tin để người tạo dự án chuẩn bị và giao đúng phần quà cho bạn:</p>
              <div className="mt-2 flex flex-col gap-1.5">
                {pendingSurveyPledges.map((p) => {
                  const survey = openSurveys.get(p.campaign_id)
                  const trimmedCode = p.reference_code.trim()
                  return (
                    <div key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-fg">{p.campaign?.title ?? "Dự án"}</span>
                      {survey && <span className="text-muted">({survey.title})</span>}
                      {trimmedCode.length > 0 && (
                        <>
                          <span>·</span>
                          <Link
                            href={`/quan-ly/ung-ho/${encodeURIComponent(trimmedCode)}#khao-sat`}
                            className="link font-semibold"
                          >
                            Trả lời khảo sát
                          </Link>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </Callout>
          </div>
        )}
        {showImpactCard && (
          <div className="print:hidden">
            <DonorImpactCard summary={impactSummary} followedOrganizers={followedOrganizers} />
          </div>
        )}
        {plans.length > 0 && (
          <div className="print:hidden">
            <PlanList plans={plans} donations={planDonations} now={now} />
          </div>
        )}
        {showFilterSection && (
          <section
            aria-labelledby={plans.length > 0 ? "all-contributions-title" : undefined}
            aria-label={plans.length > 0 ? undefined : "Lịch sử ủng hộ"}
            className="space-y-4"
          >
            {plans.length > 0 && (
              <h2 id="all-contributions-title" className="text-h2 print:hidden">
                Tất cả lượt ủng hộ
              </h2>
            )}
            <MyContributionsQuickFilters filters={filters} now={now} />
            {collapseFilters ? (
              <details className="group/filters print:hidden" data-contributions-filter-disclosure>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-muted transition-colors duration-150 hover:text-fg motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                  <span>Lọc lịch sử ủng hộ ({contributions.length} lượt)</span>
                  <ChevronDownIcon
                    width={16}
                    height={16}
                    aria-hidden
                    className="shrink-0 text-muted transition-transform duration-150 group-open/filters:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <div className="mt-3">
                  <MyContributionsFilterForm
                    filters={filters}
                    now={now}
                    resultCount={contributions.length}
                    hasMoreRows={hasMoreRows}
                  />
                </div>
              </details>
            ) : (
              <MyContributionsFilterForm
                filters={filters}
                now={now}
                resultCount={contributions.length}
                hasMoreRows={hasMoreRows}
              />
            )}
            {contributions.length > 0 ? (
              <MyContributionItems
                contributions={contributions}
                balances={balances}
                openSurveys={openSurveys}
                respondedSurveyIds={respondedSurveyIds}
                donorFallbackName={session.user.name}
                origin={origin}
              />
            ) : (
              <EmptyState
                level={2}
                title="Không có lượt ủng hộ nào khớp bộ lọc hiện tại."
                action={
                  <ButtonLink href="/quan-ly/dong-gop" variant="secondary" className="print:hidden">
                    Xóa bộ lọc
                  </ButtonLink>
                }
              >
                Hãy thử mở rộng năm, loại chiến dịch hoặc trạng thái để xem đầy đủ lịch sử ủng hộ của bạn.
              </EmptyState>
            )}
          </section>
        )}
      </div>
      {printSummaryFooter}
    </div>
  )
}

function MyContributionsQuickFilters({ filters, now }: { filters: MyContributionFilters; now: Date }) {
  const currentYear = vnCurrentYear(now)
  const isAllActive = !hasActiveMyContributionFilters(filters)
  const chips = [
    {
      key: "all",
      label: "Tất cả",
      href: myContributionsHref({}),
      active: isAllActive,
    },
    {
      key: "matched",
      label: "Đã xác nhận",
      href: myContributionsHref({
        type: filters.type,
        status: filters.status === "matched" ? "all" : "matched",
        year: filters.year,
      }),
      active: filters.status === "matched",
    },
    {
      key: "pending",
      label: "Đang chờ xử lý",
      href: myContributionsHref({
        type: filters.type,
        status: filters.status === "pending" ? "all" : "pending",
        year: filters.year,
      }),
      active: filters.status === "pending",
    },
    {
      key: "current-year",
      label: `Năm ${currentYear}`,
      href: myContributionsHref({
        type: filters.type,
        status: filters.status,
        year: filters.year === currentYear ? null : currentYear,
      }),
      active: filters.year === currentYear,
    },
  ] as const

  return (
    <nav aria-label="Lọc nhanh lịch sử ủng hộ" className="flex flex-wrap items-center gap-2 print:hidden">
      {chips.map((chip) => (
        <Link
          key={chip.key}
          href={chip.href}
          aria-current={chip.active ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded border px-3 text-sm transition-colors duration-150 motion-reduce:transition-none ${
            chip.active
              ? "border-primary bg-primary-soft font-semibold text-primary"
              : "border-border bg-surface text-fg hover:border-primary hover:text-primary"
          }`}
        >
          {chip.label}
        </Link>
      ))}
    </nav>
  )
}

function MyContributionsFilterForm({
  filters,
  now,
  resultCount,
  hasMoreRows,
}: {
  filters: MyContributionFilters
  now: Date
  resultCount: number
  hasMoreRows: boolean
}) {
  const years = selectableContributionYears(now, filters.year)
  const hasActiveFilters = hasActiveMyContributionFilters(filters)
  const formKey = [filters.type, filters.status, filters.year ?? ""].join("\0")

  return (
    <form
      key={formKey}
      action="/quan-ly/dong-gop"
      method="get"
      aria-label="Lọc lịch sử ủng hộ"
      className="space-y-4 card p-4 sm:p-6 print:hidden"
    >
      <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
        <div>
          <label htmlFor="contributions-type" className="label">
            Loại
          </label>
          <select id="contributions-type" name="type" className="field" defaultValue={filters.type}>
            {MY_CONTRIBUTION_TYPES.map((value) => (
              <option key={value} value={value}>
                {MY_CONTRIBUTION_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="contributions-status" className="label">
            Trạng thái
          </label>
          <select id="contributions-status" name="status" className="field" defaultValue={filters.status}>
            {MY_CONTRIBUTION_STATUSES.map((value) => (
              <option key={value} value={value}>
                {MY_CONTRIBUTION_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="contributions-year" className="label">
            Năm
          </label>
          <select
            id="contributions-year"
            name="year"
            className="field"
            defaultValue={filters.year !== null ? String(filters.year) : ""}
          >
            <option value="">Tất cả các năm</option>
            {years.map((year) => (
              <option key={year} value={String(year)}>
                Năm {year}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className={buttonClass({ variant: "secondary", size: "sm" })}>
            Áp dụng bộ lọc
          </button>
          {hasActiveFilters && (
            <Link href="/quan-ly/dong-gop" className="text-sm link">
              Xóa bộ lọc
            </Link>
          )}
        </div>
        <p className="text-sm text-muted tabular-nums">
          {hasMoreRows
            ? `Đang hiển thị ${resultCount} lượt mới nhất · Dùng “Tải CSV” để xuất đầy đủ.`
            : `${resultCount} lượt ủng hộ`}
        </p>
      </div>
    </form>
  )
}

function MyContributionItems({
  contributions,
  balances,
  openSurveys,
  respondedSurveyIds,
  donorFallbackName,
  origin,
}: {
  contributions: MyContribution[]
  balances: Map<string, PledgeBalance>
  openSurveys: Map<string, CampaignSurvey>
  respondedSurveyIds: Set<string> | null
  donorFallbackName: string | null
  origin?: string
}) {
  return (
    <ul className="divide-y divide-border card print:border-border print:bg-bg print:text-fg">
      {contributions.map((c) => {
        const pledge = c.kind === "pledge"
        const Icon = pledge ? SparkIcon : HeartIcon
        const trimmedCode = c.reference_code.trim()
        const encodedCode = trimmedCode.length > 0 ? encodeURIComponent(trimmedCode) : null
        const balance = balances.get(c.id) ?? null
        const hasOpenSurvey =
          pledge &&
          c.status === "paid" &&
          c.campaign?.status === "succeeded" &&
          !isSurveyFulfillmentLocked(c.fulfillment_status) &&
          openSurveys.has(c.campaign_id)
        const surveyAnswered = hasOpenSurvey && respondedSurveyIds !== null && respondedSurveyIds.has(c.id)
        const needsSurvey = hasOpenSurvey && respondedSurveyIds !== null && !surveyAnswered
        const receivedAmount = Number(c.received_amount)
        const cardAmount =
          pledge && balance
            ? Math.max(0, Number(balance.received_amount) - Number(balance.refunded_amount))
            : receivedAmount
        const hasPublicCampaign = c.campaign !== null && isPublicStatus(c.campaign.status)
        const statementPath = publicCampaignStatementLink(c.campaign, undefined, c.reference_code)
        const statementUrl = publicCampaignStatementLink(c.campaign, origin, c.reference_code)
        const canShareThankYou = isThankYouCardEligible({
          kind: c.kind,
          status: c.status,
          receivedAmount: cardAmount,
          hasPublicCampaign,
        })
        const thankYouCard =
          canShareThankYou && c.campaign
            ? {
                kind: c.kind,
                referenceCode: c.reference_code,
                amount: cardAmount,
                campaignTitle: c.campaign.title,
                campaignSlug: c.campaign.slug,
                campaignType: pledge ? ("back" as const) : ("give" as const),
                donorName: c.is_anonymous ? null : c.public_name?.trim() || donorFallbackName,
                isAnonymous: c.is_anonymous,
                createdAt: c.created_at,
                origin,
              }
            : null
        return (
          <li
            key={c.id}
            data-contribution-item
            className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-6 print:break-inside-avoid print:bg-bg print:px-3 print:py-3 print:text-fg"
          >
            <div className="flex min-w-0 flex-1 gap-4">
              <span
                aria-hidden
                className={`hidden size-11 shrink-0 items-center justify-center rounded sm:flex print:hidden ${pledge ? "bg-accent-soft text-accent" : "bg-primary-soft text-primary"}`}
              >
                <Icon width={20} height={20} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  {pledge ? (
                    <PledgeStatusBadge status={c.status} />
                  ) : (
                    <Badge tone={toneOf(DONATION_TONES, c.status)} wrap>
                      {donationStatusLabel(c.status)}
                    </Badge>
                  )}
                  {pledge && <span className="text-sm text-muted">Cam kết dự án</span>}
                  {pledge && c.status === "paid" && c.reward_tier_id && (
                    <span className="text-sm text-fg">Giao quà: {fulfillmentLabel(c.fulfillment_status)}</span>
                  )}
                  {needsSurvey && (
                    <Badge tone="warning" wrap>
                      Cần trả lời khảo sát
                    </Badge>
                  )}
                  {surveyAnswered && (
                    <Badge tone="info" wrap>
                      Đã trả lời khảo sát
                    </Badge>
                  )}
                  {c.plan_period && (
                    <span className="text-sm text-muted">Hằng tháng · tháng {periodLabel(c.plan_period)}</span>
                  )}
                  {c.is_anonymous && <span className="text-sm text-muted">Ẩn danh</span>}
                </div>
                {c.campaign ? (
                  <Link
                    href={`/chien-dich/${c.campaign.slug}`}
                    className="mt-2 block text-h3 break-words text-fg hover:text-primary hover:underline print:text-fg print:no-underline"
                  >
                    {c.campaign.title}
                  </Link>
                ) : (
                  <p className="mt-2 text-h3 text-muted">Chiến dịch không còn công khai</p>
                )}
                <p className="mt-1 break-words text-fg tabular-nums print:text-fg">
                  {pledge
                    ? pledgeListSummary(c, balance)
                    : c.status === "received"
                      ? `Đã nhận ${formatVnd(c.received_amount)}`
                      : `Dự định ${formatVnd(c.intended_amount)}`}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted print:text-muted">
                  <span>
                    Mã <RefCode>{c.reference_code}</RefCode>
                  </span>
                  {trimmedCode.length > 0 && (
                    <CopyButton
                      value={trimmedCode}
                      name={`mã ${pledge ? "cam kết" : "ủng hộ"} ${trimmedCode}`}
                      className="min-h-11 px-2.5 py-1 text-sm print:hidden"
                    />
                  )}
                  <span aria-hidden>·</span>
                  <span>{formatDate(c.created_at)}</span>
                  {statementPath && (
                    <>
                      <span aria-hidden>·</span>
                      <Link href={statementPath} className="link print:text-fg print:no-underline">
                        Sao kê công khai
                      </Link>
                      {statementUrl && <span className="hidden break-all print:inline">({statementUrl})</span>}
                    </>
                  )}
                </div>
              </div>
            </div>
            {pledge ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">
                {thankYouCard && (
                  <ThankYouCardButton card={thankYouCard} label="Thẻ “Tôi đã chung tay”" className="shrink-0" />
                )}
                {needsSurvey && encodedCode && (
                  <ButtonLink href={`/quan-ly/ung-ho/${encodedCode}#khao-sat`} variant="primary" className="shrink-0">
                    Trả lời khảo sát
                  </ButtonLink>
                )}
                {encodedCode && (
                  <ButtonLink
                    href={`/quan-ly/ung-ho/${encodedCode}`}
                    variant={offersPayment(c, balance) ? "primary" : "secondary"}
                    className="shrink-0"
                  >
                    {offersPayment(c, balance) ? "Thanh toán" : "Xem cam kết"}
                  </ButtonLink>
                )}
              </div>
            ) : (
              <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">
                {thankYouCard && (
                  <ThankYouCardButton card={thankYouCard} label="Thẻ “Tôi đã chung tay”" className="shrink-0" />
                )}
                {encodedCode && (
                  <ButtonLink href={`/donations/${encodedCode}`} variant="secondary" className="shrink-0">
                    {c.status === "received"
                      ? "Xem biên nhận"
                      : c.status === "awaiting_transfer"
                        ? "Xem cách chuyển khoản"
                        : "Xem trạng thái"}
                  </ButtonLink>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
