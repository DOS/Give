"use client"

import clsx from "clsx"
import { useMemo, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress } from "@/components/ui/Progress"
import { RefCode } from "@/components/ui/RefCode"
import { triggerBlobDownload } from "@/lib/client-download"
import {
  buildVietnamCarrierCsv,
  DEFAULT_CARRIER_WEIGHT_GRAMS,
  evaluateCarrierRows,
  filterEvaluatedCarrierRows,
  MISSING_FIELD_LABELS,
  SHIPPING_READINESS_FILTER_LABELS,
  SHIPPING_READINESS_FILTERS,
  summarizeFulfillmentReadiness,
  VIETNAM_CARRIER_IDS,
  VIETNAM_CARRIER_PRESETS,
  type CarrierExportRowInput,
  type ShippingReadinessFilter,
  type VietnamCarrierId,
} from "@/lib/vietnam-carrier-export"

const COUNT = new Intl.NumberFormat("vi-VN")
const TOP_PROVINCES_LIMIT = 6
const PREVIEW_ROWS_STEP = 10

/**
 * Browser-local Vietnam carrier bulk CSV export panel (GHTK, GHN, Viettel Post)
 * with zero-query readiness quick filter chips and province/region breakdown for
 * `/quan-ly/chien-dich/[id]/giao-qua` (DOS/Give#1811).
 *
 * Security & privacy invariants:
 * - Zero extra DB queries, zero network requests, zero URL/history/storage PII writes.
 * - Export files are generated locally via `buildVietnamCarrierCsv()` (UTF-8 BOM,
 *   RFC-4180, DDE formula-injection neutralization) and downloaded with Firefox-safe
 *   `triggerBlobDownload()`.
 * - Uses `<dl>` and `<div>` elements (no `<ul>`/`<li>`) so page-level list selectors
 *   remain scoped to the fulfillment pledge list.
 */
