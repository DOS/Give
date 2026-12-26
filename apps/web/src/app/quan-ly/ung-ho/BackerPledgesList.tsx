import Link from "next/link"

import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ChevronDownIcon, QrCodeIcon } from "@/components/ui/icons"
import { PledgeStatusBadge } from "@/components/ui/PledgeStatusBadge"
import { RefCode } from "@/components/ui/RefCode"
import { TabNav } from "@/components/ui/Tabs"
import { TagLink } from "@/components/ui/Tag"
import {
  BACKER_FULFILLMENT_FILTER_LABELS,
  BACKER_FULFILLMENT_FILTERS,
  BACKER_PLEDGE_STATUS_FILTER_LABELS,
  BACKER_PLEDGE_STATUS_FILTERS,
  BACKER_SURVEY_FILTER_LABELS,
  BACKER_SURVEY_FILTERS,
  backerPledgesHref,
  hasActiveBackerPledgesFilters,
  type BackerFulfillmentFilter,
  type BackerPledgeItem,
  type BackerPledgesFilters,
  type BackerPledgesPageSlice,
  type BackerPledgesSummary,
  type BackerPledgeStatusFilter,
  type BackerSurveyFilter,
} from "@/lib/backer-pledges-hub"
import { formatDateTime, formatVnd } from "@/lib/format"
import { fulfillmentLabel } from "@/lib/fulfillment"
import { deliveryMonth } from "@/lib/pledges"

