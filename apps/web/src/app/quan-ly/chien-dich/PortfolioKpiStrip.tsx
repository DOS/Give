import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { formatVnd } from "@/lib/format"
import {
  hasActiveMyCampaignsFilters,
  myCampaignsExportFilename,
  myCampaignsExportHref,
  myCampaignsHref,
  type MyCampaignsFilters,
  type MyCampaignsPortfolioSummary,
} from "@/lib/my-campaigns-workbench"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Portfolio KPI summary strip for `/quan-ly/chien-dich` (DOS/Give#477).
 *
 * Uses semantic `<dl>` cards (zero `<li>` elements) and respects `#264`
 * owner-only isolation by surfacing only workspace-wide portfolio totals and
 * caller-permitted pending action counts.
 */
export function PortfolioKpiStrip({
  summary,
  filters,
}: {
  summary: MyCampaignsPortfolioSummary
  filters: MyCampaignsFilters
}) {
  const isFiltered = hasActiveMyCampaignsFilters(filters)
  const exportHref = myCampaignsExportHref(filters)
  const exportFilename = myCampaignsExportFilename(filters)

  return (
    <section aria-labelledby="campaigns-portfolio-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="campaigns-portfolio-heading" className="text-h3 text-fg">
            Tổng quan danh mục chiến dịch
          </h2>
          <p className="mt-0.5 text-sm text-muted tabular-nums">
            {COUNT.format(summary.totalCount)} chiến dịch trong không gian
          </p>
        </div>
        <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
          <DownloadIcon aria-hidden />
          <span>{isFiltered ? "Tải CSV đang lọc" : "Tải CSV danh mục"}</span>
        </a>
      </div>

      <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
        <div>
          <dt className="text-sm text-muted">Tổng chiến dịch</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">{COUNT.format(summary.totalCount)}</dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {COUNT.format(summary.ownedCount)} chủ chiến dịch · {COUNT.format(summary.editorCount)} đồng tổ chức
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Đang gây quỹ</dt>
          <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">{COUNT.format(summary.liveCount)}</dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {COUNT.format(summary.draftAndPendingCount)} nháp / chờ duyệt · {COUNT.format(summary.endedCount)} đã kết
            thúc
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Tổng gây quỹ (VND)</dt>
          <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">
            {summary.hasRaisedTotals ? formatVnd(summary.totalRaisedVnd) : "—"}
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {summary.publicCount === 0
              ? "Chưa có chiến dịch công khai"
              : summary.hasRaisedTotals
                ? `Tổng hợp trên ${COUNT.format(summary.raisedAvailableCount)} chiến dịch công khai`
                : "Tạm thời chưa tải được tổng tiền"}
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Mục chờ xử lý</dt>
          <dd className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-h2 font-bold text-fg tabular-nums">
            <span>{COUNT.format(summary.totalActionCount)}</span>
            {summary.totalActionCount > 0 && (
              <Badge tone={summary.hasWarningActions ? "warning" : "brand"} wrap>
                Ưu tiên
              </Badge>
            )}
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {summary.totalActionCount > 0 ? (
              <Link
                href={myCampaignsHref({
                  status: "needs_action",
                  type: filters.type,
                  role: filters.role,
                  q: filters.q,
                  sort: filters.sort,
                })}
                className="link font-medium"
              >
                Lọc {COUNT.format(summary.campaignsNeedingActionCount)} chiến dịch có việc chờ
              </Link>
            ) : (
              "Không có mục tồn đọng."
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}
