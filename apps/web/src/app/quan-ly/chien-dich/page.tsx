import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, ShareIcon, ShieldIcon } from "@/components/ui/icons"
import { PageHeader } from "@/components/ui/PageHeader"
import { SkeletonList } from "@/components/ui/Skeleton"
import { requireSession, type Session } from "@/lib/auth/session"
import { formatVnd } from "@/lib/format"
import {
  filterAndSortMyCampaigns,
  hasActiveMyCampaignsFilters,
  hasNonDefaultMyCampaignsParams,
  loadMyCampaignsWorkbench,
  MY_CAMPAIGN_ROLE_FILTER_LABELS,
  MY_CAMPAIGN_SORT_LABELS,
  MY_CAMPAIGN_STATUS_FILTER_LABELS,
  MY_CAMPAIGN_TYPE_FILTER_LABELS,
  myCampaignsHref,
  parseMyCampaignsFilters,
  type MyCampaignPortfolioItem,
  type MyCampaignsFilters,
  type MyCampaignsPortfolioSummary,
  type MyCampaignsWorkbenchData,
} from "@/lib/my-campaigns-workbench"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"

import { CampaignFilterBar } from "./CampaignFilterBar"
import { CampaignPortfolioList } from "./CampaignPortfolioList"
import { PortfolioKpiStrip } from "./PortfolioKpiStrip"
import { PrintMyCampaignsButton } from "./PrintMyCampaignsButton"

export const dynamic = "force-dynamic"

const COUNT = new Intl.NumberFormat("vi-VN")