export function CarrierExportPanel({
  campaignSlug,
  rows,
  totalInQuery,
  scanTruncated = false,
}: {
  campaignSlug: string
  rows: readonly CarrierExportRowInput[]
  totalInQuery: number
  scanTruncated?: boolean
}) {
  const [readinessFilter, setReadinessFilter] = useState<ShippingReadinessFilter>("all")
  const [visiblePreviewCount, setVisiblePreviewCount] = useState(PREVIEW_ROWS_STEP)
  const [weightGramsInput, setWeightGramsInput] = useState(String(DEFAULT_CARRIER_WEIGHT_GRAMS))
  const [includeSurveySummary, setIncludeSurveySummary] = useState(false)
  const [exportStatus, setExportStatus] = useState<{
    carrier: VietnamCarrierId
    exportedCount: number
    skippedIncompleteCount: number
    skippedAlreadyShippedCount: number
    skippedIssueCount: number
    skippedNoShippingCount: number
    filename: string
  } | null>(null)

  const hasAnySurveySummary = useMemo(() => rows.some((row) => Boolean(row.surveySummary?.trim())), [rows])
  const effectiveWeightGrams = useMemo(() => {
    const parsed = Number(weightGramsInput)
    if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_CARRIER_WEIGHT_GRAMS
    return Math.min(50_000, Math.trunc(parsed))
  }, [weightGramsInput])

  const evaluated = useMemo(() => evaluateCarrierRows(rows), [rows])
  const summary = useMemo(() => summarizeFulfillmentReadiness(evaluated), [evaluated])
  const filteredRows = useMemo(
    () => filterEvaluatedCarrierRows(evaluated, readinessFilter),
    [evaluated, readinessFilter]
  )

  const isMultiPage = totalInQuery > rows.length || scanTruncated
  const totalLabel = `${COUNT.format(totalInQuery)}${scanTruncated ? "+" : ""}`
  const topProvinces = summary.provinces.slice(0, TOP_PROVINCES_LIMIT)
  const otherProvincesCount = summary.provinces.slice(TOP_PROVINCES_LIMIT).reduce((acc, item) => acc + item.count, 0)
  const sharedBarMax = Math.max(1, topProvinces[0]?.count ?? 1, otherProvincesCount)
  const previewRows = filteredRows.slice(0, visiblePreviewCount)
  const hasMorePreview = filteredRows.length > previewRows.length

  const chipCount = (filter: ShippingReadinessFilter): number => {
    if (filter === "ready") return summary.readyCount
    if (filter === "missing_address") return summary.missingAddressCount
    return summary.total
  }

  function handleSelectReadiness(next: ShippingReadinessFilter) {
    setReadinessFilter(next)
    setVisiblePreviewCount(PREVIEW_ROWS_STEP)
  }

  function handleExport(carrier: VietnamCarrierId) {
    if (summary.readyCount === 0) return
    const result = buildVietnamCarrierCsv(rows, carrier, {
      campaignSlug,
      defaultWeightGrams: effectiveWeightGrams,
      includeSurveySummary: includeSurveySummary && hasAnySurveySummary,
    })
    const blob = new Blob([result.csv], { type: "text/csv;charset=utf-8" })
    triggerBlobDownload(blob, result.filename)
    setExportStatus({
      carrier,
      exportedCount: result.exportedCount,
      skippedIncompleteCount: result.skippedIncompleteCount,
      skippedAlreadyShippedCount: result.skippedAlreadyShippedCount,
      skippedIssueCount: result.skippedIssueCount,
      skippedNoShippingCount: result.skippedNoShippingCount,
      filename: result.filename,
    })
  }

  return (
    <section
      aria-labelledby="carrier-export-heading"
      data-fulfillment-carrier-export=""
      className="min-w-0 space-y-5 card p-4 sm:p-6 print:hidden"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 id="carrier-export-heading" className="text-h3 text-fg">
              Xuất dữ liệu giao hàng (CSV) &amp; phân vùng
            </h2>
            <InfoTip variant="info" label="Cách dùng file CSV dữ liệu đã chuẩn hóa cho GHTK, GHN và Viettel Post">
              File CSV là dữ liệu đã chuẩn hóa sẵn (UTF-8 BOM, mở bằng Excel) tạo trực tiếp trên trình duyệt, không gửi
              thông tin người nhận qua URL hay máy chủ trung gian. Mẫu nhập chính thức của GHTK, GHN và Viettel Post có
              thể khác tên cột hoặc yêu cầu mã địa chính riêng, vì vậy hãy mở file CSV để sao chép hoặc ghép cột vào mẫu
              Excel chính thức trên cổng hãng vận chuyển. Các đơn thiếu địa chỉ, đã gửi/giao hoặc đang có vấn đề sẽ tự
              động được bỏ qua, COD luôn đặt bằng 0 đồng và giá trị khai báo lấy theo mức giá phần thưởng. Mẹo mở bằng
              Excel không mất số 0 đầu số điện thoại: mở qua Data &gt; From Text/CSV và đặt cột số điện thoại ở định
              dạng Text.
            </InfoTip>
          </div>
          <p className="text-sm text-muted tabular-nums">
            {isMultiPage
              ? `Phạm vi: ${COUNT.format(rows.length)} lượt của trang hiện tại (trong tổng ${totalLabel} lượt khớp bộ lọc).`
              : `Phạm vi: ${COUNT.format(rows.length)} lượt đã thanh toán đủ trên màn hình.`}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={summary.readyCount > 0 ? "brand" : "neutral"} wrap>
            {COUNT.format(summary.readyCount)} sẵn sàng xuất vận đơn
          </Badge>
          {summary.missingAddressCount > 0 && (
            <Badge tone="warning" wrap>
              {COUNT.format(summary.missingAddressCount)} thiếu địa chỉ
            </Badge>
          )}
        </div>
      </div>

      {/* Zero-query readiness quick filter chips */}
      <div className="space-y-3 border-t border-border pt-4">
        <div role="group" aria-label="Lọc nhanh độ sẵn sàng xuất vận đơn" className="flex flex-wrap items-center gap-2">
          {SHIPPING_READINESS_FILTERS.map((filter) => {
            const active = readinessFilter === filter
            return (
              <button
                key={filter}
                type="button"
                aria-pressed={active}
                data-readiness-chip={filter}
                onClick={() => handleSelectReadiness(filter)}
                className={clsx(
                  "inline-flex min-h-11 items-center gap-1.5 rounded px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                  active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                )}
              >
                <span>{SHIPPING_READINESS_FILTER_LABELS[filter]}</span>
                <span className="tabular-nums">({COUNT.format(chipCount(filter))})</span>
              </button>
            )
          })}
          {summary.alreadyShippedCount > 0 && (
            <span className="px-1 text-sm text-muted tabular-nums">
              Đã gửi/giao: {COUNT.format(summary.alreadyShippedCount)} lượt
            </span>
          )}
          {summary.issueCount > 0 && (
            <span className="px-1 text-sm text-muted tabular-nums">
              Có vấn đề: {COUNT.format(summary.issueCount)} lượt
            </span>
          )}
          {summary.noShippingCount > 0 && (
            <span className="px-1 text-sm text-muted tabular-nums">
              Không cần vận chuyển: {COUNT.format(summary.noShippingCount)} lượt
            </span>
          )}
        </div>

        {readinessFilter !== "all" && (
          <div data-readiness-preview={readinessFilter} className="rounded-md bg-surface p-3 sm:p-4">
            {filteredRows.length === 0 ? (
              <p className="text-sm text-muted">
                {readinessFilter === "ready"
                  ? "Chưa có lượt nào đủ thông tin giao hàng để xuất vận đơn."
                  : "Không có lượt nào bị thiếu địa chỉ giao hàng trên trang này."}
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm font-medium text-fg tabular-nums">
                  Đang xem {COUNT.format(previewRows.length)} / {COUNT.format(filteredRows.length)} lượt ·{" "}
                  {SHIPPING_READINESS_FILTER_LABELS[readinessFilter]}
                </p>
                <div className="divide-y divide-border">
                  {previewRows.map((item) => (
                    <div
                      key={item.input.id}
                      data-readiness-preview-row=""
                      className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <RefCode>{item.input.referenceCode}</RefCode>
                        <span className="min-w-0 font-medium break-words text-fg">{item.input.backerName}</span>
                        <span className="text-muted">· {item.input.tierTitle}</span>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {item.readiness === "ready" ? (
                          <Badge tone="brand" wrap>
                            {item.shipping.province}
                          </Badge>
                        ) : (
                          <Badge tone="warning" wrap>
                            {item.missingFields.map((field) => MISSING_FIELD_LABELS[field]).join(", ")}
                          </Badge>
                        )}
                        <a
                          href={`#pledge-row-${item.input.id}`}
                          className="inline-flex min-h-11 items-center px-2 text-sm link font-medium"
                        >
                          Mở dòng
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
                {hasMorePreview && (
                  <button
                    type="button"
                    onClick={() => setVisiblePreviewCount((prev) => prev + PREVIEW_ROWS_STEP)}
                    className="inline-flex min-h-11 items-center text-sm link font-medium"
                  >
                    Xem thêm ({COUNT.format(filteredRows.length - previewRows.length)} lượt còn lại)
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact province/region breakdown summary */}
      <div data-province-summary="" className="space-y-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-fg">Phân vùng đơn sẵn sàng giao</h3>
          <span className="text-sm text-muted tabular-nums">{COUNT.format(summary.readyCount)} đơn có đủ địa chỉ</span>
        </div>

        {summary.readyCount === 0 ? (
          <p className="text-sm text-muted">
            Chưa có lượt nào đủ tên người nhận, số điện thoại và địa chỉ để phân vùng tỉnh/thành.
          </p>
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
              {summary.regions.map((item) => (
                <div key={item.region} data-region-stat={item.region} className="rounded bg-surface px-3 py-2">
                  <dt className="text-sm text-muted">{item.region}</dt>
                  <dd className="text-h3 font-bold text-fg tabular-nums">{COUNT.format(item.count)}</dd>
                </div>
              ))}
            </dl>

            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
              {topProvinces.map((item) => (
                <div key={item.province} data-province-stat={item.province} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <dt className="min-w-0 truncate text-fg">{item.province}</dt>
                    <dd className="shrink-0 font-semibold text-fg tabular-nums">{COUNT.format(item.count)} đơn</dd>
                  </div>
                  <Progress
                    value={item.count}
                    max={sharedBarMax}
                    size="sm"
                    track="surface"
                    tone="primary"
                    aria-label={`${item.province}: ${item.count} đơn`}
                  />
                </div>
              ))}
              {otherProvincesCount > 0 && (
                <div data-province-stat="other" className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <dt className="min-w-0 truncate text-muted">Tỉnh/thành khác</dt>
                    <dd className="shrink-0 font-semibold text-fg tabular-nums">
                      {COUNT.format(otherProvincesCount)} đơn
                    </dd>
                  </div>
                  <Progress
                    value={otherProvincesCount}
                    max={sharedBarMax}
                    size="sm"
                    track="surface"
                    tone="neutral"
                    aria-label={`Tỉnh/thành khác: ${otherProvincesCount} đơn`}
                  />
                </div>
              )}
            </dl>
          </div>
        )}
      </div>

      {/* 1-click GHTK / GHN / Viettel Post CSV export buttons */}
      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-44 min-w-0">
            <label htmlFor="carrier_weight_grams" className="label">
              Khối lượng mặc định (gram)
            </label>
            <input
              id="carrier_weight_grams"
              type="number"
              inputMode="numeric"
              min={1}
              max={50000}
              step={50}
              value={weightGramsInput}
              onChange={(event) => setWeightGramsInput(event.target.value)}
              className="field min-h-11 tabular-nums"
            />
          </div>
          {hasAnySurveySummary && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                data-include-survey-checkbox=""
                checked={includeSurveySummary}
                onChange={(event) => setIncludeSurveySummary(event.target.checked)}
                className="size-4 shrink-0 rounded accent-primary"
              />
              <span>Gửi kèm tóm tắt khảo sát cho đơn vị vận chuyển</span>
            </label>
          )}
        </div>

        <p className="text-sm text-muted tabular-nums">
          {summary.readyCount === 0
            ? "Cần ít nhất 1 lượt đủ tên, số điện thoại và địa chỉ giao hàng để xuất file CSV."
            : summary.missingAddressCount > 0
              ? `Sẽ xuất ${COUNT.format(summary.readyCount)} đơn sẵn sàng giao (${COUNT.format(effectiveWeightGrams)}g/đơn) và tự động bỏ qua ${COUNT.format(summary.missingAddressCount)} lượt thiếu địa chỉ giao hàng.`
              : `Sẵn sàng xuất ${COUNT.format(summary.readyCount)} đơn vận chuyển (${COUNT.format(effectiveWeightGrams)}g/đơn) với tiền thu hộ COD = 0 đồng.`}
        </p>

        <p className="text-sm text-muted">
          Dữ liệu đã chuẩn hóa sẵn (CSV mở bằng Excel) để sao chép hoặc ghép cột vào mẫu Excel chính thức trên cổng
          GHTK, GHN hoặc Viettel Post.
        </p>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {VIETNAM_CARRIER_IDS.map((carrierId) => {
            const preset = VIETNAM_CARRIER_PRESETS[carrierId]
            return (
              <Button
                key={carrierId}
                type="button"
                variant="secondary"
                size="sm"
                data-carrier-export-button={carrierId}
                disabled={summary.readyCount === 0}
                onClick={() => handleExport(carrierId)}
                className="min-h-11 print:hidden [&_svg]:shrink-0"
              >
                <DownloadIcon width={16} height={16} aria-hidden="true" />
                <span>{preset.buttonLabel}</span>
              </Button>
            )
          })}
        </div>

        <p
          role="status"
          aria-live="polite"
          className={clsx("text-sm text-primary tabular-nums", !exportStatus && "sr-only")}
        >
          {exportStatus ? (
            <>
              Đã tạo file CSV {VIETNAM_CARRIER_PRESETS[exportStatus.carrier].shortName} gồm{" "}
              {COUNT.format(exportStatus.exportedCount)} đơn sẵn sàng giao
              {exportStatus.skippedIncompleteCount > 0
                ? `, đã bỏ qua ${COUNT.format(exportStatus.skippedIncompleteCount)} lượt thiếu địa chỉ`
                : ""}
              {exportStatus.skippedAlreadyShippedCount > 0
                ? `, ${COUNT.format(exportStatus.skippedAlreadyShippedCount)} lượt đã gửi/giao`
                : ""}
              {exportStatus.skippedIssueCount > 0
                ? `, ${COUNT.format(exportStatus.skippedIssueCount)} lượt có vấn đề`
                : ""}
              {exportStatus.skippedNoShippingCount > 0
                ? ` và ${COUNT.format(exportStatus.skippedNoShippingCount)} lượt không cần vận chuyển`
                : ""}
              . Mở bằng Excel để sao chép hoặc ghép cột vào mẫu Excel chính thức của hãng.
            </>
          ) : null}
        </p>
      </div>
    </section>
  )
}
