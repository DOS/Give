import { Callout } from "@/components/ui/Callout"
import { ADMIN_UNMATCHED_SCAN_LIMIT, type AdminUnmatchedSummary } from "@/lib/admin-unmatched-workbench"
import { formatVnd } from "@/lib/format"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Formats a VND-only KPI total honestly: never displays `"0 ₫"` alongside a
 * positive transaction count when all rows in that bucket are non-VND.
 */
function formatHonestVndTotal(vndAmount: number, vndCount: number, nonVndCount: number): string {
  if (vndCount > 0) return formatVnd(vndAmount)
  if (nonVndCount > 0) return "Chỉ có ngoại tệ"
  return formatVnd(0)
}

/**
 * KPI summary strip + truncation and non-VND currency disclosure banners for
 * `/admin/unmatched` (DOS/Give#455).
 */
export function UnmatchedMetricsSummary({ summary }: { summary: AdminUnmatchedSummary }) {
  const recentTotal =
    summary.recentManualMatchCount + summary.recentExplainedCount + summary.recentReturnedTransferCount

  const nonVndSummaryParts = summary.nonVndAssets.map((asset) => {
    const bucket = summary.nonVndTotalsByAsset[asset]
    return `${COUNT.format(bucket.count)} GD ${asset} (${COUNT.format(bucket.amount)} ${asset})`
  })

  return (
    <div className="min-w-0 space-y-6">
      {summary.isTruncated && (
        <Callout
          tone="warning"
          title={`Danh sách đã chạm giới hạn quét ${COUNT.format(ADMIN_UNMATCHED_SCAN_LIMIT)} giao dịch chưa đối soát`}
        >
          <p className="text-sm">
            Hệ thống đang quét tối đa {COUNT.format(summary.limit)} giao dịch chưa đối soát gần nhất. Các chỉ số KPI và
            tệp CSV xuất ra phản ánh đúng tập {COUNT.format(summary.limit)} giao dịch đã quét này.
          </p>
        </Callout>
      )}

      {summary.nonVndTotalOpenCount > 0 && (
        <Callout tone="info" title="Có giao dịch không phải tiền tệ VND">
          <p className="text-sm">
            Có {COUNT.format(summary.nonVndTotalOpenCount)} giao dịch ngoại tệ ({nonVndSummaryParts.join("; ")}) được
            loại khỏi các tổng tiền VND để tránh cộng gộp khác đơn vị tiền tệ. Các giao dịch này vẫn được đếm trong tổng
            số giao dịch và hiển thị đầy đủ bên dưới.
          </p>
        </Callout>
      )}

      <section aria-label="Tổng quan đối soát tiền chưa khớp" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tổng chưa đối soát (VND)</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {formatHonestVndTotal(
                summary.totalOpenVndAmount,
                summary.totalOpenVndCount,
                summary.nonVndTotalOpenCount
              )}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.scannedOpenCount)} giao dịch ({COUNT.format(summary.unmatchedCount)} chờ khớp ·{" "}
              {COUNT.format(summary.orphanCount)} ngoài chiến dịch)
              {summary.nonVndTotalOpenCount > 0 && ` · ${COUNT.format(summary.nonVndTotalOpenCount)} ngoại tệ`}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Chờ khớp theo chiến dịch (VND)</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {formatHonestVndTotal(
                summary.unmatchedVndAmount,
                summary.unmatchedVndCount,
                summary.nonVndUnmatchedCount
              )}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.unmatchedCount)} giao dịch · {COUNT.format(summary.returnedExplanationCount)} đưa về
              từ giải trình · {COUNT.format(summary.afterCloseCount)} sau khi đóng
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tiền ngoài chiến dịch (VND)</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {formatHonestVndTotal(summary.orphanVndAmount, summary.orphanVndCount, summary.nonVndOrphanCount)}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.orphanCount)} khoản không gắn chiến dịch ·{" "}
              {COUNT.format(summary.ownerMismatchCount)} lệch chủ tài khoản
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đã xử lý gần đây</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(recentTotal)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.recentManualMatchCount)} khớp tay · {COUNT.format(summary.recentExplainedOpenCount)}{" "}
              giải trình hiệu lực ({COUNT.format(summary.recentExplainedCorrectedCount)} sửa /{" "}
              {COUNT.format(summary.recentExplainedReturnedCount)} đưa về) ·{" "}
              {COUNT.format(summary.recentReturnedTransferCount)} trả lại
            </p>
          </div>
        </dl>
      </section>
    </div>
  )
}