import { FULFILLMENT_TONES, toneOf } from "../_components/tones"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Filterable and paginated backer pledge portfolio list (DOS/Give#453).
 *
 * Invariants:
 * - Clean `"Tất cả"` reset links strictly to `/quan-ly/ung-ho`.
 * - Out-of-range pagination (`pageSlice.isOutOfRange`) renders a friendly
 *   recovery `EmptyState` and hides `<nav aria-label="Phân trang cam kết">`.
 * - Public campaign and statement links render ONLY when `campaignHref` /
 *   `statementHref` / `statementVerifyHref` are present (gated on `isPublicStatus`
 *   + `SLUG_PATTERN`; `?q=` verify deep-links only on confirmed `paid` pledges).
 * - VietQR CTAs render ONLY when `canPayNow` is true (never when payment
 *   requests are stopped or the payment window is closed).
 */
export function BackerPledgesList({
  summary,
  filters,
  pageSlice,
}: {
  summary: BackerPledgesSummary
  filters: BackerPledgesFilters
  pageSlice: BackerPledgesPageSlice
}) {
  const isFiltered = hasActiveBackerPledgesFilters(filters)
  const showPagination = !pageSlice.isOutOfRange && pageSlice.rows.length > 0 && pageSlice.totalPages > 1

  const isAllTab = !isFiltered
  const isPayTab = filters.status === "awaiting_payment" && filters.fulfillment === "all" && filters.survey === "all"
  const isSurveyTab = filters.status === "all" && filters.fulfillment === "all" && filters.survey === "pending"
  const isShippedTab = filters.status === "all" && filters.fulfillment === "shipped" && filters.survey === "all"
  const hasSecondaryFilters = isFiltered && !isPayTab && !isSurveyTab && !isShippedTab
  const activeFilterCount =
    (filters.status !== "all" ? 1 : 0) + (filters.fulfillment !== "all" ? 1 : 0) + (filters.survey !== "all" ? 1 : 0)

  const quickActionTabs = [
    {
      href: "/quan-ly/ung-ho",
      label: "Tất cả",
      current: isAllTab,
      count: summary.totalPledgesCount,
    },
    {
      href: backerPledgesHref({ status: "awaiting_payment" }),
      label: "Cần thanh toán",
      current: isPayTab,
      count: summary.awaitingPaymentCount,
    },
    {
      href: backerPledgesHref({ survey: "pending" }),
      label: "Cần điền khảo sát",
      current: isSurveyTab,
      count: summary.pendingSurveysCount,
    },
    {
      href: backerPledgesHref({ fulfillment: "shipped" }),
      label: "Đang giao quà",
      current: isShippedTab,
      count: summary.shippedCount,
    },
  ]

  const statusCounts: Record<BackerPledgeStatusFilter, number> = {
    all: summary.totalPledgesCount,
    pledged: summary.activePledgedCount,
    awaiting_payment: summary.awaitingPaymentCount,
    paid: summary.paidPledgesCount,
    refund: summary.refundCount,
    closed: summary.closedCount,
  }

  const fulfillmentCounts: Record<BackerFulfillmentFilter, number> = {
    all: summary.totalPledgesCount,
    unreported: summary.unreportedFulfillmentCount,
    pending: summary.pendingFulfillmentCount,
    in_progress: summary.inProgressFulfillmentCount,
    shipped: summary.shippedCount,
    delivered: summary.deliveredCount,
    issue: summary.issueCount,
  }

  const surveyCounts: Record<BackerSurveyFilter, number> = {
    all: summary.totalPledgesCount,
    pending: summary.pendingSurveysCount,
    submitted: summary.submittedSurveysCount,
  }

  const rangeStart = (pageSlice.page - 1) * pageSlice.pageSize + 1
  const rangeEnd = rangeStart + pageSlice.rows.length - 1

  return (
    <section aria-labelledby="pledges-list-heading" className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id="pledges-list-heading" className="text-h2">
            Danh sách cam kết &amp; tiến độ giao quà
          </h2>
          {!pageSlice.isOutOfRange && pageSlice.rows.length > 0 && (
            <p className="mt-1 text-sm text-muted tabular-nums">
              Đang hiển thị {COUNT.format(rangeStart)}–{COUNT.format(rangeEnd)} trên tổng số{" "}
              {COUNT.format(pageSlice.total)} cam kết phù hợp.
            </p>
          )}
        </div>

        {isFiltered && (
          <Link href="/quan-ly/ung-ho" className="inline-flex min-h-11 items-center text-sm link font-medium">
            Tất cả
          </Link>
        )}
      </div>

      <div className="min-w-0 space-y-3">
        <TabNav label="Lọc nhanh cam kết" items={quickActionTabs} />

        <details
          key={hasSecondaryFilters ? "pledges-filters-open" : "pledges-filters-closed"}
          open={hasSecondaryFilters}
          data-pledges-filters-disclosure
          className="group/pledges-filters min-w-0 card px-4 py-1 sm:px-6"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span>Bộ lọc chi tiết</span>
              {hasSecondaryFilters ? (
                <Badge tone="brand" wrap data-active-filter-count={activeFilterCount}>
                  {`Đang lọc (${COUNT.format(activeFilterCount)})`}
                </Badge>
              ) : (
                <span className="hidden font-normal text-muted sm:inline">Trạng thái cam kết, giao quà, khảo sát</span>
              )}
            </span>
            <ChevronDownIcon
              width={16}
              height={16}
              aria-hidden
              className="shrink-0 text-muted transition-transform duration-150 group-open/pledges-filters:rotate-180 motion-reduce:transition-none"
            />
          </summary>

          <div className="space-y-4 border-t border-border pt-3 pb-4">
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted">Trạng thái cam kết</p>
              <nav aria-label="Lọc theo trạng thái cam kết" className="flex flex-wrap items-center gap-x-2 gap-y-4">
                {BACKER_PLEDGE_STATUS_FILTERS.map((status) => (
                  <TagLink
                    key={status}
                    href={backerPledgesHref({
                      status,
                      fulfillment: filters.fulfillment,
                      survey: filters.survey,
                    })}
                    current={filters.status === status}
                  >
                    <span>{BACKER_PLEDGE_STATUS_FILTER_LABELS[status]}</span>
                    <span className="tabular-nums">({COUNT.format(statusCounts[status])})</span>
                  </TagLink>
                ))}
              </nav>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-sm font-medium text-muted">Tình trạng giao quà</p>
              <nav aria-label="Lọc theo tình trạng giao quà" className="flex flex-wrap items-center gap-x-2 gap-y-4">
                {BACKER_FULFILLMENT_FILTERS.map((fulfillment) => (
                  <TagLink
                    key={fulfillment}
                    href={backerPledgesHref({
                      status: filters.status,
                      fulfillment,
                      survey: filters.survey,
                    })}
                    current={filters.fulfillment === fulfillment}
                  >
                    <span>{BACKER_FULFILLMENT_FILTER_LABELS[fulfillment]}</span>
                    {fulfillment !== "all" && (
                      <span className="tabular-nums">({COUNT.format(fulfillmentCounts[fulfillment])})</span>
                    )}
                  </TagLink>
                ))}
              </nav>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-sm font-medium text-muted">Khảo sát nhận quà</p>
              <nav aria-label="Lọc theo khảo sát nhận quà" className="flex flex-wrap items-center gap-x-2 gap-y-4">
                {BACKER_SURVEY_FILTERS.map((survey) => (
                  <TagLink
                    key={survey}
                    href={backerPledgesHref({
                      status: filters.status,
                      fulfillment: filters.fulfillment,
                      survey,
                    })}
                    current={filters.survey === survey}
                  >
                    <span>{BACKER_SURVEY_FILTER_LABELS[survey]}</span>
                    {survey !== "all" && <span className="tabular-nums">({COUNT.format(surveyCounts[survey])})</span>}
                  </TagLink>
                ))}
              </nav>
            </div>
          </div>
        </details>
      </div>

      {pageSlice.isOutOfRange ? (
        <EmptyState
          level={3}
          title={`Trang ${COUNT.format(pageSlice.page)} không có cam kết nào.`}
          action={
            <ButtonLink
              href={backerPledgesHref({
                status: filters.status,
                fulfillment: filters.fulfillment,
                survey: filters.survey,
                page: pageSlice.totalPages,
              })}
              variant="secondary"
            >
              Về trang {COUNT.format(pageSlice.totalPages)}
            </ButtonLink>
          }
        >
          Danh sách hiện có {COUNT.format(pageSlice.totalPages)} trang ({COUNT.format(pageSlice.total)} cam kết).
        </EmptyState>
      ) : pageSlice.rows.length === 0 ? (
        <EmptyState
          level={3}
          title="Không có cam kết nào khớp bộ lọc hiện tại."
          action={
            <ButtonLink href="/quan-ly/ung-ho" variant="secondary">
              Xem tất cả cam kết
            </ButtonLink>
          }
        >
          Thử bỏ bớt điều kiện lọc trạng thái, tiến độ giao quà hoặc khảo sát để xem toàn bộ cam kết của bạn.
        </EmptyState>
      ) : (
        <>
          <ul aria-label="Danh sách cam kết của tôi" className="divide-y divide-border card">
            {pageSlice.rows.map((item) => (
              <BackerPledgeRowCard key={item.pledge.id} item={item} />
            ))}
          </ul>

          {showPagination && (
            <nav aria-label="Phân trang cam kết" className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-muted tabular-nums">
                {`Trang ${COUNT.format(pageSlice.page)} / ${COUNT.format(pageSlice.totalPages)} (${COUNT.format(pageSlice.total)} cam kết)`}
              </p>
              <div className="flex flex-wrap gap-2">
                {pageSlice.page > 1 && (
                  <ButtonLink
                    href={backerPledgesHref({
                      status: filters.status,
                      fulfillment: filters.fulfillment,
                      survey: filters.survey,
                      page: pageSlice.page - 1,
                    })}
                    variant="secondary"
                  >
                    Trang trước
                  </ButtonLink>
                )}
                {pageSlice.page < pageSlice.totalPages && (
                  <ButtonLink
                    href={backerPledgesHref({
                      status: filters.status,
                      fulfillment: filters.fulfillment,
                      survey: filters.survey,
                      page: pageSlice.page + 1,
                    })}
                    variant="secondary"
                  >
                    Trang sau
                  </ButtonLink>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  )
}

function BackerPledgeRowCard({ item }: { item: BackerPledgeItem }) {
  const { pledge, tier } = item
  const eta = deliveryMonth(tier?.estimated_delivery)
  const tierDisplay = pledge.reward_tier_id ? tier?.title || "Phần quà của dự án" : "Ủng hộ không nhận quà"
  const trimmedCode = pledge.reference_code.trim()

  return (
    <li className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:p-6">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <PledgeStatusBadge status={pledge.status} />
          {pledge.status === "paid" && (pledge.reward_tier_id || pledge.fulfillment_status) && (
            <Badge tone={toneOf(FULFILLMENT_TONES, pledge.fulfillment_status)} wrap>
              {fulfillmentLabel(pledge.fulfillment_status)}
            </Badge>
          )}
          {item.surveyStatus === "pending" && (
            <Badge tone="warning" wrap>
              Cần trả lời khảo sát
            </Badge>
          )}
          {item.surveyStatus === "submitted" && (
            <Badge tone="brand" wrap>
              Đã trả lời khảo sát
            </Badge>
          )}
          {item.isPaymentsStopped && (pledge.status === "payment_due" || pledge.status === "partially_paid") && (
            <Badge tone="danger" wrap>
              Tạm dừng yêu cầu thanh toán
            </Badge>
          )}
        </div>

        {item.campaignHref ? (
          <Link
            href={item.campaignHref}
            className="block text-h3 break-words text-fg hover:text-primary hover:underline"
          >
            {item.campaignTitle}
          </Link>
        ) : (
          <p className="text-h3 break-words text-fg">{item.campaignTitle}</p>
        )}

        <p className="text-sm text-fg">
          <span className="font-medium">{tierDisplay}</span>
          {eta && <span className="text-muted"> · Dự kiến giao {eta}</span>}
          {tier?.requires_shipping && <span className="text-muted"> · Có giao hàng</span>}
        </p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
          <span className="font-semibold text-fg">
            {pledge.status === "paid"
              ? item.isVnd
                ? `Đã thanh toán ${formatVnd(item.confirmedVnd)}`
                : `Đã thanh toán (${item.asset})`
              : `Cam kết ${formatVnd(pledge.intended_amount)}`}
          </span>

          {pledge.status === "paid" && pledge.received_amount !== pledge.intended_amount && item.isVnd && (
            <span className="text-muted">· Cam kết ban đầu {formatVnd(pledge.intended_amount)}</span>
          )}

          {pledge.status === "partially_paid" && (
            <span className="text-muted">· Đã ghi nhận {formatVnd(pledge.received_amount)}</span>
          )}

          {(pledge.status === "payment_due" || pledge.status === "partially_paid") && (
            <span className={item.isPaymentsStopped ? "font-medium text-danger" : "text-muted"}>
              {item.isPaymentsStopped
                ? "· Đừng chuyển tiền khi yêu cầu thanh toán đang tạm dừng"
                : item.isPaymentWindowClosed
                  ? "· Đã quá hạn thanh toán"
                  : pledge.payment_due_at
                    ? `· Hạn thanh toán ${formatDateTime(pledge.payment_due_at)}`
                    : "· Đang chờ thanh toán"}
            </span>
          )}

          {pledge.status === "refund_due" && pledge.refund_due_at && (
            <span className="text-muted">· Hạn hoàn tiền {formatDateTime(pledge.refund_due_at)}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted tabular-nums">
          {trimmedCode.length > 0 && (
            <>
              <RefCode>{trimmedCode}</RefCode>
              <CopyButton
                value={trimmedCode}
                name={`mã cam kết ${trimmedCode}`}
                className="min-h-11 px-3 text-sm print:hidden"
              />
            </>
          )}
          <span>
            {trimmedCode.length > 0 ? "· " : ""}Tạo lúc {formatDateTime(pledge.created_at)}
          </span>
          {pledge.status === "paid" && pledge.fulfillment_updated_at && (
            <span>· Cập nhật giao quà {formatDateTime(pledge.fulfillment_updated_at)}</span>
          )}
        </div>

        {pledge.status === "paid" && pledge.fulfillment_note && (
          <p className="rounded-md bg-surface px-3 py-2 text-sm break-words whitespace-pre-line text-fg">
            <span className="font-medium text-muted">Ghi chú giao quà: </span>
            {pledge.fulfillment_note}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-col sm:items-end">
        {item.canPayNow && (
          <ButtonLink href={item.detailHref} size="sm">
            <QrCodeIcon aria-hidden />
            <span>Thanh toán VietQR</span>
          </ButtonLink>
        )}

        {item.surveyStatus === "pending" && item.surveyHref && (
          <ButtonLink href={item.surveyHref} variant={item.canPayNow ? "secondary" : "primary"} size="sm">
            Trả lời khảo sát
          </ButtonLink>
        )}

        <ButtonLink href={item.detailHref} variant="secondary" size="sm">
          {pledge.status === "paid" ? "Biên nhận & chi tiết" : "Chi tiết cam kết"}
        </ButtonLink>

        {item.statementVerifyHref ? (
          <Link href={item.statementVerifyHref} className="inline-flex min-h-11 items-center text-sm link">
            Đối chiếu sao kê
          </Link>
        ) : (
          item.statementHref && (
            <Link href={item.statementHref} className="inline-flex min-h-11 items-center text-sm link">
              Sao kê công khai
            </Link>
          )
        )}
      </div>
    </li>
  )
}
