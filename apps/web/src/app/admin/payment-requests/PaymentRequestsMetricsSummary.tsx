import { ProgressBar } from "@/components/ProgressBar"
import { Callout } from "@/components/ui/Callout"
import { formatCollectionPercent, type AdminPaymentRequestsSummary } from "@/lib/admin-payment-requests-workbench"
import { formatVnd } from "@/lib/format"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * KPI summary cards and truncation disclosure banner for `/admin/payment-requests`
 * (DOS/Give#468).
 */
export function PaymentRequestsMetricsSummary({
  summary,
  isTruncated,
  limit,
}: {
  summary: AdminPaymentRequestsSummary
  isTruncated: boolean
  limit: number
}) {
  return (
    <div className="min-w-0 space-y-6">
      {isTruncated && (
        <Callout tone="warning" title={`Danh sách đã chạm giới hạn hiển thị ${COUNT.format(limit)} dự án đạt mục tiêu`}>
          <p className="text-sm">
            Hệ thống đang tải tối đa {COUNT.format(limit)} dự án ủng hộ đã đạt mục tiêu (ưu tiên các dự án đang tạm dừng
            trước). Các chỉ số KPI và tệp CSV phản ánh đúng tập dữ liệu đã tải này.
          </p>
        </Callout>
      )}

      <section aria-label="Tổng quan yêu cầu thanh toán" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Dự án đã đạt mục tiêu</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.totalCampaigns)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.activeCount)} đang thu · {COUNT.format(summary.stoppedCount)} đang tạm dừng
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tỷ lệ thu thanh toán</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {formatCollectionPercent(summary.overallCollectionRatePercent)}
            </dd>
            <ProgressBar
              percent={summary.overallCollectionRatePercent}
              label="Tỷ lệ thu thanh toán tổng thể"
              size="sm"
              className="mt-3"
            />
            <p className="mt-2 text-sm text-muted tabular-nums">
              {formatVnd(summary.totalPaidVnd)} / {formatVnd(summary.totalPledgedVnd)}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Còn chờ thanh toán</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{formatVnd(summary.totalUnpaidVnd)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              Tổng {COUNT.format(summary.totalBackersCount)} lượt người đồng hành
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Hoàn tiền còn nợ</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{formatVnd(summary.totalRefundOwedVnd)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.refundOwedCount)} dự án có hoàn tiền còn nợ
            </p>
          </div>
        </dl>
      </section>
    </div>
  )
}
