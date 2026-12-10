import { Callout } from "@/components/ui/Callout"
import { formatReportAge, RESOLVED_REPORTS_LIMIT, type AdminReportsSummary } from "@/lib/admin-reports-workbench"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * KPI summary cards and truncation disclosure banner for `/admin/reports`
 * (DOS/Give#480).
 */
export function ReportsMetricsSummary({
  summary,
  isTruncated,
  limit,
}: {
  summary: AdminReportsSummary
  isTruncated: boolean
  limit: number
}) {
  return (
    <div className="min-w-0 space-y-6">
      {isTruncated && (
        <Callout tone="warning" title={`Hàng đợi đã chạm giới hạn quét ${COUNT.format(limit)} chiến dịch chờ xử lý`}>
          <p className="text-sm">
            Hệ thống đang tải tối đa {COUNT.format(limit)} chiến dịch trên tổng số{" "}
            {COUNT.format(summary.unresolvedCampaignsCount)} chiến dịch chờ xử lý (ưu tiên chiến dịch có báo cáo mới sớm
            nhất trước). Bộ lọc, chỉ số chi tiết và tệp CSV phản ánh đúng tập dữ liệu đã tải này.
          </p>
        </Callout>
      )}

      <section aria-label="Tổng quan báo cáo chiến dịch" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Chiến dịch chờ xử lý</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.unresolvedCampaignsCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.openCampaignsCount)} có báo cáo mới ·{" "}
              {COUNT.format(summary.awaitingOnlyCampaignsCount)} chỉ chờ phản hồi
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tổng báo cáo chưa chốt</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {COUNT.format(summary.totalUnresolvedReportsCount)}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.enforcementEligibleCount)} chiến dịch có thể tạm dừng / dừng thanh toán
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Báo cáo mở lâu nhất</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {summary.oldestOpenReportAgeHours !== null ? formatReportAge(summary.oldestOpenReportAgeHours) : "—"}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {summary.oldestOpenReportAgeHours !== null
                ? `${COUNT.format(summary.urgentSlaCount)} chiến dịch quá ngưỡng SLA ≥ 48 giờ`
                : "Chưa có báo cáo mới chờ xem xét"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đã xử lý gần đây</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {COUNT.format(summary.recentlyResolvedCampaignsCount)}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.recentlyResolvedReportsCount)} báo cáo đã chốt
              {summary.isResolvedAtLimit ? ` (trong ${RESOLVED_REPORTS_LIMIT} gần nhất)` : ""}
            </p>
          </div>
        </dl>
      </section>
    </div>
  )
}
