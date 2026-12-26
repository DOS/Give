"use client"

import Link from "next/link"
import { startTransition, useActionState, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react"

import { ContactText } from "@/components/ContactText"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  analyzeStatementGrid,
  extractLocalStatementGrid,
  MAX_PDF_STATEMENT_FILE_BYTES,
  StatementCheckerError,
  type PdfExtractionProgress,
  type StatementCheckResult,
} from "@/lib/statement-checker/core"
import type { StatementUploadChannel } from "@/lib/statement-import"
import { cn } from "@/lib/utils"

import type { UploadResult } from "./actions"
import {
  buildPdfToCsvBridgeResult,
  createBridgeCsvFile,
  evaluateBankMismatch,
  type PdfToCsvBridgeResult,
} from "./pdf-to-csv-bridge"

const AUTO_PARSER_NAME = "auto"
const UNIVERSAL_PARSER_NAME = "universal-vn"
const COUNT = new Intl.NumberFormat("vi-VN")

export interface UploadChoice {
  id: string
  /** Six-digit Vietnamese bank BIN for client-side PDF bank-mismatch checks. */
  bankBin?: string | null
  channel?: StatementUploadChannel
  label: string
  /** Formats of the account's bank in priority order (dedicated parser first, universal-vn fallback last). */
  parsers: { name: string; label: string }[]
}

type PreflightState =
  | { status: "loading"; fileName: string; isPdf: boolean; pdfProgress?: PdfExtractionProgress | null }
  | { status: "ready"; fileName: string; result: StatementCheckResult }
  | { status: "pdf_ready"; fileName: string; bridge: PdfToCsvBridgeResult; csvFile: File }
  | { status: "warning"; fileName: string; message: string }

function isPdfFile(file: File): boolean {
  const lower = file.name.toLowerCase()
  return lower.endsWith(".pdf") || file.type === "application/pdf"
}

function resolvedParserLabel(parserName: string, parsers: readonly { name: string; label: string }[]): string {
  const matched = parsers.find((p) => p.name === parserName)
  if (matched && parserName !== UNIVERSAL_PARSER_NAME) return matched.label
  if (parserName === UNIVERSAL_PARSER_NAME) return "Chuẩn chung ngân hàng Việt Nam"
  return matched?.label ?? parserName
}

/**
 * Organizer statement upload form (DOS/Give#609, DOS/Give#730, DOS/Give#1173).
 *
 * - Auto-detect (`parser="auto"`) is the zero-friction default across all 47
 *   Vietnamese banks (dedicated bank parser prioritized first on the server,
 *   falling back to `universal-vn` only on unrecognized headers).
 * - Accessible drag-and-drop + click dropzone (`accept=".csv,.xlsx,.pdf"`)
 *   styled strictly with `DESIGN.md` semantic tokens.
 * - Mobile-bank `.pdf` statements are parsed 100% locally in browser RAM via
 *   dynamic `import("@/lib/statement-checker/pdf-parser")` (zero initial JS
 *   bundle bloat, zero server-side PDF parsing), verified with exact `BigInt`
 *   running-balance continuity and bank-mismatch checks, and converted to a
 *   formula-safe RFC-4180 `.csv` `File` attached straight into Give's existing
 *   upload & finance review queue.
 */
