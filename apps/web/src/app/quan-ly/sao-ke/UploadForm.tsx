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
  StatementCheckerError,
  type StatementCheckResult,
} from "@/lib/statement-checker"
import type { StatementUploadChannel } from "@/lib/statement-import"
import { cn } from "@/lib/utils"

import type { UploadResult } from "./actions"

const AUTO_PARSER_NAME = "auto"
const UNIVERSAL_PARSER_NAME = "universal-vn"
const COUNT = new Intl.NumberFormat("vi-VN")

export interface UploadChoice {
  id: string
  channel?: StatementUploadChannel
  label: string
  /** Formats of the account's bank in priority order (dedicated parser first, universal-vn fallback last). */
  parsers: { name: string; label: string }[]
}

type PreflightState =
  | { status: "loading"; fileName: string }
  | { status: "ready"; fileName: string; result: StatementCheckResult }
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
 * Organizer statement upload form (DOS/Give#609, DOS/Give#730).
 *
 * - Auto-detect (`parser="auto"`) is the zero-friction default across all 47
 *   Vietnamese NAPAS banks (dedicated bank parser prioritized first on the
 *   server, falling back to `universal-vn` only on unrecognized headers).
 * - Accessible drag-and-drop + click dropzone (`accept=".csv,.xlsx"`, max 5 MB
 *   indicator) styled strictly with `DESIGN.md` semantic tokens.
 * - Advisory in-memory client-side preflight (`extractLocalStatementGrid` +
 *   `analyzeStatementGrid`) renders an inline preview strip with detected bank,
 *   row count, running-balance continuity, and `GV…` match count without ever
 *   blocking valid server-side uploads.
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

  async function runPreflight(file: File) {
    abortControllerRef.current?.abort()
    const seq = ++preflightSeqRef.current

    if (isPdfFile(file)) {
      abortControllerRef.current = null
      setPreflight({
        status: "warning",
        fileName: file.name,
        message:
          "Nhập sao kê chiến dịch chỉ nhận file CSV hoặc Excel (.xlsx) xuất từ ngân hàng. Với file PDF, bạn có thể kiểm tra đối soát cục bộ trước.",
      })
      return
    }

    const controller = new AbortController()
    abortControllerRef.current = controller
    setPreflight({ status: "loading", fileName: file.name })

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
    const large = file.size > maxBytes
    setTooLarge(large)
    if (large) {
      preflightSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      setPreflight(null)
      return
    }
    void runPreflight(file)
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

  return (
    <form
      action={formAction}
      aria-label="Tải sao kê ngân hàng mới"
      className="max-w-160 space-y-6"
      onSubmit={(event) => {
        // Keeps the chosen file and pickers when the server refuses the upload (see ActionForm).
        event.preventDefault()
        if (pending) return
        const data = new FormData(event.currentTarget)
        const formFile = data.get("file")
        const file = selectedFile ?? (formFile instanceof File && formFile.size > 0 ? formFile : null)
        if (file) {
          data.set("file", file)
        }
        const large = file instanceof File && file.size > maxBytes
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-fg">Định dạng sao kê</span>
                  <Badge tone="brand">Tự động nhận diện · ngân hàng Việt Nam</Badge>
                  <InfoTip label="Cơ chế tự động nhận diện định dạng sao kê ngân hàng Việt Nam" variant="info">
                    {dedicatedParser
                      ? `Tự động ưu tiên bộ đọc riêng (${dedicatedParser.label}) và chuyển sang chuẩn chung ngân hàng Việt Nam khi ngân hàng đổi mẫu xuất, luôn kiểm tra số dư liên tục.`
                      : "Tự động nhận diện định dạng sao kê ngân hàng Việt Nam (kiểm tra số dư liên tục). Hỗ trợ file CSV và Excel (.xlsx) xuất nguyên bản từ ngân hàng."}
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
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="file" className="label mb-0">
                  File sao kê
                </label>
                <InfoTip label="Quy định về file sao kê xuất từ ngân hàng" variant="help">
                  File CSV hoặc Excel (.xlsx) xuất nguyên bản từ ngân hàng theo khoảng ngày đầy đủ, tối đa 4 MB (kiểm
                  tra trước trên trình duyệt tối đa 5 MB) và 5.000 dòng. Tải lại cùng một file không ghi trùng.
                </InfoTip>
              </div>
              <Badge tone="neutral">CSV · XLSX · Tối đa 5 MB</Badge>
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
                accept=".csv,.xlsx"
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
                      ? "Thả file sao kê (.csv, .xlsx) vào đây"
                      : selectedFile
                        ? `Đã chọn: ${selectedFile.name}`
                        : "Kéo thả file sao kê CSV hoặc Excel (.xlsx) vào đây"}
                  </p>
                  <p id="file_hint" className="text-sm text-muted">
                    File xuất nguyên bản từ ngân hàng · tối đa 5.000 dòng · không ghi trùng khi tải lại.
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
                Đang kiểm tra nhanh cấu trúc file sao kê trên trình duyệt…
              </div>
            )}

            {preflight?.status === "ready" && (
              <div
                data-preflight-preview
                data-preflight-status="ready"
                role="status"
                className="mt-3 space-y-2 rounded-md bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand" data-preflight-bank>
                    {preflight.result.layout.bankId === "generic"
                      ? "Chuẩn chung ngân hàng Việt Nam"
                      : preflight.result.layout.bankName}
                  </Badge>
                  <Badge tone="neutral" data-preflight-rows className="tabular-nums">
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

          <button type="submit" className={buttonClass()} disabled={pending}>
            {pending ? "Đang xử lý…" : "Tải lên và nhập"}
          </button>
        </>
      )}

      {tooLarge ? (
        <p role="alert" className="text-danger">
          File quá lớn (tối đa {Math.floor(maxBytes / 1024 / 1024)} MB). Hãy xuất sao kê theo khoảng thời gian ngắn hơn.
        </p>
      ) : (
        state?.message && (
          <div role={state.ok ? "status" : "alert"} className={state.ok ? "space-y-1.5 text-primary" : "text-danger"}>
            {state.ok && state.parser && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand" data-resolved-parser={state.parser}>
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
