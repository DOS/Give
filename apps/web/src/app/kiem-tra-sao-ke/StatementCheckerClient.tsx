"use client"

import { useId, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import {
  AlertCircleIcon,
  BankIcon,
  CheckBadgeIcon,
  CheckIcon,
  LedgerIcon,
  LockIcon,
  SearchIcon,
  ShieldIcon,
} from "@/components/ui/icons"
import { Input } from "@/components/ui/Input"
import { RefCode } from "@/components/ui/RefCode"
import { Separator } from "@/components/ui/Separator"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { formatVnd } from "@/lib/format"
import {
  analyzeLocalStatementFile,
  analyzeSampleBank,
  countStatementRowsByFilter,
  filterStatementRows,
  getSampleBankPreset,
  MAX_DISPLAY_ROWS,
  STATEMENT_FILTER_OPTIONS,
  STATEMENT_SAMPLE_PRESETS,
  StatementCheckerError,
  type DetectedBankLayout,
  type DetectionMethod,
  type MatchStatus,
  type SampleBankId,
  type StatementCheckResult,
  type StatementFilter,
} from "@/lib/statement-checker"
import { cn } from "@/lib/utils"

function statusBadgeMeta(status: MatchStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case "matched_gv":
      return { label: "Khớp mã GV", tone: "brand" }
    case "unmatched_in":
      return { label: "Chưa có mã GV", tone: "warning" }
    case "outbound":
      return { label: "Chi / Giải ngân", tone: "neutral" }
  }
}

function balanceBadgeMeta(result: StatementCheckResult): { label: string; tone: BadgeTone } {
  const { balanceStatus, balanceDiscrepancies } = result.summary
  switch (balanceStatus) {
    case "continuous":
      return { label: "Khớp số dư liên tục", tone: "brand" }
    case "discrepancy":
      return { label: `Phát hiện lệch số dư (${balanceDiscrepancies.length})`, tone: "danger" }
    case "no_balance_column":
    case "insufficient_rows":
      return { label: "Không có cột số dư", tone: "neutral" }
  }
}

function resolveDetectionMethod(layout: DetectedBankLayout): DetectionMethod {
  return layout.detectionMethod ?? (layout.bankId === "generic" ? "header-generic" : "dedicated")
}

function detectionSummaryText(layout: DetectedBankLayout): string {
  const method = resolveDetectionMethod(layout)
  switch (method) {
    case "dedicated":
      return `Tự động nhận diện chuẩn ${layout.bankName}`
    case "content-math":
      return layout.bankId !== "generic"
        ? `Tự động nhận diện ${layout.bankName} · cấu trúc cột bằng toán học`
        : "Tự động nhận diện cấu trúc cột bằng toán học"
    case "ai-override":
      return layout.bankId !== "generic"
        ? `${layout.bankName} · Nhận diện cột nhờ AI · đối soát cục bộ`
        : "Nhận diện cột nhờ AI · đối soát cục bộ"
    case "header-generic":
      return layout.bankId !== "generic"
        ? `Tự động nhận diện ${layout.bankName} · cấu trúc cột chuẩn`
        : "Tự động nhận diện cấu trúc cột chuẩn"
  }
}

/**
 * Interactive privacy-first in-browser statement checker (`/kiem-tra-sao-ke`,
 * DOS/Give#528, DOS/Give#594, DOS/Give#607).
 *
 * Strict invariants:
 * - Dropzone-first UX: local file dropzone sits at the top (zero "Bước 1 / Bước 2" friction),
 *   with 9 instant 1-tap demo sample presets placed compactly below.
 * - Zero network requests and zero server/Supabase imports.
 * - Auto-identifies all 47 Vietnamese NAPAS banks + deterministic BigInt mathematical column inference.
 * - Auto-masks phone numbers, CCCD IDs, and account numbers by default (toggleable).
 * - Adheres to DESIGN.md (zero nested bordered cards, semantic tokens only, `min-h-11`, `tabular-nums`).
 */
