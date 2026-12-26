import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { CloseIcon, DownloadIcon, LedgerIcon, ShieldIcon, UsersIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { TagLink } from "@/components/ui/Tag"
import {
  AMBASSADOR_HUB_SORT_LABELS,
  AMBASSADOR_HUB_SORTS,
  AMBASSADOR_HUB_STATUS_FILTERS,
  AMBASSADOR_HUB_STATUS_LABELS,
  AMBASSADOR_HUB_TYPE_FILTERS,
  AMBASSADOR_HUB_TYPE_LABELS,
  ambassadorHubExportFilename,
  ambassadorHubExportHref,
  ambassadorHubHref,
  buildAmbassadorKitItem,
  countActiveAmbassadorHubFilters,
  filterAndSortAmbassadorLinks,
  formatAmbassadorCount,
  formatAmbassadorVnd,
  hasActiveAmbassadorHubFilters,
  parseAmbassadorHubFilters,
  summarizeAmbassadorHub,
} from "@/lib/ambassador-hub"
import { listMyAmbassadorLinks, type MyAmbassadorLink } from "@/lib/ambassadors"
import { siteOrigin } from "@/lib/auth/origin"
import { requireSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MeDetail } from "../_components/MePage"

import { updateMyAmbassadorProfileAction } from "./actions"
import { AmbassadorKitCard } from "./AmbassadorKitCard"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Trung tâm Đại sứ lan tỏa",
  robots: { index: false, follow: false },
}

/**
 * Peer-to-Peer Ambassador Hub & Growth Kit (`/quan-ly/dai-su`, DOS/Give#443).
 *
 * Security, privacy & Decree 93 invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Handles expired/rejected JWT (`isSessionRejected`) with a clean redirect to
 *   `/auth/login?return_path=...`.
 * - Fails closed on database/RPC errors (never swallows errors into fake `0 ₫`).
 * - Zero donor PII: renders only net matched aggregates from `list_my_ambassador_links()`.
 */
