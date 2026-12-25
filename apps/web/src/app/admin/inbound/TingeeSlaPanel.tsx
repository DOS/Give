"use client"

import { useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { triggerBlobDownload } from "@/lib/client-download"
import { cn } from "@/lib/utils"
import type { TingeeSlaAvailability, TingeeSlaMetrics, TingeeSlaWindowKey } from "@/server/channels/tingee/sla-metrics"

import { buildTingeeSlaCsv, tingeeSlaExportFilename } from "./tingee-sla-csv"

const COUNT = new Intl.NumberFormat("vi-VN")
const PERCENT = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
})
const SECONDS = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
})

const WINDOW_OPTIONS: readonly { key: TingeeSlaWindowKey; label: string }[] = [
  { key: "7d", label: "7 ngày" },
  { key: "30d", label: "30 ngày" },
]

function formatPercentVi(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return "—"
  const pct = Math.max(0, Math.min(100, rate * 100))
  return `${PERCENT.format(pct)}%`
}

function formatSecondsVi(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "—"
  return `${SECONDS.format(Math.max(0, seconds))} giây`
}

function statusBadge(metrics: TingeeSlaMetrics) {
  const availability: TingeeSlaAvailability = metrics.availability
  if (availability === "safe_mode") {
    return (
      <Badge tone="neutral" wrap>
        Chế độ an toàn
      </Badge>
    )
  }
  if (availability === "schema_unavailable") {
    return (
      <Badge tone="warning" wrap>
        Chưa sẵn sàng bảng M2
      </Badge>
    )
  }
  if (availability === "error") {
    return (
      <Badge tone="danger" wrap>
        Tạm gián đoạn
      </Badge>
    )
  }
  if (metrics.alerts.errorCount > 0 || metrics.links.failed > 0) {
    return (
      <Badge tone="danger" wrap>
        Cần kiểm tra
      </Badge>
    )
  }
  if (metrics.alerts.openCount > 0 || metrics.links.pending > 0) {
    return (
      <Badge tone="warning" wrap>
        Có cảnh báo
      </Badge>
    )
  }
  return (
    <Badge tone="brand" wrap>
      Đang hoạt động
    </Badge>
  )
}

function latencySlaBadge(withinSlaRate: number | null) {
  if (withinSlaRate === null || !Number.isFinite(withinSlaRate)) return null
  if (withinSlaRate >= 0.95) {
    return (
      <Badge tone="brand" wrap>
        Đạt SLA
      </Badge>
    )
  }
  if (withinSlaRate >= 0.8) {
    return (
      <Badge tone="warning" wrap>
        Cần theo dõi
      </Badge>
    )
  }
  return (
    <Badge tone="danger" wrap>
      Chậm SLA
    </Badge>
  )
}

/**
 * M2 Tingee Live SLA Health Panel & CSV Export (`/admin/inbound`, DOS/Give#892).
 *
 * Security, privacy & visual invariants:
 * - Zero PII, zero bank account numbers, zero donor info, zero raw DB errors.
 * - Semantic design tokens ONLY (DESIGN.md v2), `tabular-nums` for all figures,
 *   `<InfoTip>` for metric definitions, zero nested cards, mobile `390px` safe.
 * - Interactive 7d / 30d window switch + formula-safe UTF-8 BOM CSV export
 *   reusing `triggerBlobDownload`.
 */