export function UploadForm({
  action,
  accounts,
  maxBytes,
}: {
  action: (state: UploadResult, form: FormData) => Promise<UploadResult>
  accounts: UploadChoice[]
  /** Larger files never reach the action: the request body limit refuses them first. */
  maxBytes: number
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "")
  const [manualOverrideOpen, setManualOverrideOpen] = useState(false)
  const [selectedParsers, setSelectedParsers] = useState<Record<string, string>>({})
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [tooLarge, setTooLarge] = useState(false)
  const [preflight, setPreflight] = useState<PreflightState | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const preflightSeqRef = useRef(0)
  const abortControllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      preflightSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
    }
  }, [])

  const selectedAccount = accounts.find((a) => a.id === accountId)
  const parsers = selectedAccount?.parsers ?? []
  const defaultParser = parsers[0]?.name ?? ""
  const activeManualParser =
    selectedParsers[accountId] && parsers.some((p) => p.name === selectedParsers[accountId])
      ? selectedParsers[accountId]
      : defaultParser
  const dedicatedParser = parsers.find((p) => p.name !== UNIVERSAL_PARSER_NAME) ?? null

  const livePdfBankMismatch =
    preflight?.status === "pdf_ready"
      ? evaluateBankMismatch({
          detectedBankBin: preflight.bridge.summary.confirmedBankBin,
          detectedBankName: preflight.bridge.summary.detectedBankName,
          selectedAccountBankBin: selectedAccount?.bankBin ?? null,
        })
      : null

  const pdfTruncated =
    preflight?.status === "pdf_ready" &&
    (preflight.bridge.summary.truncated || Boolean(preflight.bridge.summary.pdfMeta?.truncatedByPages))
  const pdfHasSkippedRows = preflight?.status === "pdf_ready" && preflight.bridge.summary.totalSkippedRows > 0
  const pdfHasInvalidMoneyRows = preflight?.status === "pdf_ready" && preflight.bridge.summary.invalidMoneyRowCount > 0
  const pdfMissingPeriod = preflight?.status === "pdf_ready" && preflight.bridge.summary.statedPeriod === null
  const pdfHasForeignCurrency = preflight?.status === "pdf_ready" && preflight.bridge.summary.hasForeignCurrency
  const pdfHasAmbiguousDirection = preflight?.status === "pdf_ready" && preflight.bridge.summary.hasAmbiguousDirection
  const pdfHasConflictingBankBanners =
    preflight?.status === "pdf_ready" && preflight.bridge.summary.hasConflictingBankBanners
  const pdfHasAmbiguousContinuation =
    preflight?.status === "pdf_ready" && preflight.bridge.summary.hasAmbiguousContinuation
  const pdfMissingDescriptionColumn =
    preflight?.status === "pdf_ready" && !preflight.bridge.summary.hasDescriptionColumn
  const pdfHasAmbiguousDateColumn = preflight?.status === "pdf_ready" && preflight.bridge.summary.hasAmbiguousDateColumn
  const pdfHasPartialTimeOrMetaError =
    preflight?.status === "pdf_ready" &&
    (preflight.bridge.summary.hasUnplacedTimeMarker ||
      preflight.bridge.summary.hasUnreadableExportTime ||
      preflight.bridge.summary.hasUnreadableBalanceLabel)
  const pdfBalanceBroken =
    preflight?.status === "pdf_ready" &&
    (preflight.bridge.summary.balanceCheck.status === "discrepancy" || !preflight.bridge.summary.hasCompleteBalances)

  const pdfCanSubmit =
    preflight?.status === "pdf_ready" &&
    preflight.bridge.summary.rowCount > 0 &&
    !pdfTruncated &&
    !pdfHasSkippedRows &&
    !pdfHasInvalidMoneyRows &&
    !pdfMissingPeriod &&
    !pdfHasForeignCurrency &&
    !pdfHasAmbiguousDirection &&
    !pdfHasConflictingBankBanners &&
    !pdfHasAmbiguousContinuation &&
    !pdfMissingDescriptionColumn &&
    !pdfHasAmbiguousDateColumn &&
    !pdfHasPartialTimeOrMetaError &&
    !pdfBalanceBroken &&
    livePdfBankMismatch === null

  const selectedIsPdf = selectedFile !== null && isPdfFile(selectedFile)
  const submitDisabled = pending || (selectedIsPdf && !pdfCanSubmit)

  async function runPreflight(file: File, targetBankBin: string | null) {
    abortControllerRef.current?.abort()
    const seq = ++preflightSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller

    if (isPdfFile(file)) {
      setPreflight({ status: "loading", fileName: file.name, isPdf: true, pdfProgress: null })

      try {
        const buffer = await file.arrayBuffer()
        if (preflightSeqRef.current !== seq || controller.signal.aborted) return

        if (buffer.byteLength === 0) {
          throw new StatementCheckerError(
            "EMPTY_FILE",
            "Tệp sao kê PDF trống (0 byte). Vui lòng chọn tệp có dữ liệu giao dịch."
          )
        }
        if (buffer.byteLength > MAX_PDF_STATEMENT_FILE_BYTES) {
          throw new StatementCheckerError(
            "FILE_TOO_LARGE",
            "Tệp sao kê PDF vượt quá giới hạn 15 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng xuất khoảng thời gian ngắn hơn."
          )
        }

        const { extractPdfStatementGrid } = await import("@/lib/statement-checker/pdf-parser")
        if (preflightSeqRef.current !== seq || controller.signal.aborted) return

        const extracted = await extractPdfStatementGrid(new Uint8Array(buffer), {
          signal: controller.signal,
          onProgress: (progress) => {
            if (preflightSeqRef.current !== seq || controller.signal.aborted) return
            setPreflight((prev) =>
              prev?.status === "loading" && prev.isPdf ? { ...prev, pdfProgress: progress } : prev
            )
          },
        })
        if (preflightSeqRef.current !== seq || controller.signal.aborted) return

        const checkResult = analyzeStatementGrid(extracted.grid, {
          sourceKind: "local_file",
          sourceLabel: file.name,
          fileName: file.name,
          truncatedByParser: extracted.truncatedByParser,
          pdfMeta: extracted.pdfMeta,
        })
        if (preflightSeqRef.current !== seq || controller.signal.aborted) return

        const bridge = buildPdfToCsvBridgeResult(checkResult, {
          selectedAccountBankBin: targetBankBin,
          originalFileName: file.name,
          rawGrid: extracted.grid,
        })

        if (bridge.summary.rowCount === 0) {
          setPreflight({
            status: "warning",
            fileName: file.name,
            message:
              "Không trích xuất được dòng giao dịch nào có ngày và số tiền hợp lệ từ tệp PDF này. Vui lòng xuất tệp CSV/Excel từ ngân hàng hoặc kiểm tra chi tiết tại /kiem-tra-sao-ke.",
          })
          return
        }

        const csvFile = createBridgeCsvFile(bridge)
        setTooLarge(csvFile.size > maxBytes)
        setPreflight({ status: "pdf_ready", fileName: file.name, bridge, csvFile })
      } catch (error) {
        if (preflightSeqRef.current !== seq || controller.signal.aborted) return
        const message =
          error instanceof StatementCheckerError
            ? error.message
            : "Không thể đọc tệp sao kê PDF này trên trình duyệt. Vui lòng xuất tệp CSV/Excel từ ngân hàng hoặc kiểm tra tại /kiem-tra-sao-ke."
        setPreflight({ status: "warning", fileName: file.name, message })
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
      }
      return
    }

    setPreflight({ status: "loading", fileName: file.name, isPdf: false })

    try {
      const extracted = await extractLocalStatementGrid(file, { signal: controller.signal })
      if (preflightSeqRef.current !== seq || controller.signal.aborted) return

      const checkResult = analyzeStatementGrid(extracted.grid, {
        sourceKind: "local_file",
        sourceLabel: file.name,
        fileName: file.name,
        truncatedByParser: extracted.truncatedByParser,
      })
      if (preflightSeqRef.current !== seq || controller.signal.aborted) return

      setPreflight({ status: "ready", fileName: file.name, result: checkResult })
    } catch (error) {
      if (preflightSeqRef.current !== seq || controller.signal.aborted) return
      const message =
        error instanceof StatementCheckerError
          ? error.message
          : "Chưa nhận diện trước được cấu trúc cột trên trình duyệt. Bạn vẫn có thể bấm «Tải lên và nhập» để máy chủ xử lý."
      setPreflight({ status: "warning", fileName: file.name, message })
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
    }
  }

  function handleFileSelected(file: File | null) {
    if (!file) return
    setSelectedFile(file)
    const pdf = isPdfFile(file)
    const large = pdf ? file.size > MAX_PDF_STATEMENT_FILE_BYTES : file.size > maxBytes
    setTooLarge(large)
    if (large) {
      preflightSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      setPreflight(null)
      return
    }
    void runPreflight(file, selectedAccount?.bankBin ?? null)
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    handleFileSelected(file)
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
    const files = event.dataTransfer?.files
    const file = files?.[0] ?? null
    if (!file) return
    if (fileInputRef.current && files) {
      try {
        fileInputRef.current.files = files
      } catch {
        // Fallback: `selectedFile` state supplies the dropped file on form submit.
      }
    }
    handleFileSelected(file)
  }

  function handleDownloadBridgeCsv() {
    if (preflight?.status !== "pdf_ready") return
    const url = URL.createObjectURL(preflight.csvFile)
    const link = document.createElement("a")
    link.href = url
    link.download = preflight.bridge.csvFileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  return (
    <form
      action={formAction}
      aria-label="Tải sao kê ngân hàng mới"
      className="max-w-160 space-y-6"
      onSubmit={(event) => {
        // Keeps the chosen file and pickers when the server refuses the upload (see ActionForm).
        event.preventDefault()
        if (submitDisabled) return
        const data = new FormData(event.currentTarget)
        const formFile = data.get("file")
        const rawFile = selectedFile ?? (formFile instanceof File && formFile.size > 0 ? formFile : null)
        let uploadFile = rawFile
        if (rawFile && isPdfFile(rawFile)) {
          if (preflight?.status !== "pdf_ready" || !pdfCanSubmit) return
          uploadFile = preflight.csvFile
          if (parsers.some((p) => p.name === UNIVERSAL_PARSER_NAME)) {
            data.set("parser", UNIVERSAL_PARSER_NAME)
          }
        }
        if (uploadFile) {
          data.set("file", uploadFile)
        }
        const large = uploadFile instanceof File && uploadFile.size > maxBytes
        setTooLarge(large)
        if (large) return
        startTransition(() => formAction(data))
      }}
    >
      <div>
        <label htmlFor="account_id" className="label">
          Tài khoản nhận
        </label>
        <select
          id="account_id"
          name="account_id"
          className="field"
          required
          value={accountId}
          onChange={(event) => {
            setAccountId(event.target.value)
            setManualOverrideOpen(false)
          }}
        >
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.label}
            </option>
          ))}
        </select>
        {selectedAccount?.channel === "tingee" && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-muted" data-tingee-upload-hint>
            <span>Tài khoản bật báo tiền tự động: tải sao kê để bổ sung giao dịch chi ra và số dư chạy.</span>
            <InfoTip label="Cách ghép sao kê với giao dịch báo tiền tự động" variant="info">
              Các giao dịch đã được ghi nhận tự động sẽ được ghép nối và bỏ qua trùng lặp, không ghi hai lần; các khoản
              chi ra, số dư chạy và giao dịch còn thiếu sẽ được bổ sung vào sao kê công khai.
            </InfoTip>
          </div>
        )}
      </div>

      {parsers.length === 0 ? (
        <Callout tone="warning" role="status">
          Tài khoản nhận này chưa có thông tin ngân hàng Việt Nam hợp lệ. Hãy kiểm tra lại thông tin tài khoản tại mục
          Tài khoản nhận tiền.
        </Callout>
      ) : (
        <>
          {!(manualOverrideOpen && parsers.length > 1) ? (
            <div className="space-y-1.5" data-parser-mode="auto">
              <input type="hidden" name="parser" value={AUTO_PARSER_NAME} />
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-fg">Định dạng sao kê</span>
                  <Badge tone="brand" wrap>
                    Tự động nhận diện · ngân hàng Việt Nam
                  </Badge>
                  <InfoTip label="Cơ chế tự động nhận diện định dạng sao kê ngân hàng Việt Nam" variant="info">
                    {dedicatedParser
                      ? `Tự động ưu tiên bộ đọc riêng (${dedicatedParser.label}) và chuyển sang chuẩn chung ngân hàng Việt Nam khi ngân hàng đổi mẫu xuất hoặc khi chuyển từ sao kê PDF trên trình duyệt, luôn kiểm tra số dư liên tục.`
                      : "Tự động nhận diện định dạng sao kê ngân hàng Việt Nam (kiểm tra số dư liên tục). Hỗ trợ file CSV, Excel (.xlsx) và sao kê PDF tải từ ứng dụng ngân hàng."}
                  </InfoTip>
                </div>
                {parsers.length > 1 && (
                  <button
                    type="button"
                    data-parser-override-toggle
                    className="inline-flex min-h-11 items-center text-sm link"
                    onClick={() => setManualOverrideOpen(true)}
                  >
                    Chọn bộ đọc thủ công
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2" data-parser-mode="manual-override">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="parser" className="label mb-0">
                    Định dạng sao kê (thủ công)
                  </label>
                  <InfoTip label="Khi nào cần chọn bộ đọc sao kê thủ công" variant="help">
                    Mặc định Give tự động ưu tiên bộ đọc riêng rồi chuyển sang chuẩn chung ngân hàng Việt Nam. Chỉ chọn
                    thủ công khi bạn muốn cố định một bộ đọc cụ thể.
                  </InfoTip>
                </div>
                <button
                  type="button"
                  data-parser-override-toggle
                  className="inline-flex min-h-11 items-center text-sm link"
                  onClick={() => setManualOverrideOpen(false)}
                >
                  Dùng lại tự động nhận diện
                </button>
              </div>
              <select
                id="parser"
                name="parser"
                className="field"
                required
                value={activeManualParser}
                onChange={(event) => {
                  const next = event.target.value
                  setSelectedParsers((prev) => ({ ...prev, [accountId]: next }))
                }}
              >
                {parsers.map((parser, index) => (
                  <option key={parser.name} value={parser.name}>
                    {index === 0 && parser.name !== UNIVERSAL_PARSER_NAME ? `${parser.label} (Mặc định)` : parser.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="file" className="label mb-0">
                  File sao kê
                </label>
                <InfoTip label="Quy định về file sao kê xuất từ ngân hàng" variant="help">
                  Hỗ trợ CSV, Excel (.xlsx) tối đa 4 MB (kiểm tra trước trên trình duyệt tối đa 5 MB) và sao kê PDF tải
                  từ ứng dụng ngân hàng (tối đa 15 MB, đọc cục bộ trên trình duyệt rồi chuyển sang CSV chuẩn trước khi
                  gửi lên máy chủ). Tối đa 5.000 dòng; tải lại cùng một file không ghi trùng.
                </InfoTip>
              </div>
              <Badge tone="neutral" wrap>
                CSV · XLSX (5 MB) · PDF (15 MB)
              </Badge>
            </div>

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
                id="file"
                name="file"
                type="file"
                accept=".csv,.xlsx,.pdf"
                className="sr-only"
                required={!selectedFile}
                aria-describedby="file_hint"
                aria-invalid={tooLarge || undefined}
                onChange={handleFileChange}
              />

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold break-words text-fg" data-selected-file={selectedFile?.name}>
                    {isDragging
                      ? "Thả file sao kê (.csv, .xlsx, .pdf) vào đây"
                      : selectedFile
                        ? `Đã chọn: ${selectedFile.name}`
                        : "Kéo thả file sao kê CSV, Excel (.xlsx) hoặc PDF ngân hàng vào đây"}
                  </p>
                  <p id="file_hint" className="text-sm text-muted">
                    Hỗ trợ file CSV/Excel và sao kê PDF tải từ ứng dụng ngân hàng (đọc cục bộ trên trình duyệt) · tối đa
                    5.000 dòng.
                  </p>
                </div>

                <label
                  htmlFor="file"
                  className={cn(buttonClass({ variant: "secondary", size: "md" }), "shrink-0 cursor-pointer")}
                >
                  {selectedFile ? "Đổi file khác" : "Chọn file từ máy"}
                </label>
              </div>
            </div>

            {preflight?.status === "loading" && (
              <div
                data-preflight-preview
                data-preflight-status="loading"
                role="status"
                className="mt-3 rounded-md bg-surface p-4 text-sm text-muted"
              >
                {preflight.isPdf
                  ? preflight.pdfProgress
                    ? `Đang đọc sao kê PDF ngay trên trình duyệt (trang ${COUNT.format(preflight.pdfProgress.currentPage)}/${COUNT.format(preflight.pdfProgress.totalPages)})…`
                    : "Đang đọc sao kê PDF và kiểm tra số dư ngay trên trình duyệt…"
                  : "Đang kiểm tra nhanh cấu trúc file sao kê trên trình duyệt…"}
              </div>
            )}

            {preflight?.status === "ready" && (
              <div
                data-preflight-preview
                data-preflight-status="ready"
                role="status"
                className="mt-3 space-y-2 rounded-md bg-surface p-4"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone="brand" wrap data-preflight-bank>
                    {preflight.result.layout.bankId === "generic"
                      ? "Chuẩn chung ngân hàng Việt Nam"
                      : preflight.result.layout.bankName}
                  </Badge>
                  <Badge tone="neutral" wrap data-preflight-rows className="tabular-nums">
                    {COUNT.format(preflight.result.summary.totalRows)} giao dịch
                  </Badge>
                  <Badge
                    tone={
                      preflight.result.summary.balanceStatus === "continuous"
                        ? "brand"
                        : preflight.result.summary.balanceStatus === "discrepancy"
                          ? "warning"
                          : "neutral"
                    }
                    wrap
                    data-preflight-balance
                  >
                    {preflight.result.summary.balanceStatus === "continuous"
                      ? "Số dư liên tục"
                      : preflight.result.summary.balanceStatus === "discrepancy"
                        ? `Lệch số dư (${COUNT.format(preflight.result.summary.balanceDiscrepancies.length)} dòng)`
                        : "Không có cột số dư"}
                  </Badge>
                  <Badge
                    tone={preflight.result.summary.matchedGvCount > 0 ? "brand" : "neutral"}
                    wrap
                    data-preflight-gv
                    className="tabular-nums"
                  >
                    {COUNT.format(preflight.result.summary.matchedGvCount)} mã GV…
                  </Badge>
                </div>
                {preflight.result.summary.balanceStatus === "discrepancy" && (
                  <p className="text-sm text-warning">
                    Phát hiện số dư chưa liền mạch. Bạn vẫn có thể tải lên hoặc{" "}
                    <Link href="/kiem-tra-sao-ke" className="link">
                      kiểm tra chi tiết tại /kiem-tra-sao-ke →
                    </Link>
                  </p>
                )}
              </div>
            )}

            {preflight?.status === "pdf_ready" && (
              <div
                data-preflight-preview
                data-preflight-status="pdf_ready"
                role="status"
                className="mt-3 space-y-3 rounded-md bg-surface p-4"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone="brand" wrap data-preflight-bank>
                    {preflight.bridge.summary.detectedBankName}
                  </Badge>
                  <Badge tone="neutral" wrap data-preflight-rows className="tabular-nums">
                    {COUNT.format(preflight.bridge.summary.rowCount)} giao dịch
                  </Badge>
                  <Badge
                    tone={
                      preflight.bridge.summary.balanceCheck.status === "continuous" &&
                      preflight.bridge.summary.hasCompleteBalances
                        ? "brand"
                        : preflight.bridge.summary.balanceCheck.status === "discrepancy" ||
                            !preflight.bridge.summary.hasCompleteBalances
                          ? "warning"
                          : "neutral"
                    }
                    wrap
                    data-preflight-balance
                  >
                    {preflight.bridge.summary.balanceCheck.status === "continuous" &&
                    preflight.bridge.summary.hasCompleteBalances
                      ? "Số dư liên tục"
                      : preflight.bridge.summary.balanceCheck.status === "discrepancy"
                        ? `Lệch số dư (${COUNT.format(preflight.bridge.summary.balanceCheck.discrepancies.length)} dòng)`
                        : preflight.bridge.summary.balanceCheck.status === "no_balance_column" ||
                            !preflight.bridge.summary.hasCompleteBalances
                          ? "Thiếu cột số dư"
                          : "1 dòng giao dịch"}
                  </Badge>
                  <Badge
                    tone={preflight.bridge.summary.matchedGvCount > 0 ? "brand" : "neutral"}
                    wrap
                    data-preflight-gv
                    className="tabular-nums"
                  >
                    {COUNT.format(preflight.bridge.summary.matchedGvCount)} mã GV…
                  </Badge>
                  <Badge tone="neutral" wrap data-preflight-pdf-badge>
                    Chuyển sang CSV cục bộ
                  </Badge>
                </div>

                <p className="text-sm text-muted">
                  Đã đọc PDF ngay trên trình duyệt và tạo file CSV chuẩn{" "}
                  <span className="font-medium text-fg">{preflight.bridge.csvFileName}</span> sẵn sàng gửi vào quy trình
                  nhập sao kê &amp; đối chiếu tài chính.
                </p>

                {(pdfMissingDescriptionColumn || pdfHasAmbiguousDateColumn) && (
                  <div
                    role="alert"
                    data-preflight-missing-columns
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: không nhận diện rõ cột nội dung giao dịch hoặc cột ngày giao dịch gốc trong tệp PDF nên
                    không thể tải lên trực tiếp. Vui lòng xuất file CSV/Excel gốc từ ngân hàng.
                  </div>
                )}

                {pdfHasAmbiguousContinuation && (
                  <div
                    role="alert"
                    data-preflight-ambiguous-continuation
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: bố cục PDF có dòng nội dung xuống dòng nằm sát giao dịch kế tiếp nên có nguy cơ ghép nhầm
                    mã ủng hộ giữa các dòng. Vui lòng xuất file CSV/Excel gốc từ ngân hàng để đảm bảo chính xác tuyệt
                    đối.
                  </div>
                )}

                {pdfHasConflictingBankBanners && (
                  <div
                    role="alert"
                    data-preflight-conflicting-banks
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: tệp PDF có tên nhiều ngân hàng khác nhau ở phần tiêu đề/chân trang nên không thể xác nhận
                    đúng ngân hàng phát hành. Vui lòng xuất file CSV/Excel gốc từ ngân hàng.
                  </div>
                )}

                {livePdfBankMismatch && (
                  <div
                    role="alert"
                    data-preflight-bank-mismatch
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    {livePdfBankMismatch.message}
                  </div>
                )}

                {preflight.bridge.summary.balanceCheck.status === "discrepancy" && (
                  <div
                    role="alert"
                    data-preflight-balance-warning
                    className="space-y-1 rounded-md bg-warning-soft p-3 text-sm text-fg"
                  >
                    <p className="font-medium text-warning">
                      Cảnh báo: số dư chạy không liền mạch tại{" "}
                      {COUNT.format(preflight.bridge.summary.balanceCheck.discrepancies.length)} dòng (bắt đầu từ dòng #
                      {COUNT.format(preflight.bridge.summary.balanceCheck.discrepancies[0]?.rowNumber ?? 1)}). Máy chủ
                      sẽ từ chối sao kê lệch số dư để bảo vệ tính toàn vẹn giao dịch.
                    </p>
                    <p>
                      <Link href="/kiem-tra-sao-ke" className="link">
                        Kiểm tra từng dòng tại /kiem-tra-sao-ke →
                      </Link>
                    </p>
                  </div>
                )}

                {pdfTruncated && (
                  <div
                    role="alert"
                    data-preflight-truncated
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: tệp PDF vượt giới hạn đọc an toàn trên trình duyệt (150 trang hoặc 5.000 dòng) nên chưa
                    đầy đủ toàn bộ giao dịch. Vui lòng xuất khoảng thời gian ngắn hơn hoặc tải file CSV/Excel gốc từ
                    ngân hàng.
                  </div>
                )}

                {pdfHasForeignCurrency && (
                  <div
                    role="alert"
                    data-preflight-foreign-currency
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: phát hiện ký hiệu ngoại tệ trong tệp PDF. Hệ thống chỉ hỗ trợ nhập sao kê bằng tiền VND.
                  </div>
                )}

                {pdfHasPartialTimeOrMetaError && (
                  <div
                    role="alert"
                    data-preflight-partial-metadata
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: tệp PDF có mốc giờ lọc trong ngày hoặc thông tin ngày xuất / số dư đầu-cuối kỳ chưa đọc rõ
                    nên không thể xác nhận sao kê trọn ngày. Vui lòng xuất file CSV/Excel gốc từ ngân hàng.
                  </div>
                )}

                {pdfHasAmbiguousDirection && (
                  <div
                    role="alert"
                    data-preflight-ambiguous-direction
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: tệp PDF dùng một cột số tiền không ghi dấu cộng/trừ rõ ràng (hoặc tách cột Loại Nợ/Có) nên
                    chưa thể xác định chắc chắn giao dịch tiền vào hay tiền ra. Vui lòng xuất file CSV/Excel gốc từ ngân
                    hàng.
                  </div>
                )}

                {pdfHasInvalidMoneyRows && (
                  <div
                    role="alert"
                    data-preflight-invalid-money
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning tabular-nums"
                  >
                    Cảnh báo: phát hiện {COUNT.format(preflight.bridge.summary.invalidMoneyRowCount)} dòng có số tiền
                    không hợp lệ (âm hoặc vừa nợ vừa có) nên không thể tải lên trực tiếp.
                  </div>
                )}

                {pdfHasSkippedRows && (
                  <div
                    role="alert"
                    data-preflight-skipped-rows
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning tabular-nums"
                  >
                    Cảnh báo: có {COUNT.format(preflight.bridge.summary.totalSkippedRows)} dòng không đọc được ngày hoặc
                    số tiền hợp lệ nên không thể tải lên trực tiếp. Hãy tải bản sao CSV về kiểm tra hoặc xuất file
                    CSV/Excel gốc từ ngân hàng.
                  </div>
                )}

                {pdfMissingPeriod && (
                  <div
                    role="alert"
                    data-preflight-missing-period
                    className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                  >
                    Cảnh báo: tệp PDF chưa ghi rõ khoảng thời gian sao kê («Từ ngày … đến ngày …») nên hệ thống không
                    thể xác nhận sao kê trọn ngày. Vui lòng xuất file CSV/Excel gốc từ ngân hàng.
                  </div>
                )}

                {!preflight.bridge.summary.hasCompleteBalances &&
                  preflight.bridge.summary.balanceCheck.status !== "discrepancy" && (
                    <div
                      role="alert"
                      data-preflight-missing-balance
                      className="rounded-md bg-warning-soft p-3 text-sm font-medium text-warning"
                    >
                      Cảnh báo: file PDF chưa có đủ cột số dư chạy trên mọi dòng. Bạn có thể tải bản sao CSV bên dưới để
                      kiểm tra hoặc xuất file CSV/Excel có cột số dư từ ngân hàng.
                    </div>
                  )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    data-download-bridge-csv
                    className={buttonClass({ variant: "secondary", size: "sm" })}
                    onClick={handleDownloadBridgeCsv}
                  >
                    Tải bản sao CSV về máy
                  </button>
                  <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center text-sm link">
                    Xem chi tiết tại /kiem-tra-sao-ke →
                  </Link>
                </div>
              </div>
            )}

            {preflight?.status === "warning" && (
              <div
                data-preflight-preview
                data-preflight-status="warning"
                role="status"
                className="mt-3 space-y-1.5 rounded-md bg-warning-soft p-4 text-sm text-fg"
              >
                <p className="font-medium text-warning">{preflight.message}</p>
                <p>
                  <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center link">
                    Kiểm tra cột &amp; hỗ trợ AI tại /kiem-tra-sao-ke →
                  </Link>
                </p>
              </div>
            )}
          </div>

          <button type="submit" className={buttonClass()} disabled={submitDisabled}>
            {pending
              ? "Đang xử lý…"
              : preflight?.status === "pdf_ready"
                ? "Tải lên bản CSV đã kiểm tra"
                : "Tải lên và nhập"}
          </button>
        </>
      )}

      {tooLarge ? (
        <p role="alert" className="text-danger">
          {selectedIsPdf && preflight?.status !== "pdf_ready"
            ? "File PDF quá lớn (tối đa 15 MB để đọc trên trình duyệt). Hãy xuất sao kê theo khoảng thời gian ngắn hơn."
            : `File quá lớn (tối đa ${Math.floor(maxBytes / 1024 / 1024)} MB). Hãy xuất sao kê theo khoảng thời gian ngắn hơn.`}
        </p>
      ) : (
        state?.message && (
          <div role={state.ok ? "status" : "alert"} className={state.ok ? "space-y-1.5 text-primary" : "text-danger"}>
            {state.ok && state.parser && (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Badge tone="brand" wrap data-resolved-parser={state.parser}>
                  {resolvedParserLabel(state.parser, parsers)}
                </Badge>
              </div>
            )}
            <p>
              <ContactText text={state.message} />
            </p>
            {state.batchId && (
              <Link href={`/quan-ly/sao-ke/${state.batchId}`} className="inline-flex min-h-11 items-center link">
                Xem từng dòng của sao kê →
              </Link>
            )}
          </div>
        )
      )}
    </form>
  )
}
