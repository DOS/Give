import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { DownloadIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { requireSession } from "@/lib/auth/session"
import {
  BACKER_FULFILLMENT_FILTER_LABELS,
  BACKER_PLEDGE_STATUS_FILTER_LABELS,
  BACKER_PLEDGES_MAX_ROWS,
  BACKER_SURVEY_FILTER_LABELS,
  backerPledgesExportFilename,
  backerPledgesExportHref,
  backerPledgesHref,
  filterBackerPledges,
  hasActiveBackerPledgesFilters,
  loadBackerPledgesHub,
  paginateBackerPledges,
  parseBackerPledgesFilters,
  type BackerPledgesHubData,
} from "@/lib/backer-pledges-hub"
import { formatVnd } from "@/lib/format"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"

import { BackerPledgesList } from "./BackerPledgesList"
import { BackerSurveyBanner } from "./BackerSurveyBanner"
import { PrintBackerPledgesButton } from "./PrintBackerPledgesButton"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Cam kết & phần quà của tôi",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/ung-ho` (DOS/Give#1285).
 * Kept static and local inside `[data-backer-pledges-root]` so `globals.css` and
 * sibling routes stay untouched, unmounts cleanly on navigation, enforces A4 portrait
 * margins and dark-on-white ink, hides interactive filters/actions/copy buttons in
 * print, protects headings and individual pledge rows from mid-page splits, and lets
 * tall pledge lists paginate cleanly across A4 pages.
 */
const BACKER_PLEDGES_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-backer-pledges-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-backer-pledges-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-backer-pledges-root]) > div:not(:has([data-backer-pledges-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-backer-pledges-root]) > div:has([data-backer-pledges-root]) {",
  "    margin-top: 0 !important;",
  "  }",
  "  [data-backer-pledges-root] nav,",
  "  [data-backer-pledges-root] button,",
  "  [data-backer-pledges-root] [data-pledges-filters-disclosure],",
  '  [data-backer-pledges-root] > header > p:has(> a[href="/quan-ly/dong-gop"]),',
  '  [data-backer-pledges-root] a[href="/quan-ly/ung-ho"],',
  '  [data-backer-pledges-root] section[aria-label="Khảo sát nhận quà đang chờ trả lời"] a,',
  '  [data-backer-pledges-root] ul[aria-label="Danh sách cam kết của tôi"] > li > div + div,',
  "  [data-backer-pledges-root] .btn,",
  "  [data-backer-pledges-root] .btn-primary,",
  "  [data-backer-pledges-root] .btn-secondary {",
  "    display: none !important;",
  "  }",
  '  [data-backer-pledges-root] ul[aria-label="Danh sách cam kết của tôi"] {',
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  '  [data-backer-pledges-root] section[aria-labelledby="pledges-summary-heading"],',
  '  [data-backer-pledges-root] section[aria-label="Khảo sát nhận quà đang chờ trả lời"] li,',
  '  [data-backer-pledges-root] ul[aria-label="Danh sách cam kết của tôi"] > li {',
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  [data-backer-pledges-root] h1,",
  "  [data-backer-pledges-root] h2,",
  "  [data-backer-pledges-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Backer Reward Fulfillment Command Center & Backing Portfolio Hub
 * (`/quan-ly/ung-ho`, DOS/Give#453).
 *
 * Security, privacy, and money invariants:
 * - Strict `force-dynamic`, `noindex, nofollow`, caller-authenticated
 *   `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Sanitizes allowlisted query params before passing `returnPath` to
 *   `requireSession` and redirects expired/rejected JWTs (`isSessionRejected`)
 *   cleanly to `/auth/login?return_path=...`.
 * - Non-auth DB errors fail closed (propagate to `error.tsx`; never render
 *   fake `0 ₫` or empty states on DB failure).
 * - Confirmed backed VND sums strictly `received_amount` where `status === "paid"`
 *   on VND campaigns (with explicit disclosure if any non-VND pledge exists).
 * - Bounded 5,000-row `(created_at DESC, id DESC)` keyset scan with explicit
 *   truncation banner when > 5,000 pledges exist.
 */
export default async function MyBackerPledgesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const resolvedSearch = searchParams ? await searchParams : {}
  const filters = parseBackerPledgesFilters(resolvedSearch)
  const returnPath = backerPledgesHref(filters)
  const session = await requireSession(returnPath)

  const db = dbAs(session.accessToken)
  const now = new Date()
  let hub: BackerPledgesHubData

  try {
    hub = await loadBackerPledgesHub(db, session.user.id, now)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterBackerPledges(hub.items, filters)
  const pageSlice = paginateBackerPledges(filteredItems, filters.page)
  const isFiltered = hasActiveBackerPledgesFilters(filters)
  const activeFilterParts = [
    filters.status !== "all" ? `Trạng thái: ${BACKER_PLEDGE_STATUS_FILTER_LABELS[filters.status]}` : null,
    filters.fulfillment !== "all" ? `Giao quà: ${BACKER_FULFILLMENT_FILTER_LABELS[filters.fulfillment]}` : null,
    filters.survey !== "all" ? `Khảo sát: ${BACKER_SURVEY_FILTER_LABELS[filters.survey]}` : null,
  ].filter((part): part is string => part !== null)
  const exportHref = backerPledgesExportHref(filters)
  const exportFilename = backerPledgesExportFilename(filters)
  const { summary } = hub

  return (
    <MePage section="contributions">
      <div data-backer-pledges-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-backer-pledges-print-css="">{BACKER_PLEDGES_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: "/quan-ly/dong-gop", label: "Ủng hộ của tôi" }}
          title="Cam kết & phần quà của tôi"
          actions={
            <>
              <PrintBackerPledgesButton />
              <a
                href={exportHref}
                download={exportFilename}
                className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
              >
                <DownloadIcon aria-hidden />
                <span>{isFiltered ? "Tải danh sách đang lọc (CSV)" : "Tải danh sách cam kết (CSV)"}</span>
              </a>
            </>
          }
        >
          <p>Xem nhanh các cam kết cần chuyển khoản VietQR, khảo sát nhận quà đang mở và tiến độ giao quà của bạn.</p>
        </PageHeader>

        {hub.isTruncated && (
          <Callout tone="warning" title="Dữ liệu hiển thị đang được giới hạn">
            <p className="tabular-nums">
              Tổng số liệu và danh sách đang tính trên {COUNT.format(BACKER_PLEDGES_MAX_ROWS)} cam kết mới nhất của bạn.
              Hãy dùng bộ lọc trạng thái hoặc tải CSV để đối chiếu từng nhóm cụ thể.
            </p>
          </Callout>
        )}

        {hub.items.length === 0 ? (
          <EmptyState
            level={2}
            icon={<SparkIcon width={40} height={40} />}
            title="Bạn chưa có cam kết dự án sáng tạo nào."
            action={
              <ButtonLink href="/chien-dich?type=back" className="print:hidden">
                Khám phá dự án sáng tạo
              </ButtonLink>
            }
          >
            Khi bạn chọn một phần quà trên dự án sáng tạo (mô hình đủ mục tiêu mới thực hiện), Give sẽ theo dõi tiến độ
            đạt mục tiêu, hạn chuyển khoản VietQR, khảo sát và trạng thái giao quà ngay tại đây.
          </EmptyState>
        ) : (
          <>
            <BackerSurveyBanner pendingSurveys={hub.pendingSurveys} activeSurveyFilter={filters.survey} />

            <div className="min-w-0">
              <section aria-labelledby="pledges-summary-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h2 id="pledges-summary-heading" className="text-h3 text-fg">
                      Tổng quan cam kết của bạn
                    </h2>
                    <InfoTip label="Cách hoạt động của cam kết dự án sáng tạo">
                      Dự án sáng tạo áp dụng cơ chế đủ 100% mục tiêu mới thực hiện: khi dự án đạt mục tiêu, hệ thống mở
                      hạn chuyển khoản VietQR → bạn trả lời khảo sát nhận quà (nếu có) → theo dõi tiến độ giao quà ngay
                      tại đây.
                    </InfoTip>
                  </div>
                  <p className="text-sm text-muted tabular-nums">
                    {COUNT.format(summary.totalPledgesCount)} cam kết hiện hành
                  </p>
                </div>

                <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
                  <div>
                    <dt className="text-sm text-muted">Tổng đã thanh toán (VND)</dt>
                    <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">
                      {formatVnd(summary.confirmedBackedVnd)}
                    </dd>
                    <dd className="mt-1 text-sm text-muted tabular-nums">
                      {COUNT.format(summary.paidPledgesCount)} cam kết đã thanh toán khớp sao kê
                    </dd>
                    {summary.nonVndPaidCount > 0 && (
                      <dd className="mt-1 text-sm text-muted">
                        Chưa cộng {COUNT.format(summary.nonVndPaidCount)} cam kết bằng {summary.nonVndAssets.join(", ")}{" "}
                        (chỉ tổng hợp VND).
                      </dd>
                    )}
                  </div>

                  <div>
                    <dt className="text-sm text-muted">Đang hoạt động &amp; chờ chuyển khoản</dt>
                    <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
                      {COUNT.format(summary.activePledgedCount + summary.awaitingPaymentCount)}
                    </dd>
                    <dd className="mt-1 text-sm text-muted tabular-nums">
                      {COUNT.format(summary.activePledgedCount)} đang cam kết ·{" "}
                      {COUNT.format(summary.awaitingPaymentCount)} chờ thanh toán
                    </dd>
                    {summary.awaitingPaymentCount > 0 && (
                      <dd className="mt-1 text-sm print:hidden">
                        <Link href={backerPledgesHref({ status: "awaiting_payment" })} className="link font-medium">
                          Xem {COUNT.format(summary.payableNowCount)} mã VietQR sẵn sàng
                        </Link>
                      </dd>
                    )}
                  </div>

                  <div>
                    <dt className="text-sm text-muted">Khảo sát nhận quà</dt>
                    <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
                      {COUNT.format(summary.pendingSurveysCount)}
                    </dd>
                    <dd className="mt-1 text-sm text-muted tabular-nums">
                      Đang chờ trả lời · {COUNT.format(summary.submittedSurveysCount)} đã hoàn tất
                    </dd>
                    {summary.pendingSurveysCount > 0 && (
                      <dd className="mt-1 text-sm print:hidden">
                        <Link href={backerPledgesHref({ survey: "pending" })} className="link font-medium">
                          Lọc cam kết cần khảo sát
                        </Link>
                      </dd>
                    )}
                  </div>

                  <div>
                    <dt className="text-sm text-muted">Tiến độ giao quà</dt>
                    <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
                      {COUNT.format(summary.deliveredCount)} đã giao
                    </dd>
                    <dd className="mt-1 text-sm text-muted tabular-nums">
                      {COUNT.format(summary.shippedCount)} đã gửi đi ·{" "}
                      {COUNT.format(summary.inProgressFulfillmentCount + summary.pendingFulfillmentCount)} đang xử lý
                      {summary.issueCount > 0 ? ` · ${COUNT.format(summary.issueCount)} có vấn đề` : ""}
                    </dd>
                  </div>
                </dl>
              </section>
              {activeFilterParts.length > 0 && (
                <p data-print-active-filters="" className="mt-4 hidden text-sm text-muted print:block">
                  Đang lọc ({COUNT.format(activeFilterParts.length)}): {activeFilterParts.join(" · ")}
                </p>
              )}
            </div>

            <BackerPledgesList summary={summary} filters={filters} pageSlice={pageSlice} />
          </>
        )}
      </div>
    </MePage>
  )
}