export function TingeeSlaPanel({ metrics }: { metrics: TingeeSlaMetrics }) {
  const [windowKey, setWindowKey] = useState<TingeeSlaWindowKey>("7d")

  const win = metrics.windows[windowKey]
  const windowLabel = windowKey === "7d" ? "7 ngày" : "30 ngày"
  const missing = new Set(metrics.missingTables)

  const isError = metrics.availability === "error"
  const linksUnavailable = isError || missing.has("tingee_links")
  const alertsUnavailable = isError || missing.has("tingee_reconcile_alerts")
  const txUnavailable = isError || missing.has("bank_transactions")
  const reconcileUnavailable = txUnavailable || missing.has("transaction_matches")
  const sourcesUnavailable = txUnavailable || missing.has("bank_transaction_sources")
  const latencyUnavailable = reconcileUnavailable || sourcesUnavailable

  const anyTruncated = win.isTruncated || metrics.links.isTruncated || metrics.alerts.isTruncated
  const tingeeCoverageRate = win.incomingCount > 0 ? win.tingeeIncomingCount / win.incomingCount : null
  const otherModeCount = Math.max(
    0,
    metrics.links.total - metrics.links.byMode.realAccount.total - metrics.links.byMode.va.total
  )

  const handleExportCsv = () => {
    const csv = buildTingeeSlaCsv(metrics, windowKey)
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
    triggerBlobDownload(blob, tingeeSlaExportFilename(windowKey, metrics.generatedAt))
  }

  return (
    <section aria-labelledby="tingee-sla-heading" className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 id="tingee-sla-heading" className="scroll-mt-24 text-h2">
            Sức khỏe đối soát Tingee (M2)
          </h2>
          {statusBadge(metrics)}
          <InfoTip label="Giải thích bảng chỉ số SLA đối soát Tingee">
            Tổng hợp trạng thái kết nối Tingee (tài khoản thực và tài khoản ảo VA), tỷ lệ khớp tự động, độ trễ xác nhận
            mục tiêu ≤ {win.latency.targetSeconds} giây và phân bổ nguồn dữ liệu đối soát.
          </InfoTip>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Khung thời gian thống kê SLA Tingee"
            className="inline-flex items-center gap-1 rounded bg-surface p-1"
          >
            {WINDOW_OPTIONS.map((option) => {
              const active = windowKey === option.key
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setWindowKey(option.key)}
                  className={cn(
                    "inline-flex min-h-9 cursor-pointer items-center justify-center rounded px-3 text-sm font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                    active ? "border border-border bg-raised text-fg" : "text-muted hover:text-fg"
                  )}
                >
                  {option.label}
                </button>
              )
            })}
          </div>

          <button type="button" onClick={handleExportCsv} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>Tải CSV SLA ({windowLabel})</span>
          </button>
        </div>
      </div>

      {metrics.availability === "safe_mode" && (
        <Callout tone="neutral" title="Tingee đang ở chế độ an toàn">
          <p className="text-sm">
            Môi trường chưa cấu hình khóa kết nối Tingee. Give vẫn tiếp tục tiếp nhận và đối soát sao kê tải lên như
            bình thường.
          </p>
        </Callout>
      )}

      {metrics.availability === "schema_unavailable" && (
        <Callout tone="warning" title="Một số bảng đối soát Tingee M2 chưa sẵn sàng">
          <p className="text-sm">
            Cơ sở dữ liệu hiện chưa có đủ bảng M2; các chỉ số liên quan hiển thị trạng thái trống cho đến khi hoàn tất
            cập nhật.
          </p>
        </Callout>
      )}

      {metrics.availability === "error" && (
        <Callout tone="danger" title="Không thể tải chỉ số SLA Tingee">
          <p className="text-sm">
            Truy vấn chỉ số SLA tạm gián đoạn. Hàng đợi sự kiện tiền vào và danh sách cảnh báo bên dưới vẫn hoạt động
            bình thường.
          </p>
        </Callout>
      )}

      {metrics.availability !== "error" && metrics.availability !== "safe_mode" && anyTruncated && (
        <Callout tone="warning" title="Chỉ số tính trên tập mẫu giới hạn gần nhất">
          <p className="text-sm">
            Số lượng bản ghi vượt ngưỡng quét an toàn nên chỉ số phản ánh nhóm mới nhất; tệp CSV xuất ra có đánh dấu cờ
            giới hạn.
          </p>
        </Callout>
      )}

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
        <div className="card p-4 sm:p-6">
          <dt className="flex items-center gap-2 text-sm text-muted">
            <span>Liên kết Tingee</span>
            <InfoTip label="Giải thích chỉ số liên kết Tingee và cảnh báo đối soát">
              Số liên kết ngân hàng đang hoạt động qua Tingee (phân tách tài khoản thực và tài khoản ảo VA) cùng số cảnh
              báo đối soát đang mở.
            </InfoTip>
          </dt>
          <dd className="mt-2 space-y-2 tabular-nums">
            <p className="text-figure text-fg">
              {linksUnavailable ? (
                "—"
              ) : (
                <>
                  {COUNT.format(metrics.links.active)}
                  <span className="text-base font-normal text-muted"> / {COUNT.format(metrics.links.total)}</span>
                </>
              )}
            </p>
            <div className="space-y-1 text-sm text-muted">
              {linksUnavailable ? (
                <p>Chưa có dữ liệu</p>
              ) : (
                <>
                  <p>
                    TK thực: {COUNT.format(metrics.links.byMode.realAccount.active)} · VA:{" "}
                    {COUNT.format(metrics.links.byMode.va.active)}
                  </p>
                  <p>
                    Chờ: {COUNT.format(metrics.links.pending)} · Lỗi: {COUNT.format(metrics.links.failed)} · Tạm dừng /
                    đã ngắt: {COUNT.format(metrics.links.paused)}
                  </p>
                </>
              )}
              <p>
                {alertsUnavailable ? (
                  "Cảnh báo mở: —"
                ) : metrics.alerts.openCount > 0 ? (
                  <a
                    href="#tingee-reconcile-alerts"
                    className={cn("link font-medium", metrics.alerts.errorCount > 0 ? "text-danger" : "text-warning")}
                  >
                    Cảnh báo mở: {COUNT.format(metrics.alerts.openCount)}
                  </a>
                ) : (
                  "Cảnh báo mở: 0"
                )}
              </p>
            </div>
          </dd>
        </div>

        <div className="card p-4 sm:p-6">
          <dt className="flex items-center gap-2 text-sm text-muted">
            <span>Khớp tự động ({windowLabel})</span>
            <InfoTip label="Giải thích tỷ lệ khớp tự động">
              Tỷ lệ giao dịch tiền vào được hệ thống tự động khớp mã tham chiếu (auto_reference) trên tổng số giao dịch
              tiền vào trong khung {windowLabel}.
            </InfoTip>
          </dt>
          <dd className="mt-2 space-y-2 tabular-nums">
            <p>
              {reconcileUnavailable ? (
                <span className="text-figure text-fg">—</span>
              ) : win.incomingCount === 0 ? (
                <span className="text-lg font-semibold text-muted">Chưa có giao dịch</span>
              ) : (
                <span className="text-figure text-fg">{formatPercentVi(win.autoMatchRate)}</span>
              )}
            </p>
            <div className="space-y-1 text-sm text-muted">
              {reconcileUnavailable ? (
                <p>Chưa có dữ liệu</p>
              ) : win.incomingCount === 0 ? (
                <p>Tổng tiền vào: 0 giao dịch</p>
              ) : (
                <>
                  <p>
                    Tự động: {COUNT.format(win.autoMatchedCount)} · Thủ công: {COUNT.format(win.manualMatchedCount)}
                  </p>
                  <p>
                    Chưa khớp: {COUNT.format(win.unmatchedCount)} / {COUNT.format(win.incomingCount)} giao dịch
                  </p>
                </>
              )}
            </div>
          </dd>
        </div>

        <div className="card p-4 sm:p-6">
          <dt className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span className="flex items-center gap-2">
              <span>Độ trễ xác nhận (≤ {win.latency.targetSeconds}s)</span>
              <InfoTip label="Giải thích độ trễ xác nhận Tingee">
                Thời gian từ lúc ngân hàng ghi có (booked_at) đến khi Give khớp tự động giao dịch qua Tingee. Chỉ tính
                các giao dịch có đủ dấu thời gian, loại trừ dòng chỉ có ngày sao kê.
              </InfoTip>
            </span>
            {!latencyUnavailable && latencySlaBadge(win.latency.withinSlaRate)}
          </dt>
          <dd className="mt-2 space-y-2 tabular-nums">
            <p>
              {latencyUnavailable ? (
                <span className="text-figure text-fg">—</span>
              ) : win.latency.sampleCount === 0 ? (
                <span className="text-lg font-semibold text-muted">Chưa có giao dịch</span>
              ) : (
                <span className="text-figure text-fg">{formatPercentVi(win.latency.withinSlaRate)}</span>
              )}
            </p>
            <div className="space-y-1 text-sm text-muted">
              {latencyUnavailable ? (
                <p>Chưa có dữ liệu</p>
              ) : win.latency.sampleCount === 0 ? (
                <p>p50: — · p95: —</p>
              ) : (
                <>
                  <p>
                    p50: {formatSecondsVi(win.latency.p50Seconds)} · p95: {formatSecondsVi(win.latency.p95Seconds)}
                  </p>
                  <p>
                    Đạt ≤ {win.latency.targetSeconds}s: {COUNT.format(win.latency.withinSlaCount)} /{" "}
                    {COUNT.format(win.latency.sampleCount)} mẫu
                  </p>
                </>
              )}
            </div>
          </dd>
        </div>

        <div className="card p-4 sm:p-6">
          <dt className="flex items-center gap-2 text-sm text-muted">
            <span>Phủ nguồn Tingee ({windowLabel})</span>
            <InfoTip label="Giải thích tỷ lệ phủ nguồn giao dịch">
              Tỷ lệ giao dịch tiền vào có nguồn từ Tingee (bao gồm chỉ Tingee và ghép chéo với sao kê tải lên) trên tổng
              giao dịch tiền vào trong khung {windowLabel}.
            </InfoTip>
          </dt>
          <dd className="mt-2 space-y-2 tabular-nums">
            <p>
              {sourcesUnavailable ? (
                <span className="text-figure text-fg">—</span>
              ) : win.incomingCount === 0 ? (
                <span className="text-lg font-semibold text-muted">Chưa có giao dịch</span>
              ) : (
                <span className="text-figure text-fg">{formatPercentVi(tingeeCoverageRate)}</span>
              )}
            </p>
            <div className="space-y-1 text-sm text-muted">
              {sourcesUnavailable ? (
                <p>Chưa có dữ liệu</p>
              ) : (
                <>
                  <p>
                    Chỉ Tingee: {COUNT.format(win.sourceCoverage.tingeeOnly)} · Chỉ sao kê:{" "}
                    {COUNT.format(win.sourceCoverage.statementOnly)} · Ghép chéo:{" "}
                    {COUNT.format(win.sourceCoverage.crossPaired)}
                    {win.sourceCoverage.other > 0 ? ` · Khác: ${COUNT.format(win.sourceCoverage.other)}` : ""}
                  </p>
                  {win.tingeeIncomingCount > 0 && (
                    <p>
                      Webhook: {COUNT.format(win.sourceCoverage.tingeeViaWebhook)} · Đối soát bù:{" "}
                      {COUNT.format(win.sourceCoverage.tingeeViaReconcile)}
                    </p>
                  )}
                </>
              )}
            </div>
          </dd>
        </div>
      </dl>

      {!linksUnavailable && metrics.links.total > 0 && (
        <details className="min-w-0 space-y-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Chi tiết liên kết theo loại tài khoản (TK thực / VA)
          </summary>
          <Table
            regionLabel="Phân bổ liên kết Tingee theo loại tài khoản và trạng thái"
            scrollHint="Vuốt ngang để xem đầy đủ các cột"
            wrapperClassName="card"
            className="min-w-[32rem]"
          >
            <TableHeader>
              <TableRow className="hover:bg-surface">
                <TableHead>Loại liên kết</TableHead>
                <TableHead numeric>Hoạt động</TableHead>
                <TableHead numeric>Đang chờ</TableHead>
                <TableHead numeric>Lỗi</TableHead>
                <TableHead numeric>Tạm dừng / đã ngắt</TableHead>
                <TableHead numeric>Tổng</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableHead scope="row" className="font-medium text-fg">
                  Tài khoản thực
                </TableHead>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.realAccount.active)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.realAccount.pending)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.realAccount.failed)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.realAccount.paused)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.realAccount.total)}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead scope="row" className="font-medium text-fg">
                  Tài khoản ảo (VA)
                </TableHead>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.va.active)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.va.pending)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.va.failed)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.va.paused)}</TableCell>
                <TableCell numeric>{COUNT.format(metrics.links.byMode.va.total)}</TableCell>
              </TableRow>
              {otherModeCount > 0 && (
                <TableRow>
                  <TableHead scope="row" className="font-medium text-fg">
                    Loại khác
                  </TableHead>
                  <TableCell numeric>
                    {COUNT.format(
                      Math.max(
                        0,
                        metrics.links.active - metrics.links.byMode.realAccount.active - metrics.links.byMode.va.active
                      )
                    )}
                  </TableCell>
                  <TableCell numeric>
                    {COUNT.format(
                      Math.max(
                        0,
                        metrics.links.pending -
                          metrics.links.byMode.realAccount.pending -
                          metrics.links.byMode.va.pending
                      )
                    )}
                  </TableCell>
                  <TableCell numeric>
                    {COUNT.format(
                      Math.max(
                        0,
                        metrics.links.failed - metrics.links.byMode.realAccount.failed - metrics.links.byMode.va.failed
                      )
                    )}
                  </TableCell>
                  <TableCell numeric>
                    {COUNT.format(
                      Math.max(
                        0,
                        metrics.links.paused - metrics.links.byMode.realAccount.paused - metrics.links.byMode.va.paused
                      )
                    )}
                  </TableCell>
                  <TableCell numeric>{COUNT.format(otherModeCount)}</TableCell>
                </TableRow>
              )}
            </TableBody>
            <TableFooter>
              <TableRow className="hover:bg-surface">
                <TableHead scope="row" className="font-semibold text-fg">
                  Tổng cộng
                </TableHead>
                <TableCell numeric className="font-semibold">
                  {COUNT.format(metrics.links.active)}
                </TableCell>
                <TableCell numeric className="font-semibold">
                  {COUNT.format(metrics.links.pending)}
                </TableCell>
                <TableCell numeric className="font-semibold">
                  {COUNT.format(metrics.links.failed)}
                </TableCell>
                <TableCell numeric className="font-semibold">
                  {COUNT.format(metrics.links.paused)}
                </TableCell>
                <TableCell numeric className="font-semibold">
                  {COUNT.format(metrics.links.total)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </details>
      )}
    </section>
  )
}