export default async function AmbassadorsHubPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAmbassadorHubFilters(searchParams ? await searchParams : {})
  const returnPath = ambassadorHubHref(filters)
  const session = await requireSession(returnPath)

  const db = dbAs(session.accessToken)
  let links: MyAmbassadorLink[]
  try {
    links = await listMyAmbassadorLinks(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const origin = siteOrigin()
  const summary = summarizeAmbassadorHub(links)
  const visibleLinks = filterAndSortAmbassadorLinks(links, filters)
  const kits = visibleLinks.map((link) => buildAmbassadorKitItem(link, origin))
  const hasFilters = hasActiveAmbassadorHubFilters(filters)
  const activeFilterCount = countActiveAmbassadorHubFilters(filters)
  const resetHref = ambassadorHubHref()
  const exportHref = ambassadorHubExportHref(filters)
  const exportFilename = ambassadorHubExportFilename(filters)
  const formKey = [filters.status, filters.type, filters.sort].join("\0")

  return (
    <MeDetail>
      <PageHeader
        back={{ href: "/quan-ly", label: "Hồ sơ của tôi" }}
        title="Trung tâm Đại sứ lan tỏa"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink
              href="/quan-ly/dai-su/chung-nhan"
              variant={summary.certificateEligible ? "primary" : "secondary"}
              size="sm"
            >
              <ShieldIcon aria-hidden />
              <span>Chứng nhận tác động (A4)</span>
            </ButtonLink>
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              <DownloadIcon aria-hidden />
              <span>Xuất báo cáo lan tỏa</span>
            </a>
          </div>
        }
      >
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span>Sao chép liên kết chia sẻ, mẫu bài đăng, áp phích in và theo dõi đóng góp lan tỏa thực tế.</span>
          <InfoTip label="Cách ghi nhận tác động lan tỏa">
            Mỗi lượt ủng hộ qua liên kết chia sẻ của bạn được ghi nhận sau khi ngân hàng đối soát (đã trừ khoản hoàn
            tiền) và không hiển thị thông tin cá nhân người ủng hộ.
          </InfoTip>
        </span>
      </PageHeader>

      {/* Verified KPI Summary */}
      <section aria-labelledby="ambassador-kpi-heading" className="min-w-0 space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h2 id="ambassador-kpi-heading" className="text-h2">
            Tổng quan tác động đã đối soát
          </h2>
          <Badge tone={summary.certificateEligible ? "brand" : "neutral"} wrap>
            {summary.certificateEligible ? "Đủ điều kiện mở Chứng nhận A4" : "Chưa mở khóa Chứng nhận A4"}
          </Badge>
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="min-w-0 rounded-md bg-primary-soft/60 p-3 sm:p-4">
            <dt className="inline-flex items-center gap-1 text-sm font-medium text-muted">
              <span>Tổng đã lan tỏa</span>
              <InfoTip label="Chi tiết số tiền đã lan tỏa">
                Đã trừ khoản hoàn tiền. Từ thiện: {formatAmbassadorVnd(summary.giveMatchedVnd)} · Dự án:{" "}
                {formatAmbassadorVnd(summary.backMatchedVnd)}.
              </InfoTip>
            </dt>
            <dd className="mt-1 text-h3 break-words text-primary tabular-nums sm:text-h2">
              {formatAmbassadorVnd(summary.totalMatchedVnd)}
            </dd>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-3 sm:p-4">
            <dt className="inline-flex items-center gap-1 text-sm font-medium text-muted">
              <span>Lượt ủng hộ</span>
              <InfoTip label="Chi tiết lượt ủng hộ đã đối soát">
                Đã đối soát trên {formatAmbassadorCount(summary.activeMatchedLinksCount)} chiến dịch có đóng góp.
              </InfoTip>
            </dt>
            <dd className="mt-1 text-h3 text-fg tabular-nums sm:text-h2">
              {formatAmbassadorCount(summary.totalMatchedCount)}
            </dd>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-3 sm:p-4">
            <dt className="inline-flex items-center gap-1 text-sm font-medium text-muted">
              <span>Liên kết chia sẻ</span>
              <InfoTip label="Chi tiết liên kết chia sẻ">
                {formatAmbassadorCount(summary.liveLinksCount)} đang gây quỹ ·{" "}
                {formatAmbassadorCount(summary.leaderboardVisibleCount)} hiện trên bảng lan tỏa.
              </InfoTip>
            </dt>
            <dd className="mt-1 text-h3 text-fg tabular-nums sm:text-h2">
              {formatAmbassadorCount(summary.totalLinks)}
            </dd>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-3 sm:p-4">
            <dt className="text-sm font-medium text-muted">Chứng nhận A4</dt>
            <dd className="mt-1 text-base font-semibold text-fg">
              {summary.certificateEligible ? "Sẵn sàng in / lưu PDF" : "Cần ít nhất 1 lượt đối soát"}
            </dd>
            <p className="mt-0.5 text-sm">
              <Link href="/quan-ly/dai-su/chung-nhan" className="link">
                {summary.certificateEligible ? "Mở chứng nhận →" : "Xem điều kiện →"}
              </Link>
            </p>
          </div>
        </dl>
      </section>

      {/* Growth Kit List + Filters */}
      <section aria-labelledby="ambassador-kit-heading" className="min-w-0 space-y-5 border-t border-border pt-6">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <h2 id="ambassador-kit-heading" className="flex min-w-0 flex-wrap items-center gap-3 text-h2">
            <span>Bộ công cụ lan tỏa theo chiến dịch</span>
            <Badge tone={hasFilters ? "brand" : "neutral"}>
              {hasFilters
                ? `${formatAmbassadorCount(kits.length)} / ${formatAmbassadorCount(links.length)}`
                : formatAmbassadorCount(links.length)}
            </Badge>
          </h2>
        </div>

        {(links.length > 0 || hasFilters) && (
          <div className="space-y-4">
            {/* Quick status pills with clean "Tất cả" reset pill clearing all filters */}
            <div
              role="group"
              aria-label="Lọc nhanh theo trạng thái chiến dịch"
              className="flex flex-wrap items-center gap-x-2 gap-y-4"
            >
              <TagLink href={resetHref} current={!hasFilters}>
                Tất cả ({formatAmbassadorCount(summary.totalLinks)})
              </TagLink>
              <TagLink
                href={
                  filters.status === "live"
                    ? ambassadorHubHref({ status: "all", type: filters.type, sort: filters.sort })
                    : ambassadorHubHref({ status: "live", type: filters.type, sort: filters.sort })
                }
                current={filters.status === "live"}
              >
                Đang gây quỹ ({formatAmbassadorCount(summary.liveLinksCount)})
              </TagLink>
              <TagLink
                href={
                  filters.status === "ended"
                    ? ambassadorHubHref({ status: "all", type: filters.type, sort: filters.sort })
                    : ambassadorHubHref({ status: "ended", type: filters.type, sort: filters.sort })
                }
                current={filters.status === "ended"}
              >
                Đã kết thúc ({formatAmbassadorCount(summary.endedLinksCount)})
              </TagLink>
              {(summary.otherLinksCount > 0 || filters.status === "other") && (
                <TagLink
                  href={
                    filters.status === "other"
                      ? ambassadorHubHref({ status: "all", type: filters.type, sort: filters.sort })
                      : ambassadorHubHref({ status: "other", type: filters.type, sort: filters.sort })
                  }
                  current={filters.status === "other"}
                >
                  Chờ mở / Khác ({formatAmbassadorCount(summary.otherLinksCount)})
                </TagLink>
              )}
            </div>

            {/* Structured filter & sort form */}
            <form
              key={formKey}
              action={resetHref}
              method="get"
              aria-label="Lọc và sắp xếp liên kết đồng hành"
              className="space-y-4 card p-4 sm:p-6"
            >
              <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
                <div>
                  <label htmlFor="ambassadors-filter-status" className="label">
                    Trạng thái chiến dịch
                  </label>
                  <select id="ambassadors-filter-status" name="status" className="field" defaultValue={filters.status}>
                    {AMBASSADOR_HUB_STATUS_FILTERS.map((value) => (
                      <option key={value} value={value}>
                        {AMBASSADOR_HUB_STATUS_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="ambassadors-filter-type" className="label">
                    Loại chiến dịch
                  </label>
                  <select id="ambassadors-filter-type" name="type" className="field" defaultValue={filters.type}>
                    {AMBASSADOR_HUB_TYPE_FILTERS.map((value) => (
                      <option key={value} value={value}>
                        {AMBASSADOR_HUB_TYPE_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="ambassadors-filter-sort" className="label">
                    Sắp xếp theo
                  </label>
                  <select id="ambassadors-filter-sort" name="sort" className="field" defaultValue={filters.sort}>
                    {AMBASSADOR_HUB_SORTS.map((value) => (
                      <option key={value} value={value}>
                        {AMBASSADOR_HUB_SORT_LABELS[value]}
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
                  {hasFilters && (
                    <Link href={resetHref} className="inline-flex min-h-11 items-center text-sm link">
                      Xóa bộ lọc
                    </Link>
                  )}
                </div>
                <p className="text-sm text-muted tabular-nums">
                  Hiển thị {formatAmbassadorCount(kits.length)} liên kết đồng hành
                </p>
              </div>
            </form>

            {activeFilterCount > 0 && (
              <div
                role="group"
                aria-label="Bộ lọc đang áp dụng"
                className="flex flex-wrap items-center gap-x-2 gap-y-4 text-sm"
              >
                <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
                {filters.status !== "all" && (
                  <TagLink
                    href={ambassadorHubHref({ status: "all", type: filters.type, sort: filters.sort })}
                    aria-label={`Bỏ lọc trạng thái ${AMBASSADOR_HUB_STATUS_LABELS[filters.status]}`}
                  >
                    <span>Trạng thái: {AMBASSADOR_HUB_STATUS_LABELS[filters.status]}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {filters.type !== "all" && (
                  <TagLink
                    href={ambassadorHubHref({ status: filters.status, type: "all", sort: filters.sort })}
                    aria-label={`Bỏ lọc loại ${AMBASSADOR_HUB_TYPE_LABELS[filters.type]}`}
                  >
                    <span>Loại: {AMBASSADOR_HUB_TYPE_LABELS[filters.type]}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {filters.sort !== "impact" && (
                  <TagLink
                    href={ambassadorHubHref({ status: filters.status, type: filters.type, sort: "impact" })}
                    aria-label={`Bỏ sắp xếp ${AMBASSADOR_HUB_SORT_LABELS[filters.sort]}`}
                  >
                    <span>Sắp xếp: {AMBASSADOR_HUB_SORT_LABELS[filters.sort]}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                <Link href={resetHref} className="inline-flex min-h-11 items-center link">
                  Tất cả
                </Link>
              </div>
            )}
          </div>
        )}

        {links.length === 0 ? (
          <EmptyState
            level={3}
            icon={<UsersIcon width={40} height={40} />}
            title="Bạn chưa có liên kết đồng hành nào."
            action={<ButtonLink href="/chien-dich">Khám phá chiến dịch</ButtonLink>}
          >
            Mở một chiến dịch đang gây quỹ trên Give và chọn “Tạo link kêu gọi giúp chiến dịch” để nhận bộ công cụ chia
            sẻ, poster in A4/A5 và theo dõi tác động đối soát thực tế tại đây.
          </EmptyState>
        ) : kits.length === 0 ? (
          <EmptyState
            level={3}
            icon={<LedgerIcon width={40} height={40} />}
            title="Không có liên kết đồng hành nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary">
                Tất cả
              </ButtonLink>
            }
          >
            Hãy thử đặt lại trạng thái hoặc loại chiến dịch để xem toàn bộ liên kết đồng hành của bạn.
          </EmptyState>
        ) : (
          <div className="space-y-4">
            {kits.map((kit) => (
              <AmbassadorKitCard
                key={kit.link.ref_code}
                kit={kit}
                updateProfileAction={updateMyAmbassadorProfileAction}
              />
            ))}
          </div>
        )}
      </section>
    </MeDetail>
  )
}
