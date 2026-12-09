import { Callout } from "@/components/ui/Callout"
import { UNEXPLAINED_SCAN_LIMIT, type AdminRefundsSummary } from "@/lib/admin-refunds-workbench"
import { formatDate, formatVnd } from "@/lib/format"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * KPI summary cards and truncation warning banner for `/admin/refunds`
 * (DOS/Give#465).
 */
export function RefundsMetricsSummary({ summary }: { summary: AdminRefundsSummary }) {
  const overdueCount = summary.agingCounts.overdue_7d
  const warningCount = summary.agingCounts.warning_3d
  const freshCount = summary.agingCounts.fresh
  const scanLimit = summary.scanLimit || UNEXPLAINED_SCAN_LIMIT

  return (
    <div className="min-w-0 space-y-6">
      {summary.truncated && (
        <Callout
          tone="warning"
          title={`Danh sách đã chạm giới hạn quét ${COUNT.format(scanLimit)} khoản tiền ra chờ lâu nhất`}
        >
          <p className="text-sm">
            Hệ thống đang quét tối đa {COUNT.format(scanLimit)} khoản tiền ra chưa giải trình cũ nhất. Chiến dịch chỉ có
            khoản mới hơn có thể chưa hiện ở đây; các chỉ số KPI và tệp CSV xuất ra phản ánh đúng tập đã quét này.
          </p>
        </Callout>
      )}

      <section aria-label="Tổng quan khoản tiền ra chưa giải trình" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tổng tiền ra chưa giải trình</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{formatVnd(summary.totalAmountVnd)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.totalUnexplainedCount)} khoản đang chờ giải trình
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Chiến dịch bị ảnh hưởng</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.affectedCampaignsCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(overdueCount)} quá hạn · {COUNT.format(warningCount)} chờ 3–6 ngày ·{" "}
              {COUNT.format(freshCount)} mới &lt; 3 ngày
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Quá hạn &gt;= 7 ngày</dt>
            <dd
              className={
                overdueCount > 0 ? "mt-2 text-figure text-danger tabular-nums" : "mt-2 text-figure text-fg tabular-nums"
              }
            >
              {COUNT.format(overdueCount)} chiến dịch
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.agingTransferCounts.overdue_7d)} khoản ·{" "}
              {formatVnd(summary.agingAmountVnd.overdue_7d)}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Thời gian chờ lâu nhất</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {summary.affectedCampaignsCount > 0 ? `${COUNT.format(summary.oldestWaitDays)} ngày` : "0 ngày"}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {summary.oldestBookedAt ? `Khoản cũ nhất: ${formatDate(summary.oldestBookedAt)}` : "Không có khoản chờ"}
            </p>
          </div>
        </dl>
      </section>
    </div>
  )
}