export function StatementCheckerClient() {
  const uid = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [activeSampleId, setActiveSampleId] = useState<SampleBankId>("mb")
  const [result, setResult] = useState<StatementCheckResult>(() => analyzeSampleBank("mb"))
  const [activeFilter, setActiveFilter] = useState<StatementFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [maskPii, setMaskPii] = useState(true)
  const [pageIndex, setPageIndex] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [isParsing, setIsParsing] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState("")

  const filterCounts = useMemo(() => countStatementRowsByFilter(result.rows), [result.rows])
  const filteredRows = useMemo(
    () => filterStatementRows(result.rows, activeFilter, searchQuery, maskPii),
    [result.rows, activeFilter, searchQuery, maskPii]
  )

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / MAX_DISPLAY_ROWS))
  const safePageIndex = Math.min(pageIndex, totalPages - 1)
  const visibleRows = useMemo(
    () => filteredRows.slice(safePageIndex * MAX_DISPLAY_ROWS, (safePageIndex + 1) * MAX_DISPLAY_ROWS),
    [filteredRows, safePageIndex]
  )

  const sampleGroupId = `${uid}-sample-presets`
  const fileInputId = `${uid}-file-input`
  const fileHintId = `${uid}-file-hint`
  const filterGroupId = `${uid}-filter-group`
  const searchInputId = `${uid}-search-input`

  const activePreset = getSampleBankPreset(activeSampleId)
  const hasBalanceColumn = result.layout.columns.balance !== null
  const balanceMeta = balanceBadgeMeta(result)
  const detectionMethod = resolveDetectionMethod(result.layout)
  const detectionSummary = detectionSummaryText(result.layout)
  const hasActiveFilter = activeFilter !== "all" || searchQuery.trim().length > 0

  function selectSampleBank(bankId: SampleBankId) {
    const next = analyzeSampleBank(bankId)
    setActiveSampleId(bankId)
    setResult(next)
    setActiveFilter("all")
    setSearchQuery("")
    setPageIndex(0)
    setErrorMessage(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
    setAnnouncement(
      `Đã nạp sao kê mẫu ${next.layout.bankName}: ${next.summary.totalRows} giao dịch, ${next.summary.matchedGvCount} khớp mã GV.`
    )
  }

  async function processLocalFile(file: File) {
    setErrorMessage(null)
    setIsParsing(true)
    try {
      const next = await analyzeLocalStatementFile(file)
      setResult(next)
      setActiveFilter("all")
      setSearchQuery("")
      setPageIndex(0)
      setAnnouncement(
        `Đã đọc cục bộ tệp ${file.name} (${detectionSummaryText(next.layout)}): ${next.summary.totalRows} giao dịch, ${next.summary.matchedGvCount} khớp mã GV.`
      )
    } catch (error) {
      const message =
        error instanceof StatementCheckerError
          ? error.message
          : "Không thể đọc tệp sao kê này. Vui lòng kiểm tra định dạng CSV, TSV hoặc XLSX hợp lệ."
      setErrorMessage(message)
      setAnnouncement(`Lỗi đọc tệp sao kê: ${message}`)
    } finally {
      setIsParsing(false)
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    void processLocalFile(file)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (!isDragging) setIsDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (!file) return
    void processLocalFile(file)
  }

  function handleFilterSelect(nextFilter: StatementFilter) {
    setActiveFilter(nextFilter)
    setPageIndex(0)
    const label = STATEMENT_FILTER_OPTIONS.find((opt) => opt.value === nextFilter)?.label ?? nextFilter
    const nextCount = filterStatementRows(result.rows, nextFilter, searchQuery, maskPii).length
    setAnnouncement(`Đang lọc "${label}": hiển thị ${nextCount} trên ${result.rows.length} giao dịch.`)
  }

  function handleToggleMaskPii() {
    const nextMask = !maskPii
    setMaskPii(nextMask)
    setAnnouncement(
      nextMask
        ? "Đã bật chế độ ẩn thông tin cá nhân (SĐT, CCCD và số tài khoản đối ứng)."
        : "Đã tạm tắt chế độ ẩn thông tin cá nhân để xem nguyên văn trên máy của bạn."
    )
  }

  return (
    <div data-statement-checker className="min-w-0 space-y-6">
      {/* Screen-reader polite status announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true" data-checker-live>
        {announcement}
      </div>

      {/* Dropzone-first primary input card (local zero-upload file dropzone on top, sample strip below) */}
      <Card data-statement-input-card>
        <CardHeader>
          <CardTitle as="h3">Kiểm tra sao kê ngân hàng tự động</CardTitle>
          <CardDescription className="max-w-[68ch]">
            Thả tệp sao kê thật từ máy tính của bạn vào khung bên dưới để tự động nhận diện ngân hàng và đối soát ngay
            trong bộ nhớ trình duyệt — không cần chọn ngân hàng trước.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Primary action: Local zero-upload file dropzone */}
          <div className="space-y-3">
            <label htmlFor={fileInputId} className="label mb-0">
              Kiểm tra tệp sao kê từ máy bạn (0 tải lên máy chủ)
            </label>

            <div
              data-dropzone
              data-dragging={isDragging ? "true" : "false"}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                "rounded-md p-6 transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary motion-reduce:transition-none",
                isDragging ? "bg-primary-soft" : "bg-surface"
              )}
            >
              <input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                accept=".csv,.tsv,.txt,.xlsx"
                aria-describedby={fileHintId}
                aria-invalid={errorMessage ? "true" : undefined}
                onChange={handleFileChange}
                className="sr-only"
              />

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold text-fg">
                    {isDragging
                      ? "Thả tệp sao kê vào đây để tự động nhận diện và đọc ngay trên trình duyệt"
                      : "Kéo thả tệp sao kê (CSV, TSV hoặc Excel .xlsx) của bất kỳ ngân hàng Việt Nam nào vào đây"}
                  </p>
                  <p id={fileHintId} className="text-sm text-muted">
                    Tự động nhận diện ngân hàng (47 ngân hàng NAPAS) &amp; cấu trúc cột · Tối đa 5 MB · 5.000 dòng · Đọc
                    100% trong bộ nhớ trình duyệt (0 tải lên máy chủ).
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-3">
                  <label htmlFor={fileInputId} className="btn-primary cursor-pointer">
                    {isParsing ? "Đang đọc tệp..." : "Chọn tệp từ máy"}
                  </label>

                  {result.sourceKind === "local_file" && (
                    <Button variant="ghost" size="md" onClick={() => selectSampleBank(activeSampleId)}>
                      Quay lại sao kê mẫu
                    </Button>
                  )}
                </div>
              </div>

              {result.sourceKind === "local_file" && result.fileName && (
                <p data-local-file-name className="mt-3 text-sm font-medium text-primary">
                  Đang phân tích cục bộ tệp: <strong className="font-semibold">{result.fileName}</strong>
                </p>
              )}
            </div>

            {errorMessage && (
              <Callout tone="danger" role="alert" data-checker-error title="Không thể đọc tệp sao kê">
                <p className="text-sm text-fg">{errorMessage}</p>
              </Callout>
            )}
          </div>

          <Separator />

          {/* Secondary compact strip: 9 instant 1-tap demo sample presets */}
          <div className="space-y-3" data-sample-strip>
            <p id={sampleGroupId} className="text-sm font-medium text-muted">
              Chưa có tệp sẵn? Xem nhanh sao kê mẫu (9 ngân hàng):
            </p>
            <div role="group" aria-labelledby={sampleGroupId} className="flex flex-wrap gap-2">
              {STATEMENT_SAMPLE_PRESETS.map((preset) => {
                const isSelected = result.sourceKind === "sample" && activeSampleId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    data-sample-bank={preset.id}
                    onClick={() => selectSampleBank(preset.id)}
                    className={cn(
                      "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded px-3 py-1.5 text-sm transition-colors duration-150 motion-reduce:transition-none",
                      isSelected
                        ? "bg-primary-soft font-semibold text-primary"
                        : "bg-surface font-medium text-muted hover:bg-border hover:text-fg"
                    )}
                  >
                    {isSelected && <CheckIcon width={16} height={16} />}
                    <span>{preset.shortLabel}</span>
                  </button>
                )
              })}
            </div>
            {result.sourceKind === "sample" && (
              <p className="text-sm text-muted">
                Đang xem mẫu <strong className="font-semibold text-fg">{activePreset.bankName}</strong> (tài khoản giả
                lập <span className="font-semibold text-fg tabular-nums">{activePreset.accountLabel}</span> ·{" "}
                <span className="tabular-nums">{activePreset.periodLabel}</span>). {activePreset.description}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Reconciliation KPI Summary Card */}
      <Card data-statement-kpi-card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            {result.sourceKind === "sample" ? (
              <Badge tone="warning" data-source-badge="sample">
                Dữ liệu mẫu minh họa
              </Badge>
            ) : (
              <Badge tone="brand" data-source-badge="local_file" icon={<LockIcon width={14} height={14} />}>
                Tệp từ máy của bạn (chỉ xử lý cục bộ)
              </Badge>
            )}

            <Badge tone="info" data-detected-bank={result.layout.bankId} icon={<BankIcon width={14} height={14} />}>
              {result.layout.bankBin
                ? `Nhận diện: ${result.layout.bankName} · BIN ${result.layout.bankBin}`
                : `Nhận diện: ${result.layout.bankName}`}
            </Badge>

            <Badge
              tone={balanceMeta.tone}
              data-balance-status={result.summary.balanceStatus}
              icon={
                result.summary.balanceStatus === "continuous" ? (
                  <CheckBadgeIcon width={14} height={14} />
                ) : result.summary.balanceStatus === "discrepancy" ? (
                  <AlertCircleIcon width={14} height={14} />
                ) : undefined
              }
            >
              {balanceMeta.label}
            </Badge>
          </div>

          <CardTitle as="h3">Kết quả đối soát sao kê</CardTitle>
          <CardDescription>
            <span data-detection-method={detectionMethod} className="font-medium text-fg">
              {detectionSummary}
            </span>
            {" · "}
            {result.sourceKind === "local_file" && result.fileName
              ? `${result.sourceLabel} · ${result.fileName}`
              : result.sourceLabel}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0 rounded-md bg-surface p-4" data-kpi-total>
              <dt className="text-sm font-medium text-muted">Tổng giao dịch</dt>
              <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">{result.summary.totalRows} giao dịch</dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                Tổng tiền vào: {formatVnd(result.summary.totalInboundVnd)}
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-primary-soft p-4" data-kpi-matched>
              <dt className="text-sm font-medium text-primary">Khớp mã GV</dt>
              <dd className="mt-1 text-h3 font-bold text-primary tabular-nums">
                {formatVnd(result.summary.matchedGvVnd)}
              </dd>
              <p className="mt-1 text-sm text-fg tabular-nums">
                {result.summary.matchedGvCount} giao dịch khớp tự động
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4" data-kpi-unmatched>
              <dt className="text-sm font-medium text-muted">Chưa có mã GV</dt>
              <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                {result.summary.unmatchedInboundCount} giao dịch
              </dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {formatVnd(result.summary.unmatchedInboundVnd)} cần đối soát tay
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4" data-kpi-outbound>
              <dt className="text-sm font-medium text-muted">Chi / Giải ngân</dt>
              <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                {formatVnd(result.summary.totalOutboundVnd)}
              </dd>
              <p className="mt-1 text-sm text-muted tabular-nums">{result.summary.outboundCount} khoản tiền ra</p>
            </div>
          </dl>

          {result.summary.piiRedactedItemsCount > 0 && (
            <p className="flex items-start gap-2 text-sm text-muted" data-pii-summary>
              <ShieldIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
              <span>
                Tự động nhận diện{" "}
                <strong className="font-semibold text-fg tabular-nums">{result.summary.piiRedactedItemsCount}</strong>{" "}
                mục dữ liệu cá nhân (SĐT, CCCD, số tài khoản đối ứng) trên{" "}
                <strong className="font-semibold text-fg tabular-nums">{result.summary.piiRedactedRowsCount}</strong>{" "}
                giao dịch để che bảo vệ quyền riêng tư khi công khai sao kê.
              </span>
            </p>
          )}

          {result.summary.balanceStatus === "discrepancy" && (
            <Callout tone="warning" title="Phát hiện sai lệch chuỗi số dư liên tục" data-balance-discrepancy-callout>
              <p className="text-sm text-fg tabular-nums">
                Phát hiện {result.summary.balanceDiscrepancies.length} vị trí số dư sau giao dịch không khớp với số dư
                liền kề cộng/trừ phát sinh (ví dụ dòng #{result.summary.balanceDiscrepancies[0]?.rowNumber}: chênh{" "}
                {formatVnd(Math.abs(result.summary.balanceDiscrepancies[0]?.deltaVnd ?? 0))}). Có thể tệp bị thiếu dòng
                hoặc bị chỉnh sửa thủ công.
              </p>
            </Callout>
          )}

          {result.summary.truncated && (
            <Callout tone="info" title="Giới hạn 5.000 dòng trên trình duyệt" data-truncated-callout>
              <p className="text-sm text-fg">
                Tệp sao kê dài hơn 5.000 giao dịch nên trình duyệt chỉ đọc 5.000 dòng đầu tiên để giữ tốc độ mượt mà.
              </p>
            </Callout>
          )}
        </CardContent>
      </Card>

      {/* Filter bar + Privacy Masking Toggle + Search */}
      <div role="search" aria-label="Lọc và tìm kiếm giao dịch sao kê" className="space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2">
            <p id={filterGroupId} className="label mb-0">
              Lọc giao dịch sao kê
            </p>
            <div role="group" aria-labelledby={filterGroupId} className="flex flex-wrap gap-2">
              {STATEMENT_FILTER_OPTIONS.map((item) => {
                const active = activeFilter === item.value
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={active}
                    data-filter={item.value}
                    onClick={() => handleFilterSelect(item.value)}
                    className={cn(
                      "min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                      active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                    )}
                  >
                    {item.label} ({filterCounts[item.value]})
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <button
              type="button"
              aria-pressed={maskPii}
              data-pii-toggle
              onClick={handleToggleMaskPii}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded px-3.5 py-2 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none",
                maskPii ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
              )}
            >
              {maskPii && <CheckIcon width={16} height={16} />}
              <span>Ẩn thông tin cá nhân (SĐT/CCCD)</span>
            </button>

            <div className="w-full min-w-0 sm:w-64">
              <label htmlFor={searchInputId} className="label">
                Tìm theo mã GV hoặc nội dung
              </label>
              <div className="relative">
                <SearchIcon
                  width={16}
                  height={16}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
                />
                <Input
                  id={searchInputId}
                  type="search"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value)
                    setPageIndex(0)
                  }}
                  placeholder="Mã GV, tên hoặc nội dung..."
                  className="pl-9"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted tabular-nums">
          <p data-row-count>
            Đang hiển thị <strong className="font-semibold text-fg">{visibleRows.length}</strong> /{" "}
            {filteredRows.length} giao dịch phù hợp (tổng {result.rows.length} giao dịch)
          </p>
          {hasActiveFilter && (
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11"
              onClick={() => {
                setActiveFilter("all")
                setSearchQuery("")
                setPageIndex(0)
                setAnnouncement(`Đã đặt lại bộ lọc, hiển thị toàn bộ ${result.rows.length} giao dịch.`)
              }}
            >
              Đặt lại bộ lọc
            </Button>
          )}
        </div>
      </div>

      {/* Responsive accessible statement table */}
      <Card className="p-0 sm:p-0">
        {visibleRows.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <LedgerIcon width={40} height={40} className="text-muted" />
            <h4 className="mt-4 text-h3 text-fg">Không có giao dịch nào khớp bộ lọc</h4>
            <p className="mt-2 max-w-[46ch] text-sm text-muted">
              Thử xóa từ khóa tìm kiếm hoặc chọn lại mục “Tất cả” để xem toàn bộ giao dịch trong tệp sao kê hiện tại.
            </p>
            <Button
              variant="secondary"
              size="md"
              className="mt-4"
              onClick={() => {
                setActiveFilter("all")
                setSearchQuery("")
                setPageIndex(0)
              }}
            >
              Xem tất cả giao dịch
            </Button>
          </div>
        ) : (
          <Table regionLabel={`Bảng giao dịch sao kê ${result.layout.bankName}`}>
            <TableCaption className="sr-only">
              Chi tiết các dòng giao dịch sao kê ngân hàng đã được đọc, che thông tin cá nhân và đối soát mã GV ngay
              trên trình duyệt
            </TableCaption>
            <TableHeader>
              <TableRow className="hover:bg-surface">
                <TableHead scope="col" className="whitespace-nowrap">
                  Ngày GD
                </TableHead>
                <TableHead scope="col" className="whitespace-nowrap">
                  Trạng thái &amp; Mã GV
                </TableHead>
                <TableHead scope="col">Nội dung sao kê &amp; Đối ứng</TableHead>
                <TableHead scope="col" numeric className="whitespace-nowrap">
                  Số tiền (VND)
                </TableHead>
                {hasBalanceColumn && (
                  <TableHead scope="col" numeric className="whitespace-nowrap">
                    Số dư (VND)
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.map((row) => {
                const badge = statusBadgeMeta(row.matchStatus)
                const isInbound = row.direction === "in"
                const displayDescription = maskPii ? row.maskedDescription : row.rawDescription
                const displayAccount = maskPii ? row.counterpartyAccountMasked : row.counterpartyAccountRaw

                return (
                  <TableRow key={row.id} data-statement-row={row.rowNumber} data-match-status={row.matchStatus}>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-medium text-fg tabular-nums">{row.dateText}</span>
                      {row.refNo && <span className="mt-1 block text-sm text-muted tabular-nums">{row.refNo}</span>}
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1.5">
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                        {row.primaryGvCode && <RefCode size="inline">{row.primaryGvCode}</RefCode>}
                      </div>
                    </TableCell>

                    <TableCell className="min-w-[16rem] break-words">
                      <p className="text-fg" data-row-description>
                        {displayDescription || "—"}
                      </p>
                      {(row.counterpartyName || displayAccount) && (
                        <p className="mt-1 text-sm text-muted tabular-nums">
                          {[row.counterpartyName, displayAccount ? `TK ${displayAccount}` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      {maskPii && row.piiRedactionCount > 0 && (
                        <p className="mt-1 text-sm font-medium text-primary" data-row-pii-note>
                          Đã tự động ẩn {row.piiRedactionCount} thông tin cá nhân
                        </p>
                      )}
                    </TableCell>

                    <TableCell
                      numeric
                      className={cn("font-bold whitespace-nowrap", isInbound ? "text-primary" : "text-fg")}
                    >
                      {isInbound ? "+" : "−"}
                      {formatVnd(row.amountVnd)}
                    </TableCell>

                    {hasBalanceColumn && (
                      <TableCell numeric className="whitespace-nowrap text-muted">
                        {row.balanceVnd !== null ? formatVnd(row.balanceVnd) : "—"}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Pagination controls when filtered result exceeds 100 rows */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted tabular-nums">
          <p>
            Trang <strong className="font-semibold text-fg">{safePageIndex + 1}</strong> / {totalPages} (tối đa{" "}
            {MAX_DISPLAY_ROWS} dòng mỗi trang)
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={safePageIndex === 0}
              onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
            >
              Trang trước
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={safePageIndex >= totalPages - 1}
              onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
            >
              Trang sau
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