export const metadata: Metadata = {
  title: "Chiến dịch của tôi",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/chien-dich`
 * (DOS/Give#1327). Kept static and local inside `[data-organizer-campaigns-root]`
 * so `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `MePage` sidebar, create/CSV
 * CTAs, search/filter bar, duplicate forms, and row action columns in print,
 * lets multi-campaign lists paginate across pages without trapping `<ul>`, and
 * protects headings, KPI cards, and individual campaign items from splits.
 */
const ORGANIZER_CAMPAIGNS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-organizer-campaigns-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-organizer-campaigns-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-organizer-campaigns-root]) > div:not(:has([data-organizer-campaigns-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-organizer-campaigns-root]) > div:has([data-organizer-campaigns-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  '  [data-organizer-campaigns-root] > header > p:has(> a[href^="/quan-ly/"]),',
  "  [data-organizer-campaigns-root] form,",
  "  [data-organizer-campaigns-root] nav,",
  "  [data-organizer-campaigns-root] [data-campaigns-filter-bar],",
  "  [data-organizer-campaigns-root] details:not([open]),",
  "  [data-organizer-campaigns-root] details > summary,",
  '  [data-organizer-campaigns-root] section[aria-labelledby="campaigns-next-step-heading"] > [data-next-step-actions],',
  '  [data-organizer-campaigns-root] a[href^="/quan-ly/chien-dich/export"],',
  '  [data-organizer-campaigns-root] section[aria-labelledby="campaigns-portfolio-heading"] dd > a[href^="/quan-ly/chien-dich?"],',
  '  [data-organizer-campaigns-root] ul[aria-label="Danh sách chiến dịch của tôi"] > li > div:last-child,',
  "  [data-organizer-campaigns-root] a.btn-primary,",
  "  [data-organizer-campaigns-root] a.btn-secondary,",
  "  [data-organizer-campaigns-root] button {",
  "    display: none !important;",
  "  }",
  "  [data-organizer-campaigns-root] ul {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-organizer-campaigns-root] h1,",
  "  [data-organizer-campaigns-root] h2,",
  "  [data-organizer-campaigns-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-organizer-campaigns-root] section[aria-labelledby="campaigns-next-step-heading"],',
  '  [data-organizer-campaigns-root] section[aria-labelledby="campaigns-portfolio-heading"] dl > div,',
  '  [data-organizer-campaigns-root] ul[aria-label="Danh sách chiến dịch của tôi"] > li {',
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Organizer Campaign Portfolio Command Center 2.0 (`/quan-ly/chien-dich`, DOS/Give#477).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Sanitizes allowlisted query params before passing `returnPath` to `requireSession`
 *   and redirects rejected/expired JWTs (`isSessionRejected`) to `/auth/login?return_path=...`.
 * - Preserves `#264` owner-only isolation via `loadOrganizerDashboard` (co-organizer
 *   editors never trigger owner-only financial/fulfillment queries or see those routes).
 */
export default async function MyCampaignsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseMyCampaignsFilters(searchParams ? await searchParams : {})
  const returnPath = myCampaignsHref(filters)
  const session = await requireSession(returnPath)

  return (
    <MePage section="campaigns">
      <div data-organizer-campaigns-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-organizer-campaigns-print-css="">{ORGANIZER_CAMPAIGNS_A4_PRINT_CSS}</style>
        <PageHeader
          title="Chiến dịch của tôi"
          actions={
            <>
              <PrintMyCampaignsButton />
              <ButtonLink href="/tao-chien-dich" className="print:hidden">
                Tạo chiến dịch
              </ButtonLink>
            </>
          }
        >
          Sửa nội dung, gắn tài khoản nhận tiền, giải trình khoản chi, mời đồng tổ chức và giao quà cho từng chiến dịch.
        </PageHeader>
        <Suspense fallback={<SkeletonList label="Đang tải chiến dịch…" />}>
          <CampaignPortfolio session={session} filters={filters} returnPath={returnPath} />
        </Suspense>
      </div>
    </MePage>
  )
}

async function CampaignPortfolio({
  session,
  filters,
  returnPath,
}: {
  session: Session
  filters: MyCampaignsFilters
  returnPath: string
}) {
  const db = dbAs(session.accessToken)
  let portfolio: MyCampaignsWorkbenchData
  try {
    portfolio = await loadMyCampaignsWorkbench(db, session.user.id)
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const { items, summary, dashboard } = portfolio

  if (items.length === 0) {
    return (
      <EmptyState level={2} title="Bạn chưa có chiến dịch nào.">
        Gây quỹ từ thiện hoặc cho một dự án sáng tạo. Bản nháp chỉ bạn thấy cho tới khi bạn gửi duyệt.
      </EmptyState>
    )
  }

  const visibleItems = filterAndSortMyCampaigns(items, filters)
  const showFullWorkbench = items.length > 2 || hasNonDefaultMyCampaignsParams(filters)

  if (!showFullWorkbench) {
    const nextStep = buildCampaignsNextStep(visibleItems)
    return (
      <div className="space-y-6">
        {nextStep && <CampaignsNextStepCard nextStep={nextStep} summary={summary} />}

        <CampaignPortfolioList items={visibleItems} totalCount={items.length} filters={filters} />

        <details className="group/advanced border-t border-border pt-6" data-portfolio-advanced>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-muted transition-colors duration-150 hover:text-fg motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <span>Tổng quan &amp; lọc nâng cao</span>
            <ChevronDownIcon
              width={16}
              height={16}
              className="shrink-0 text-muted transition-transform duration-150 group-open/advanced:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="mt-4 space-y-6">
            <PortfolioKpiStrip summary={summary} filters={filters} />
            <div className="print:hidden" data-campaigns-filter-bar="">
              <CampaignFilterBar filters={filters} summary={summary} />
            </div>
          </div>
        </details>
      </div>
    )
  }

  const hasActiveFilters = hasActiveMyCampaignsFilters(filters)
  const maskedQuery = filters.q !== "" ? maskPrintableCampaignQuery(filters.q).trim() : ""
  const activeFilterParts = [
    filters.status !== "all" ? `Trạng thái: ${MY_CAMPAIGN_STATUS_FILTER_LABELS[filters.status]}` : null,
    filters.type !== "all" ? `Loại: ${MY_CAMPAIGN_TYPE_FILTER_LABELS[filters.type]}` : null,
    filters.role !== "all" ? `Vai trò: ${MY_CAMPAIGN_ROLE_FILTER_LABELS[filters.role]}` : null,
    maskedQuery !== "" ? `Từ khóa: ${maskedQuery}` : null,
    filters.sort !== "newest" ? `Sắp xếp: ${MY_CAMPAIGN_SORT_LABELS[filters.sort]}` : null,
  ].filter((part): part is string => part !== null)

  return (
    <div className="space-y-6">
      {dashboard.summary.totalActionCount > 0 && (
        <Callout
          tone={summary.hasWarningActions ? "warning" : "info"}
          title={
            <span className="tabular-nums">
              Có {dashboard.summary.campaignsNeedingActionCount} chiến dịch cần xử lý (
              {dashboard.summary.totalActionCount} việc cần làm)
            </span>
          }
        >
          {summary.summaryParts.length > 0 && (
            <p className="text-sm text-fg tabular-nums">{summary.summaryParts.join(" · ")}</p>
          )}
        </Callout>
      )}

      <PortfolioKpiStrip summary={summary} filters={filters} />

      <div className="print:hidden" data-campaigns-filter-bar="">
        <CampaignFilterBar filters={filters} summary={summary} />
      </div>

      {activeFilterParts.length > 0 && (
        <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
          Đang lọc ({COUNT.format(activeFilterParts.length)}): {activeFilterParts.join(" · ")}
          {hasActiveFilters ? " (chỉ số tổng quan phía trên tính trên toàn bộ danh mục)." : "."}
        </p>
      )}

      <CampaignPortfolioList items={visibleItems} totalCount={items.length} filters={filters} />
    </div>
  )
}

type CampaignsNextStepState =
  | "disbursement_proof"
  | "refund_owed"
  | "unmatched_transfers"
  | "changes_requested"
  | "finish_draft"
  | "fulfillment"
  | "impact_report"
  | "share_live"
  | "waiting_review"
  | "ready_approved"
  | "suspended"
  | "steady"

interface CampaignsNextStep {
  state: CampaignsNextStepState
  title: string
  detail: string
  badgeLabel: string
  badgeTone: BadgeTone
  primary: { href: string; label: string }
  secondary?: { href: string; label: string }
}

function findOwnerAction(
  items: readonly MyCampaignPortfolioItem[],
  kind: "unexplained_disbursements" | "refund_owed" | "unmatched_transfers" | "fulfillment"
) {
  for (const item of items) {
    // Defense-in-depth for #264 co-organizer isolation: owner-only actions never surface for editors.
    if (item.campaign.role !== "owner") continue
    const action = item.health?.actions.find((entry) => entry.kind === kind)
    if (action) return { item, action }
  }
  return null
}

function buildCampaignsNextStep(items: readonly MyCampaignPortfolioItem[]): CampaignsNextStep | null {
  if (items.length === 0) return null

  const disbursementMatch = findOwnerAction(items, "unexplained_disbursements")
  if (disbursementMatch) {
    const { item, action } = disbursementMatch
    const count = item.health?.unexplainedOutCount ?? 0
    return {
      state: "disbursement_proof",
      title: "Bổ sung chứng từ giải ngân",
      detail: `Chiến dịch «${item.campaign.title}» có ${count} khoản chi chưa giải trình. Thêm hóa đơn hoặc ảnh chứng từ để giữ sao kê minh bạch.`,
      badgeLabel: "Cần giải trình",
      badgeTone: "warning",
      primary: { href: action.href, label: action.label },
      secondary: { href: `/quan-ly/chien-dich/${item.campaign.id}`, label: "Quản lý chiến dịch" },
    }
  }

  const refundMatch = findOwnerAction(items, "refund_owed")
  if (refundMatch) {
    const { item, action } = refundMatch
    const owed = item.health?.refundOwedAmount ?? 0
    return {
      state: "refund_owed",
      title: "Hoàn tất hoàn tiền còn nợ",
      detail: `Chiến dịch «${item.campaign.title}» còn ${formatVnd(owed)} cần hoàn trả cho người ủng hộ.`,
      badgeLabel: "Cần xử lý",
      badgeTone: "warning",
      primary: { href: action.href, label: action.label },
      secondary: { href: `/quan-ly/chien-dich/${item.campaign.id}`, label: "Quản lý chiến dịch" },
    }
  }

  const unmatchedMatch = findOwnerAction(items, "unmatched_transfers")
  if (unmatchedMatch) {
    const { item, action } = unmatchedMatch
    const count = item.health?.unmatchedCount ?? 0
    return {
      state: "unmatched_transfers",
      title: "Khớp khoản ủng hộ chưa nhận diện",
      detail: `Chiến dịch «${item.campaign.title}» có ${count} khoản tiền vào chưa khớp mã ủng hộ. Đối chiếu để cập nhật đúng tiến độ gây quỹ.`,
      badgeLabel: "Cần đối chiếu",
      badgeTone: "warning",
      primary: { href: action.href, label: action.label },
      secondary: { href: `/quan-ly/chien-dich/${item.campaign.id}`, label: "Quản lý chiến dịch" },
    }
  }

  const changesRequested = items.find((item) => item.campaign.status === "changes_requested")
  if (changesRequested) {
    const isEditor = changesRequested.campaign.role === "editor"
    return {
      state: "changes_requested",
      title: "Chỉnh sửa chiến dịch theo góp ý duyệt",
      detail: isEditor
        ? `Chiến dịch «${changesRequested.campaign.title}» cần cập nhật lại theo góp ý của kiểm duyệt viên trước khi chủ chiến dịch gửi duyệt lại.`
        : `Chiến dịch «${changesRequested.campaign.title}» cần cập nhật lại theo góp ý của kiểm duyệt viên trước khi gửi duyệt lại.`,
      badgeLabel: "Cần chỉnh sửa",
      badgeTone: "warning",
      primary: { href: `/quan-ly/chien-dich/${changesRequested.campaign.id}`, label: "Mở và chỉnh sửa" },
    }
  }

  const draftItem = items.find((item) => item.campaign.status === "draft")
  if (draftItem) {
    const isEditor = draftItem.campaign.role === "editor"
    return {
      state: "finish_draft",
      title: "Hoàn thiện bản nháp để gửi duyệt",
      detail: isEditor
        ? `Chiến dịch «${draftItem.campaign.title}» đang ở trạng thái nháp. Cùng hoàn thiện câu chuyện và hình ảnh trước khi chủ chiến dịch gửi duyệt.`
        : `Chiến dịch «${draftItem.campaign.title}» đang ở trạng thái nháp và chưa công khai. Hoàn thiện nội dung, gắn tài khoản nhận tiền rồi gửi duyệt.`,
      badgeLabel: "Bản nháp",
      badgeTone: "info",
      primary: { href: `/quan-ly/chien-dich/${draftItem.campaign.id}`, label: "Tiếp tục hoàn thiện" },
    }
  }

  const fulfillmentMatch = findOwnerAction(items, "fulfillment")
  if (fulfillmentMatch) {
    const { item, action } = fulfillmentMatch
    const count = item.health?.pendingFulfillmentCount ?? 0
    return {
      state: "fulfillment",
      title: "Cập nhật tiến độ gửi quà",
      detail: `Chiến dịch «${item.campaign.title}» có ${count} lượt ủng hộ đang chờ cập nhật trạng thái giao quà.`,
      badgeLabel: "Chờ giao quà",
      badgeTone: "info",
      primary: { href: action.href, label: action.label },
      secondary: { href: `/quan-ly/chien-dich/${item.campaign.id}`, label: "Quản lý chiến dịch" },
    }
  }

  for (const item of items) {
    const impactAction = item.health?.actions.find((entry) => entry.kind === "impact_report")
    if (impactAction) {
      return {
        state: "impact_report",
        title: "Công bố báo cáo tổng kết",
        detail: `Chiến dịch «${item.campaign.title}» đã kết thúc. Viết báo cáo tổng kết để người ủng hộ thấy rõ kết quả đã đạt được.`,
        badgeLabel: "Hoàn thiện tổng kết",
        badgeTone: "info",
        primary: { href: impactAction.href, label: impactAction.label },
        secondary: item.publicReportHref
          ? { href: item.publicReportHref, label: "Xem hồ sơ minh bạch" }
          : {
              href: `/quan-ly/chien-dich/${item.campaign.id}`,
              label: item.campaign.role === "editor" ? "Chỉnh sửa chiến dịch" : "Quản lý chiến dịch",
            },
      }
    }
  }

  const liveItem = items.find((item) => item.campaign.status === "live")
  if (liveItem) {
    const isEditor = liveItem.campaign.role === "editor"
    const manageHref = `/quan-ly/chien-dich/${liveItem.campaign.id}`
    return {
      state: "share_live",
      title: "Chia sẻ chiến dịch đang gây quỹ",
      detail: `Chiến dịch «${liveItem.campaign.title}» đang mở công khai. Chia sẻ trang chiến dịch tới cộng đồng và đăng cập nhật thường xuyên để tăng độ tin cậy.`,
      badgeLabel: "Đang gây quỹ",
      badgeTone: "brand",
      primary: liveItem.publicHref
        ? { href: liveItem.publicHref, label: "Mở trang công khai để chia sẻ" }
        : { href: manageHref, label: isEditor ? "Cập nhật nội dung" : "Quản lý chiến dịch" },
      ...(liveItem.publicHref
        ? { secondary: { href: manageHref, label: isEditor ? "Cập nhật nội dung" : "Quản lý & đăng cập nhật" } }
        : {}),
    }
  }

  const inReviewItem = items.find((item) => item.campaign.status === "in_review")
  if (inReviewItem) {
    return {
      state: "waiting_review",
      title: "Chiến dịch đang chờ duyệt",
      detail: `Đội ngũ kiểm duyệt đang xem xét «${inReviewItem.campaign.title}». Bạn có thể xem lại nội dung hoặc chuẩn bị bài chia sẻ trong lúc chờ.`,
      badgeLabel: "Đang chờ duyệt",
      badgeTone: "info",
      primary: { href: `/quan-ly/chien-dich/${inReviewItem.campaign.id}`, label: "Xem chiến dịch" },
    }
  }

  const approvedItem = items.find((item) => item.campaign.status === "approved")
  if (approvedItem) {
    const isEditor = approvedItem.campaign.role === "editor"
    return {
      state: "ready_approved",
      title: "Chiến dịch đã được duyệt",
      detail: isEditor
        ? `«${approvedItem.campaign.title}» đã được duyệt và sẵn sàng mở gây quỹ.`
        : `«${approvedItem.campaign.title}» đã được duyệt. Kiểm tra lại lịch bắt đầu và thông tin tài khoản nhận tiền trước khi mở gây quỹ.`,
      badgeLabel: "Đã duyệt",
      badgeTone: "brand",
      primary: {
        href: `/quan-ly/chien-dich/${approvedItem.campaign.id}`,
        label: isEditor ? "Xem chiến dịch" : "Mở trang quản lý",
      },
    }
  }

  const suspendedItem = items.find((item) => item.campaign.status === "suspended")
  if (suspendedItem) {
    return {
      state: "suspended",
      title: "Chiến dịch đang tạm dừng",
      detail: `Kiểm tra lý do tạm dừng của «${suspendedItem.campaign.title}» trong trang quản lý để bổ sung thông tin cần thiết.`,
      badgeLabel: "Tạm dừng",
      badgeTone: "danger",
      primary: { href: `/quan-ly/chien-dich/${suspendedItem.campaign.id}`, label: "Xem chi tiết tạm dừng" },
    }
  }

  const first = items[0]!
  const manageHref = `/quan-ly/chien-dich/${first.campaign.id}`
  const isEditor = first.campaign.role === "editor"
  return {
    state: "steady",
    title: "Chiến dịch của bạn đang ổn định",
    detail: `Không có việc tồn đọng trên «${first.campaign.title}». Bạn có thể xem lại hồ sơ minh bạch hoặc bắt đầu chiến dịch mới khi cần.`,
    badgeLabel: "Ổn định",
    badgeTone: "brand",
    primary: first.publicReportHref
      ? { href: first.publicReportHref, label: "Xem hồ sơ minh bạch" }
      : { href: manageHref, label: isEditor ? "Xem chiến dịch" : "Mở trang quản lý" },
    ...(first.publicReportHref
      ? { secondary: { href: manageHref, label: isEditor ? "Xem chiến dịch" : "Quản lý chiến dịch" } }
      : {}),
  }
}

function CampaignsNextStepCard({
  nextStep,
  summary,
}: {
  nextStep: CampaignsNextStep
  summary: MyCampaignsPortfolioSummary
}) {
  const iconToneClass =
    nextStep.badgeTone === "warning"
      ? "bg-warning-soft text-warning"
      : nextStep.badgeTone === "danger"
        ? "bg-danger-soft text-danger"
        : "bg-primary-soft text-primary"

  return (
    <section
      aria-labelledby="campaigns-next-step-heading"
      data-campaigns-next-step={nextStep.state}
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            aria-hidden
            className={`hidden size-10 shrink-0 items-center justify-center rounded sm:flex ${iconToneClass}`}
          >
            {nextStep.badgeTone === "warning" || nextStep.badgeTone === "danger" ? (
              <AlertCircleIcon width={20} height={20} />
            ) : nextStep.state === "share_live" ? (
              <ShareIcon width={20} height={20} />
            ) : (
              <ShieldIcon width={20} height={20} />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-muted">Bước tiếp theo</p>
            <h2 id="campaigns-next-step-heading" className="text-h3 text-balance text-fg">
              {nextStep.title}
            </h2>
            <p className="max-w-[68ch] text-sm text-muted">{nextStep.detail}</p>
            {summary.totalActionCount > 1 && summary.summaryParts.length > 0 && (
              <p className="pt-1 text-sm text-fg tabular-nums">{summary.summaryParts.join(" · ")}</p>
            )}
          </div>
        </div>
        <Badge
          tone={nextStep.badgeTone}
          wrap
          icon={
            nextStep.badgeTone === "brand" ? (
              <CheckIcon width={14} height={14} />
            ) : nextStep.badgeTone === "warning" || nextStep.badgeTone === "danger" ? (
              <AlertCircleIcon width={14} height={14} />
            ) : undefined
          }
        >
          {nextStep.badgeLabel}
        </Badge>
      </div>

      <div data-next-step-actions="" className="flex flex-wrap items-center gap-3 pt-1 print:hidden">
        <ButtonLink href={nextStep.primary.href} variant="primary">
          {nextStep.primary.label}
        </ButtonLink>
        {nextStep.secondary && (
          <ButtonLink href={nextStep.secondary.href} variant="secondary">
            {nextStep.secondary.label}
          </ButtonLink>
        )}
      </div>
    </section>
  )
}
