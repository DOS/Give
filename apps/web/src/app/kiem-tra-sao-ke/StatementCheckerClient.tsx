"use client"

import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import { flushSync } from "react-dom"

import { VerificationQrCard } from "@/components/report/VerificationQrCard"
import { ShareButtons } from "@/components/ShareButtons"
import { StatementAiSummaryCard } from "@/components/statement/StatementAiSummaryCard"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { Checkbox } from "@/components/ui/Checkbox"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import {
  AlertCircleIcon,
  BankIcon,
  CheckBadgeIcon,
  CheckIcon,
  DownloadIcon,
  LedgerIcon,
  LockIcon,
  PrinterIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Input } from "@/components/ui/Input"
import { Progress } from "@/components/ui/Progress"
import { MachineId, RefCode } from "@/components/ui/RefCode"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { Textarea } from "@/components/ui/Textarea"
import { recordGaPublicEvent, type GaStatementFileKind } from "@/lib/analytics/ga4"
import { triggerBlobDownload } from "@/lib/client-download"
import { formatVnd } from "@/lib/format"
import { buildLocalCheckerAiSummaryInput } from "@/lib/statement-ai-summary"
import {
  analyzeStatementCsv,
  analyzeStatementGrid,
  analyzeStatementPaste,
  countStatementRowsByFilter,
  exceedsStatementPasteByteLimit,
  extractAnonymizedPreview,
  extractLocalStatementGrid,
  filterStatementRows,
  getSampleBankChipMeta,
  makeReferenceCode,
  maskStatementDescription,
  MAX_DISPLAY_ROWS,
  MAX_PARSED_ROWS,
  MAX_PDF_PAGES,
  MAX_STATEMENT_PASTE_BYTES,
  STATEMENT_FILTER_OPTIONS,
  STATEMENT_SAMPLE_CHIPS,
  StatementCheckerError,
  type DetectedBankLayout,
  type DetectionMethod,
  type LocalStatementGridResult,
  type MatchStatus,
  type PdfExtractionProgress,
  type SampleBankId,
  type StatementCheckerErrorCode,
  type StatementCheckResult,
  type StatementFilter,
} from "@/lib/statement-checker/core"
import {
  buildReconciliationPrintModel,
  buildRedactedStatementCsv,
  computeFileSha256Hex,
  type ReconciliationPrintModel,
} from "@/lib/statement-checker/export"
import { cn } from "@/lib/utils"

import { StatementAuditCardExportButton } from "./StatementAuditCardExportButton"
import { StatementAuditShareKit } from "./StatementAuditShareKit"

const noSubscribe = () => () => {}
let initialClientLoadDate: Date | null = null

const DEFAULT_MB_GV_1 = makeReferenceCode("7K2M9Q")
const DEFAULT_MB_GV_2 = makeReferenceCode("4P8N3R")
const DEFAULT_MB_GV_3 = makeReferenceCode("9W5T6X")
const DEFAULT_MB_SAMPLE_CSV = [
  "NGAN HANG TMCP QUAN DOI - MB BANK (SAO KE MINH HOA)",
  "So tai khoan: DEMO-93-GIVE-2026,Tu ngay: 01/11/2026,Den ngay: 10/11/2026",
  "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
  `01/11/2026 08:15,FT2630500001,0,5.000.000,15.000.000,"${DEFAULT_MB_GV_1} NGUYEN MINH ANH UNG HO NUOC SACH BAN MAY",19000000112233`,
  `02/11/2026 10:42,FT2630600002,0,2.000.000,17.000.000,"${DEFAULT_MB_GV_2} TRAN HOANG NAM SDT 0900000123 UNG HO DU AN",19000000445566`,
  `04/11/2026 14:20,FT2630800003,0,1.500.000,18.500.000,"GV-DEMO-204 LE THI THU HA CCCD 001200005678 CHUC THANH CONG",19000000778899`,
  `05/11/2026 19:05,FT2630900004,0,3.000.000,21.500.000,"UNG HO NUOC SACH VUNG CAO BAN MAY",19000000223344`,
  `07/11/2026 09:30,FT2631100005,0,10.000.000,31.500.000,"${DEFAULT_MB_GV_3} TAP THE KY THUAT DONG GOP MOC 1",19000000556677`,
  `08/11/2026 15:10,FT2631200006,12.000.000,0,19.500.000,"CHI VAT TU ONG DAN HDPE MOC 1 HOA DON CT-DEMO-01",19000000889900`,
  `10/11/2026 11:00,FT2631400007,0,500.000,20.000.000,"GV-DEMO-208 DO KHANH LINH UNG HO AN DANH",19000000334455`,
].join("\n")

function buildDefaultMbSampleResult(): StatementCheckResult {
  const mbMeta = getSampleBankChipMeta("mb")
  return analyzeStatementCsv(DEFAULT_MB_SAMPLE_CSV, {
    sourceKind: "sample",
    sourceLabel: `Sao kê mẫu ${mbMeta.bankName} (${mbMeta.accountLabel})`,
    fileName: null,
  })
}

let cachedSamplesModule: typeof import("@/lib/statement-checker/samples") | null = null

function preloadSampleBankPresets(): void {
  if (typeof window === "undefined" || cachedSamplesModule) return
  void import("@/lib/statement-checker/samples")
    .then((mod) => {
      cachedSamplesModule = mod
    })
    .catch(() => {})
}

function getInitialClientDateSnapshot(): Date {
  if (!initialClientLoadDate) {
    initialClientLoadDate = new Date()
  }
  return initialClientLoadDate
}

function getServerDateSnapshot(): null {
  return null
}

const SHA256_INFOTIP_COPY =
  "Mã vân tay số SHA-256 là chuỗi 64 ký tự duy nhất đại diện cho nội dung nguyên bản của tệp sao kê, được tính trực tiếp ngay trên trình duyệt của bạn (0 tải tệp lên máy chủ). Công bố mã này kèm biên bản giúp bất kỳ ai kiểm chứng tệp sao kê ngân hàng gốc chưa từng bị chỉnh sửa dù chỉ 1 ký tự."

function resolvePrintVerificationQrCopy(
  printModel: ReconciliationPrintModel,
  isPaste: boolean
): {
  description: string
  subtitle: string
  noteText: string
} {
  if (printModel.sha256Hex) {
    return {
      description:
        "Give.vn không lưu tệp sao kê này trên máy chủ. Bất kỳ ai giữ tệp sao kê gốc đều có thể quét mã QR để mở công cụ độc lập, thả lại tệp gốc trên trình duyệt và đối chiếu khớp mã băm SHA-256 cùng chuỗi số dư liên tục chính xác tuyệt đối.",
      subtitle:
        "Quét để mở công cụ đối soát cục bộ 100% trên trình duyệt và tự kiểm chứng lại mã vân tay SHA-256 của tệp gốc",
      noteText:
        "Chỉ dùng để mở công cụ tự kiểm chứng SHA-256 cục bộ tại give.vn/kiem-tra-sao-ke (0 tải tệp lên máy chủ) — không phải mã QR chuyển tiền.",
    }
  }
  if (printModel.sourceKind === "sample") {
    return {
      description:
        "Bản in này được xuất từ bộ dữ liệu mẫu minh họa dựng sẵn trên Give.vn (không có tệp gốc cục bộ hay mã băm SHA-256). Quét mã QR để mở công cụ đối soát độc lập trên trình duyệt, xem lại bộ mẫu hoặc thả tệp sao kê thực tế để kiểm chứng chuỗi số dư liên tục chính xác tuyệt đối.",
      subtitle:
        "Quét để mở công cụ đối soát cục bộ 100% trên trình duyệt, xem dữ liệu mẫu hoặc tự kiểm tra tệp sao kê thực tế",
      noteText:
        "Chỉ dùng để mở công cụ đối soát sao kê cục bộ tại give.vn/kiem-tra-sao-ke (0 tải tệp lên máy chủ) — không phải mã QR chuyển tiền.",
    }
  }
  if (isPaste) {
    return {
      description:
        "Give.vn không lưu dữ liệu bạn dán lên máy chủ. Bản in này được đối soát trực tiếp từ nội dung dán cục bộ nên không có tệp gốc hay mã băm SHA-256. Quét mã QR để mở công cụ độc lập trên trình duyệt và tự kiểm tra lại sao kê của bạn bất kỳ lúc nào.",
      subtitle: "Quét để mở công cụ đối soát cục bộ 100% trên trình duyệt tại give.vn/kiem-tra-sao-ke",
      noteText:
        "Chỉ dùng để mở công cụ đối soát sao kê cục bộ tại give.vn/kiem-tra-sao-ke (0 tải lên máy chủ), không phải mã QR chuyển tiền.",
    }
  }
  return {
    description:
      "Give.vn không lưu tệp sao kê này trên máy chủ. Trình duyệt hiện tại chưa tạo được mã băm SHA-256 cho bản in này; bất kỳ ai giữ tệp sao kê gốc đều có thể quét mã QR để mở công cụ độc lập trên trình duyệt tiêu chuẩn và tự kiểm chứng lại chuỗi số dư liên tục chính xác tuyệt đối.",
    subtitle:
      "Quét để mở công cụ đối soát cục bộ 100% trên trình duyệt và tự kiểm chứng lại chuỗi số dư liên tục của tệp gốc",
    noteText:
      "Chỉ dùng để mở công cụ đối soát sao kê cục bộ tại give.vn/kiem-tra-sao-ke (0 tải tệp lên máy chủ) — không phải mã QR chuyển tiền.",
  }
}

async function computeLocalFileSha256(file: File): Promise<string | null> {
  try {
    const buffer =
      typeof file.arrayBuffer === "function" ? await file.arrayBuffer() : await new Response(file).arrayBuffer()
    return await computeFileSha256Hex(buffer)
  } catch {
    return null
  }
}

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

/**
 * Builds a strictly PII-free Vietnamese summary of the in-browser statement
 * reconciliation result for social sharing (Zalo, native share).
 *
 * Includes ONLY:
 * - Detected bank label (`layout.bankName`)
 * - Total transaction count (`summary.totalRows`)
 * - Matched GV code count (`summary.matchedGvCount`)
 * - Balance continuity status (`balanceBadgeMeta(result).label`)
 * - Canonical tool URL (`https://give.vn/kiem-tra-sao-ke`)
 *
 * NEVER includes account numbers, counterparty/donor names, transaction
 * descriptions, reference codes, or local filenames (DOS/Give#731).
 */
const GENERIC_SHARE_BANK_LABEL_RE =
  /^(?:chưa\s+xác\s+định\s+ngân\s+hàng|(?:sao\s+kê\s+)?ngân\s+hàng(?:\s*\(\s*chuẩn\s+chung\s*\))?)$/iu

export function buildStatementCheckerShareSummary(result: StatementCheckResult): string {
  const rawBankLabel =
    result.layout.bankId === "generic" ? "" : maskStatementDescription(result.layout.bankName || "").masked.trim()
  const bankLabel = rawBankLabel && !GENERIC_SHARE_BANK_LABEL_RE.test(rawBankLabel) ? rawBankLabel : ""
  const totalRows = Math.max(0, Math.trunc(result.summary.totalRows))
  const matchedGvCount = Math.max(0, Math.trunc(result.summary.matchedGvCount))
  const continuityLabel = balanceBadgeMeta(result).label
  const subject = bankLabel ? `sao kê ${bankLabel}` : "sao kê"
  return `Đã đối soát cục bộ ${subject}: ${totalRows} giao dịch · ${matchedGvCount} giao dịch khớp mã GV · ${continuityLabel}. Kiểm tra độc lập 100% trên trình duyệt tại https://give.vn/kiem-tra-sao-ke`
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
        ? `${layout.bankName} · AI hỗ trợ nhận diện cột · Toán học đối soát chạy cục bộ`
        : "AI hỗ trợ nhận diện cột · Toán học đối soát chạy cục bộ"
    case "header-generic":
      return layout.bankId !== "generic"
        ? `Tự động nhận diện ${layout.bankName} · cấu trúc cột chuẩn`
        : "Tự động nhận diện cấu trúc cột chuẩn"
  }
}

const AI_PREVIEW_MAX_ROWS = 15
const AI_PREVIEW_MAX_COLS = 16
const AI_PREVIEW_SAMPLE_DATA_ROWS = 3
const AI_PREVIEW_MAX_CELL_CHARS = 120
const AI_PREVIEW_MAX_FILENAME_CHARS = 120
const AI_PREVIEW_SCAN_ROWS = 60
const AI_PREVIEW_MAX_BODY_BYTES = 8 * 1024

interface CheckerErrorState {
  code: StatementCheckerErrorCode | null
  message: string
}

interface PendingAiSource {
  file: File
  extracted: LocalStatementGridResult
  fileKind: GaStatementFileKind
}

interface ActiveReconciliationState {
  resultId: number
  result: StatementCheckResult
  fileSha256: string | null
  localFileKind: GaStatementFileKind | null
}

type StatementInputMode = "file" | "paste"
type ActiveResultSource = "sample" | "local_file" | "paste" | null

function isPdfFileName(fileName: string): boolean {
  const dotIdx = fileName.lastIndexOf(".")
  return dotIdx >= 0 && fileName.slice(dotIdx).toLowerCase() === ".pdf"
}

/**
 * Maps a local file name strictly to an allowlisted extension enum
 * (`"pdf" | "csv" | "tsv" | "xlsx" | "other"`) so local filenames, sizes, or
 * account numbers are never sent to GA4 (DOS/Give#769).
 */
export function resolveStatementCheckerFileKind(fileName: string): GaStatementFileKind {
  const trimmed = fileName.trim().toLowerCase()
  const dotIdx = trimmed.lastIndexOf(".")
  if (dotIdx < 0) return "other"
  const ext = trimmed.slice(dotIdx + 1)
  if (ext === "pdf" || ext === "csv" || ext === "tsv" || ext === "xlsx") {
    return ext
  }
  return "other"
}

function isAbortError(error: unknown): boolean {
  if (error instanceof StatementCheckerError && error.code === "ABORTED") return true
  if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") {
    return true
  }
  if (error instanceof Error && error.name === "AbortError") return true
  return false
}

function isEligibleForAiColumnMapping(error: unknown, file: File): boolean {
  if (!(error instanceof StatementCheckerError) || file.size === 0) return false
  if (error.code === "PDF_SCANNED_NO_TEXT" || error.code === "PDF_ENCRYPTED") return false
  if (error.code === "NO_HEADER_FOUND") return true
  if (error.code === "EMPTY_FILE" && error.message.startsWith("Đã nhận diện cấu trúc cột")) {
    return true
  }
  return false
}

function scrubClientPreviewCell(cell: string, maxChars = AI_PREVIEW_MAX_CELL_CHARS): string {
  return cell
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email-redacted]")
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .trim()
    .slice(0, maxChars)
}

function sanitizeClientPreviewFilename(name: string): string | undefined {
  const segments = name.split(/[/\\]+/).filter(Boolean)
  const base = segments.length > 0 ? segments[segments.length - 1] : name
  const masked = maskStatementDescription(base).masked
  const clean = scrubClientPreviewCell(masked, AI_PREVIEW_MAX_FILENAME_CHARS)
  return clean || undefined
}

function serializeBoundedAiPreviewBody(filename: string | undefined, rows: string[][]): string {
  const encoder = new TextEncoder()
  const build = (name: string | undefined, trimmedRows: string[][]) =>
    JSON.stringify({
      ...(name ? { filename: name } : {}),
      rows: trimmedRows,
    })

  let serialized = build(filename, rows)
  if (encoder.encode(serialized).byteLength <= AI_PREVIEW_MAX_BODY_BYTES) {
    return serialized
  }

  let candidateRows = rows
  for (const cap of [80, 50, 32, 20, 12, 8]) {
    candidateRows = rows.map((row) => row.map((cell) => cell.slice(0, cap)))
    serialized = build(filename, candidateRows)
    if (encoder.encode(serialized).byteLength <= AI_PREVIEW_MAX_BODY_BYTES) {
      return serialized
    }
  }

  serialized = build(undefined, candidateRows)
  if (encoder.encode(serialized).byteLength <= AI_PREVIEW_MAX_BODY_BYTES) {
    return serialized
  }

  while (candidateRows.length > 2) {
    candidateRows = candidateRows.slice(0, -1)
    serialized = build(undefined, candidateRows)
    if (encoder.encode(serialized).byteLength <= AI_PREVIEW_MAX_BODY_BYTES) {
      return serialized
    }
  }

  return serialized
}

/**
 * Extracts a compact, locally PII-scrubbed preview (header candidate rows + up to
 * 3 sample data rows, <= 15 rows, <= 16 cols) while recording each preview row's
 * exact original index in the full file grid so the AI's `headerRowIndex` maps back
 * deterministically.
 */
function buildAnonymizedAiPreview(grid: readonly (readonly string[])[]): {
  rows: string[][]
  originalRowIndices: number[]
} {
  const nonEmptyEntries = grid
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.some((cell) => cell.trim() !== ""))

  if (nonEmptyEntries.length < 2) {
    throw new StatementCheckerError(
      "EMPTY_FILE",
      "Tệp sao kê không đủ dữ liệu (cần tối thiểu 2 dòng có nội dung) để AI nhận diện cấu trúc cột."
    )
  }

  // Locate the first tabular row (>= 3 non-empty cells) to keep preamble + header + 3 sample data rows.
  const firstTabularIdx = nonEmptyEntries.findIndex(({ row }) => row.filter((cell) => cell.trim() !== "").length >= 3)
  const tableStartIdx = firstTabularIdx >= 0 ? firstTabularIdx : 0

  let selectedEntries: { row: readonly string[]; index: number }[]
  if (tableStartIdx <= AI_PREVIEW_MAX_ROWS - 1 - AI_PREVIEW_SAMPLE_DATA_ROWS) {
    const endIdx = Math.min(nonEmptyEntries.length, tableStartIdx + 1 + AI_PREVIEW_SAMPLE_DATA_ROWS)
    selectedEntries = nonEmptyEntries.slice(0, Math.min(endIdx, AI_PREVIEW_MAX_ROWS))
  } else {
    // Very long preamble (> 11 rows): keep the first 2 bank-banner rows + header + 3 sample rows.
    const banner = nonEmptyEntries.slice(0, 2)
    const tableSlice = nonEmptyEntries.slice(
      tableStartIdx,
      Math.min(nonEmptyEntries.length, tableStartIdx + 1 + AI_PREVIEW_SAMPLE_DATA_ROWS)
    )
    selectedEntries = [...banner, ...tableSlice].slice(0, AI_PREVIEW_MAX_ROWS)
  }

  if (selectedEntries.length < 2) {
    selectedEntries = nonEmptyEntries.slice(0, Math.min(nonEmptyEntries.length, 2))
  }

  const preview = extractAnonymizedPreview(
    selectedEntries.map((entry) => entry.row),
    Math.max(1, selectedEntries.length - 1)
  )

  const combinedRows = [preview.headers, ...preview.sampleRows]
    .slice(0, AI_PREVIEW_MAX_ROWS)
    .map((row) => row.slice(0, AI_PREVIEW_MAX_COLS).map((cell) => scrubClientPreviewCell(cell)))

  return {
    rows: combinedRows,
    originalRowIndices: selectedEntries.slice(0, combinedRows.length).map((entry) => entry.index),
  }
}

function SpinnerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
      focusable="false"
      className="shrink-0 animate-spin motion-reduce:animate-none"
    >
      <circle cx="12" cy="12" r="9" className="opacity-25" />
      <path d="M21 12a9 9 0 0 0-9-9" strokeLinecap="round" />
    </svg>
  )
}

/**
 * Interactive privacy-first in-browser statement checker (`/kiem-tra-sao-ke`,
 * DOS/Give#528, DOS/Give#594, DOS/Give#607, DOS/Give#608, DOS/Give#624, DOS/Give#755).
 *
 * Strict invariants:
 * - Above-the-fold dropzone-first UX: tactile dashed local file dropzone sits directly at
 *   the top (zero nested outer card, zero stacked duplicate headings, zero "Bước 1 / Bước 2"),
 *   supporting digital bank PDFs (<= 15 MB, <= 150 pages) plus CSV, TSV, and Excel (.xlsx, <= 5 MB),
 *   with 9 instant 1-tap demo sample chips integrated directly underneath in one swipeable row.
 * - Default flow makes ZERO network requests and zero server/Supabase imports.
 * - Optional, strictly opt-in AI column mapper is offered ONLY after a local column-detection
 *   error (never for scanned/encrypted PDFs) and sends ONLY a locally anonymized <= 15-row
 *   preview (<= 8 KB, never raw PDF bytes) to identify column positions; all VND reconciliation
 *   math still runs 100% locally in browser memory.
 * - Auto-identifies all 47 Vietnamese NAPAS banks + deterministic BigInt mathematical column inference.
 * - Auto-masks phone numbers, CCCD IDs, and account numbers by default (toggleable).
 * - Adheres to DESIGN.md (zero nested bordered cards, semantic tokens only, `min-h-11`, `tabular-nums`).
 */
export function StatementCheckerClient({ origin = "https://give.vn" }: { origin?: string } = {}) {
  const uid = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pasteTextareaRef = useRef<HTMLTextAreaElement>(null)
  const requestSeqRef = useRef(0)
  const resultIdRef = useRef(0)
  const unmountedRef = useRef(false)
  const lastCommittedPrintMsRef = useRef<number | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const copyShaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyRepeatToggleRef = useRef(false)

  const hydratedLoadDate = useSyncExternalStore(noSubscribe, getInitialClientDateSnapshot, getServerDateSnapshot)
  const [explicitPrintedAt, setExplicitPrintedAt] = useState<Date | null>(null)

  const [activeSampleId, setActiveSampleId] = useState<SampleBankId>("mb")
  const [inputMode, setInputMode] = useState<StatementInputMode>("file")
  const [activeResultSource, setActiveResultSource] = useState<ActiveResultSource>("sample")
  const [pasteText, setPasteText] = useState("")
  const [pasteError, setPasteError] = useState<string | null>(null)
  const [pasteDelimiterLabel, setPasteDelimiterLabel] = useState<string | null>(null)
  const [activeReconciliation, setActiveReconciliation] = useState<ActiveReconciliationState | null>(() => ({
    resultId: 0,
    result: buildDefaultMbSampleResult(),
    fileSha256: null,
    localFileKind: null,
  }))
  const result = activeReconciliation?.result ?? null
  const fileSha256 = activeReconciliation?.fileSha256 ?? null
  const localFileKind = activeReconciliation?.localFileKind ?? null
  const [copyShaStatus, setCopyShaStatus] = useState<"idle" | "copied" | "failed">("idle")
  const [zeroMemoCsv, setZeroMemoCsv] = useState(false)
  const [activeFilter, setActiveFilter] = useState<StatementFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const [maskPii, setMaskPii] = useState(true)
  const [pageIndex, setPageIndex] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [isParsing, setIsParsing] = useState(false)
  const [isReadingPdf, setIsReadingPdf] = useState(false)
  const [pdfProgress, setPdfProgress] = useState<PdfExtractionProgress | null>(null)
  const [errorState, setErrorState] = useState<CheckerErrorState | null>(null)
  const [pendingSource, setPendingSource] = useState<PendingAiSource | null>(null)
  const [isAiMapping, setIsAiMapping] = useState(false)
  const [aiErrorMessage, setAiErrorMessage] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState("")

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      initialClientLoadDate = null
      requestSeqRef.current += 1
      resultIdRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      if (copyShaTimerRef.current !== null) {
        clearTimeout(copyShaTimerRef.current)
        copyShaTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    function handleBeforePrint() {
      const nowMs = Date.now()
      if (lastCommittedPrintMsRef.current !== null && Math.abs(nowMs - lastCommittedPrintMsRef.current) < 500) {
        return
      }
      lastCommittedPrintMsRef.current = nowMs
      flushSync(() => {
        setExplicitPrintedAt(new Date(nowMs))
      })
    }
    window.addEventListener("beforeprint", handleBeforePrint)
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint)
    }
  }, [])

  function abortActiveRun() {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
  }

  const filterCounts = useMemo(
    () => (result ? countStatementRowsByFilter(result.rows) : { all: 0, matched_gv: 0, unmatched_in: 0, outbound: 0 }),
    [result]
  )
  const filteredRows = useMemo(
    () => (result ? filterStatementRows(result.rows, activeFilter, deferredSearchQuery, maskPii) : []),
    [result, activeFilter, deferredSearchQuery, maskPii]
  )

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / MAX_DISPLAY_ROWS))
  const safePageIndex = Math.min(pageIndex, totalPages - 1)
  const visibleRows = useMemo(
    () => filteredRows.slice(safePageIndex * MAX_DISPLAY_ROWS, (safePageIndex + 1) * MAX_DISPLAY_ROWS),
    [filteredRows, safePageIndex]
  )

  const safeUidToken = uid.replace(/[^a-zA-Z0-9_-]/g, "")
  const sampleGroupId = `${uid}-sample-presets`
  const fileInputId = `${uid}-file-input`
  const fileHintId = `${uid}-file-hint`
  const pasteTextareaId = `${uid}-paste-textarea`
  const pasteHintId = `${uid}-paste-hint`
  const pasteErrorId = `${uid}-paste-error`
  const aiPrivacyHintId = `${uid}-ai-privacy-hint`
  const filterGroupId = `${uid}-filter-group`
  const searchInputId = `${uid}-search-input`
  const zeroMemoCheckboxId = `${uid}-zero-memo-csv`
  const zeroMemoHintId = `infotip-${safeUidToken}-zero-memo-hint`
  const printHeadingId = `${uid}-print-report-heading`

  const activePreset = getSampleBankChipMeta(activeSampleId)
  const hasBalanceColumn = result ? result.layout.columns.balance !== null : false
  const balanceMeta = result ? balanceBadgeMeta(result) : null
  const detectionMethod = result ? resolveDetectionMethod(result.layout) : null
  const detectionSummary = result ? detectionSummaryText(result.layout) : null
  const hasActiveFilter = activeFilter !== "all" || searchQuery.trim().length > 0
  const effectivePrintedAt = explicitPrintedAt ?? hydratedLoadDate

  const isPasteResult = activeResultSource === "paste"
  const printModel = useMemo(
    () =>
      result
        ? buildReconciliationPrintModel(result, {
            sha256Hex: fileSha256,
            printedAt: effectivePrintedAt,
            fileKind: localFileKind,
            inputOrigin: isPasteResult ? "paste" : "file",
            samplePeriodLabel: result.sourceKind === "sample" ? activePreset.periodLabel : null,
          })
        : null,
    [result, fileSha256, effectivePrintedAt, localFileKind, isPasteResult, activePreset.periodLabel]
  )
  const printQrCopy = printModel ? resolvePrintVerificationQrCopy(printModel, isPasteResult) : null

  function clearCopyShaFeedback() {
    if (copyShaTimerRef.current !== null) {
      clearTimeout(copyShaTimerRef.current)
      copyShaTimerRef.current = null
    }
    setCopyShaStatus("idle")
  }

  function applySampleResult(bankId: SampleBankId, next: StatementCheckResult) {
    const nextResultId = ++resultIdRef.current
    setActiveSampleId(bankId)
    setActiveResultSource("sample")
    setPasteDelimiterLabel(null)
    setPasteError(null)
    setActiveReconciliation({
      resultId: nextResultId,
      result: next,
      fileSha256: null,
      localFileKind: null,
    })
    setExplicitPrintedAt(new Date())
    setActiveFilter("all")
    setSearchQuery("")
    setPageIndex(0)
    setIsParsing(false)
    setIsReadingPdf(false)
    setPdfProgress(null)
    setErrorState(null)
    setPendingSource(null)
    setIsAiMapping(false)
    setAiErrorMessage(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
    setAnnouncement(
      `Đã nạp sao kê mẫu ${next.layout.bankName}: ${next.summary.totalRows} giao dịch, ${next.summary.matchedGvCount} khớp mã GV.`
    )
  }

  function selectSampleBank(bankId: SampleBankId) {
    recordGaPublicEvent("statement_checker_sample", { bank_code: bankId.trim().toUpperCase() })
    const seq = ++requestSeqRef.current
    abortActiveRun()
    clearCopyShaFeedback()

    if (bankId === "mb") {
      setIsParsing(false)
      applySampleResult("mb", buildDefaultMbSampleResult())
      return
    }

    if (cachedSamplesModule) {
      setIsParsing(false)
      const preset = cachedSamplesModule.getSampleBankPreset(bankId)
      const next = analyzeStatementCsv(preset.csv, {
        sourceKind: "sample",
        sourceLabel: `Sao kê mẫu ${preset.bankName} (${preset.accountLabel})`,
        fileName: null,
      })
      applySampleResult(bankId, next)
      return
    }

    setErrorState(null)
    setIsReadingPdf(false)
    setPdfProgress(null)
    setPendingSource(null)
    setIsAiMapping(false)
    setAiErrorMessage(null)
    setIsParsing(true)
    void import("@/lib/statement-checker/samples")
      .then((mod) => {
        cachedSamplesModule = mod
        if (unmountedRef.current || requestSeqRef.current !== seq) return
        const preset = mod.getSampleBankPreset(bankId)
        const next = analyzeStatementCsv(preset.csv, {
          sourceKind: "sample",
          sourceLabel: `Sao kê mẫu ${preset.bankName} (${preset.accountLabel})`,
          fileName: null,
        })
        applySampleResult(bankId, next)
      })
      .catch(() => {
        if (unmountedRef.current || requestSeqRef.current !== seq) return
        const message = "Không thể tải bộ sao kê mẫu lúc này — hãy tải lại trang hoặc chọn tệp từ máy của bạn."
        setErrorState({ code: null, message })
        setAnnouncement(message)
      })
      .finally(() => {
        if (!unmountedRef.current && requestSeqRef.current === seq) {
          setIsParsing(false)
        }
      })
  }

  function handleCancelLocalRead() {
    requestSeqRef.current += 1
    abortActiveRun()
    setIsParsing(false)
    setIsReadingPdf(false)
    setPdfProgress(null)
    setErrorState(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
    setAnnouncement("Đã hủy thao tác đọc tệp PDF cục bộ.")
  }

  async function processLocalFile(file: File) {
    const detectedFileKind = resolveStatementCheckerFileKind(file.name)
    recordGaPublicEvent("statement_checker_file", { file_kind: detectedFileKind })
    abortActiveRun()
    const seq = ++requestSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller

    const pdfCandidate = isPdfFileName(file.name)
    setErrorState(null)
    setPendingSource(null)
    setIsAiMapping(false)
    setAiErrorMessage(null)
    setIsParsing(true)
    setIsReadingPdf(pdfCandidate)
    setPdfProgress(null)

    let extracted: LocalStatementGridResult | null = null
    try {
      extracted = await extractLocalStatementGrid(file, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (requestSeqRef.current === seq && !controller.signal.aborted) {
            setPdfProgress(progress)
          }
        },
      })

      if (requestSeqRef.current !== seq || controller.signal.aborted) return

      const next = analyzeStatementGrid(extracted.grid, {
        sourceKind: "local_file",
        sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
        fileName: file.name,
        truncatedByParser: extracted.truncatedByParser,
        pdfMeta: extracted.pdfMeta,
      })

      const nextResultId = ++resultIdRef.current
      clearCopyShaFeedback()
      setActiveResultSource("local_file")
      setPasteDelimiterLabel(null)
      setPasteError(null)
      setActiveReconciliation({
        resultId: nextResultId,
        result: next,
        fileSha256: null,
        localFileKind: detectedFileKind,
      })
      setExplicitPrintedAt(new Date())
      setActiveFilter("all")
      setSearchQuery("")
      setPageIndex(0)
      setIsParsing(false)
      setIsReadingPdf(false)
      setPdfProgress(null)
      setAnnouncement(
        `Đã đọc cục bộ tệp ${file.name} (${detectionSummaryText(next.layout)}): ${next.summary.totalRows} giao dịch, ${next.summary.matchedGvCount} khớp mã GV.`
      )

      const computedSha256 = await computeLocalFileSha256(file)
      if (!unmountedRef.current) {
        setActiveReconciliation((prev) =>
          prev && prev.resultId === nextResultId ? { ...prev, fileSha256: computedSha256 } : prev
        )
      }
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        if (requestSeqRef.current === seq) {
          setErrorState(null)
          setPendingSource(null)
          setAnnouncement("Đã hủy thao tác đọc tệp PDF cục bộ.")
        }
        return
      }
      if (requestSeqRef.current !== seq) return

      const code = error instanceof StatementCheckerError ? error.code : null
      const message =
        error instanceof StatementCheckerError
          ? error.message
          : "Không thể đọc tệp sao kê này. Vui lòng kiểm tra định dạng PDF, CSV, TSV hoặc XLSX hợp lệ."
      setErrorState({ code, message })
      if (extracted && isEligibleForAiColumnMapping(error, file)) {
        setPendingSource({ file, extracted, fileKind: detectedFileKind })
      }
      setAnnouncement(`Lỗi đọc tệp sao kê: ${message}`)
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      if (requestSeqRef.current === seq) {
        setIsParsing(false)
        setIsReadingPdf(false)
        setPdfProgress(null)
      }
    }
  }

  async function handleOptInAiColumnMap() {
    if (!pendingSource || isAiMapping) return
    const { file: targetFile, extracted: cachedExtracted, fileKind: cachedFileKind } = pendingSource
    abortActiveRun()
    const seq = ++requestSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsAiMapping(true)
    setAiErrorMessage(null)

    try {
      const extracted =
        cachedExtracted.grid.length > 0
          ? cachedExtracted
          : await extractLocalStatementGrid(targetFile, { signal: controller.signal })
      if (requestSeqRef.current !== seq || controller.signal.aborted) return

      const { rows: previewRows, originalRowIndices } = buildAnonymizedAiPreview(
        extracted.grid.slice(0, AI_PREVIEW_SCAN_ROWS)
      )
      const sanitizedFilename = sanitizeClientPreviewFilename(targetFile.name)
      const serializedBody = serializeBoundedAiPreviewBody(sanitizedFilename, previewRows)

      const response = await fetch("/api/statement-checker/ai-map-columns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: serializedBody,
      })

      if (requestSeqRef.current !== seq || controller.signal.aborted) return

      const payload = (await response.json().catch(() => null)) as {
        layout?: DetectedBankLayout
        messageVi?: string
      } | null

      if (requestSeqRef.current !== seq || controller.signal.aborted) return

      if (!response.ok || !payload?.layout) {
        const fallbackMessage =
          response.status === 429
            ? "Bạn đã dùng quá giới hạn nhận diện cột bằng AI (5 lần mỗi 15 phút). Vui lòng chờ một lát rồi thử lại hoặc xuất sao kê sang mẫu CSV/Excel chuẩn."
            : "Không thể kết nối dịch vụ AI nhận diện cột lúc này. Vui lòng thử lại sau hoặc xuất sao kê sang mẫu CSV/Excel chuẩn."
        const message = payload?.messageVi ?? fallbackMessage
        setAiErrorMessage(message)
        setAnnouncement(`Chưa thể nhận diện cột bằng AI: ${message}`)
        return
      }

      const rawHeaderIdx = payload.layout.headerRowIndex
      const mappedHeaderRowIndex = rawHeaderIdx >= 0 ? (originalRowIndices[rawHeaderIdx] ?? rawHeaderIdx) : -1

      const overrideLayout: DetectedBankLayout = {
        ...payload.layout,
        detectionMethod: "ai-override",
        headerRowIndex: mappedHeaderRowIndex,
      }

      try {
        const next = analyzeStatementGrid(extracted.grid, {
          sourceKind: "local_file",
          sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
          fileName: targetFile.name,
          truncatedByParser: extracted.truncatedByParser,
          overrideLayout,
          pdfMeta: extracted.pdfMeta,
        })
        const nextResultId = ++resultIdRef.current
        clearCopyShaFeedback()
        setActiveResultSource("local_file")
        setPasteDelimiterLabel(null)
        setPasteError(null)
        setActiveReconciliation({
          resultId: nextResultId,
          result: next,
          fileSha256: null,
          localFileKind: cachedFileKind,
        })
        setExplicitPrintedAt(new Date())
        setPendingSource(null)
        setErrorState(null)
        setAiErrorMessage(null)
        setActiveFilter("all")
        setSearchQuery("")
        setPageIndex(0)
        setIsAiMapping(false)
        setAnnouncement(
          `Đã nhận diện cột nhờ AI và đối soát cục bộ tệp ${targetFile.name}: ${next.summary.totalRows} giao dịch, ${next.summary.matchedGvCount} khớp mã GV.`
        )

        const resolvedSha = await computeLocalFileSha256(targetFile)
        if (!unmountedRef.current) {
          setActiveReconciliation((prev) =>
            prev && prev.resultId === nextResultId ? { ...prev, fileSha256: resolvedSha } : prev
          )
        }
      } catch (localError) {
        if (requestSeqRef.current !== seq || controller.signal.aborted) return
        const localDetail =
          localError instanceof StatementCheckerError
            ? localError.message
            : "Cấu trúc cột do AI đề xuất không vượt qua bước kiểm chứng toán học cục bộ."
        const message = `AI đã đề xuất vị trí cột nhưng tệp vẫn chưa vượt qua bước đối soát toán học cục bộ: ${localDetail}`
        setAiErrorMessage(message)
        setAnnouncement(message)
      }
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) return
      if (requestSeqRef.current !== seq) return
      const message =
        error instanceof StatementCheckerError
          ? error.message
          : "Không thể gửi mẫu đã ẩn danh tới dịch vụ AI lúc này. Vui lòng kiểm tra kết nối mạng và thử lại."
      setAiErrorMessage(message)
      setAnnouncement(`Lỗi gọi AI nhận diện cột: ${message}`)
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      if (requestSeqRef.current === seq) {
        setIsAiMapping(false)
      }
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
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

  function handleInputModeChange(nextValue: string) {
    if (nextValue === "file" || nextValue === "paste") {
      setInputMode(nextValue)
    }
  }

  function analyzePastedText() {
    try {
      const { result: next, delimiter } = analyzeStatementPaste(pasteText)
      const fileKind: GaStatementFileKind = delimiter === "\t" ? "tsv" : "csv"
      const delimiterName =
        delimiter === "\t" ? "TSV (dấu Tab)" : delimiter === ";" ? "CSV (chấm phẩy)" : "CSV (dấu phẩy)"

      requestSeqRef.current += 1
      abortActiveRun()
      setIsParsing(false)
      setIsReadingPdf(false)
      setPdfProgress(null)
      setErrorState(null)
      setPendingSource(null)
      setIsAiMapping(false)
      setAiErrorMessage(null)

      const nextResultId = ++resultIdRef.current
      clearCopyShaFeedback()
      setActiveResultSource("paste")
      setPasteDelimiterLabel(delimiterName)
      setActiveReconciliation({
        resultId: nextResultId,
        result: next,
        fileSha256: null,
        localFileKind: fileKind,
      })
      setExplicitPrintedAt(new Date())
      setActiveFilter("all")
      setSearchQuery("")
      setPageIndex(0)
      setPasteError(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ""
      }
      setAnnouncement(
        `Đã kiểm tra dữ liệu dán trực tiếp (${delimiterName}, ${detectionSummaryText(next.layout)}): ${next.summary.totalRows} giao dịch, ${next.summary.matchedGvCount} khớp mã GV.`
      )
    } catch (error) {
      let message =
        "Không thể nhận diện bảng giao dịch từ nội dung đã dán. Hãy sao chép cả dòng tiêu đề và các dòng giao dịch từ Excel, Google Sheets hoặc Zalo rồi thử lại."
      if (error instanceof StatementCheckerError) {
        if (error.code === "NO_HEADER_FOUND") {
          message =
            "Chưa nhận diện được các cột sao kê (ngày, số tiền, nội dung). Hãy sao chép kèm dòng tiêu đề cột từ Excel, Google Sheets hoặc Zalo (các cột cách nhau bằng Tab, dấu phẩy hoặc chấm phẩy)."
        } else {
          message = error.message
        }
      }
      setPasteError(message)
      setAnnouncement(`Lỗi kiểm tra dữ liệu đã dán: ${message}`)
      pasteTextareaRef.current?.focus()
    }
  }

  function handlePasteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    analyzePastedText()
  }

  function handlePasteEvent(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = event.clipboardData?.getData("text") ?? ""
    if (!pasted) return
    const target = event.currentTarget
    const currentValue = target.value
    const selStart = target.selectionStart ?? currentValue.length
    const selEnd = target.selectionEnd ?? currentValue.length
    const prefix = currentValue.slice(0, selStart)
    const suffix = currentValue.slice(selEnd)
    if (exceedsStatementPasteByteLimit([prefix, pasted, suffix], MAX_STATEMENT_PASTE_BYTES)) {
      event.preventDefault()
      const message =
        "Nội dung dán vượt quá giới hạn 5 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng dán ít dòng hơn hoặc tách theo tháng."
      setPasteError(message)
      setAnnouncement(`Lỗi dán dữ liệu: ${message}`)
    }
  }

  function handlePasteKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key === "Enter" &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      event.preventDefault()
      analyzePastedText()
    }
  }

  function handleClearPaste() {
    setPasteText("")
    setPasteError(null)
    if (activeResultSource === "paste") {
      resultIdRef.current += 1
      clearCopyShaFeedback()
      setActiveResultSource(null)
      setPasteDelimiterLabel(null)
      setActiveReconciliation(null)
      setActiveFilter("all")
      setSearchQuery("")
      setPageIndex(0)
      setAnnouncement("Đã xóa nội dung dán và kết quả đối soát.")
    } else {
      setAnnouncement("Đã xóa nội dung dán.")
    }
    pasteTextareaRef.current?.focus()
  }

  function handleFilterSelect(nextFilter: StatementFilter) {
    if (!result) return
    setActiveFilter(nextFilter)
    setPageIndex(0)
    const label = STATEMENT_FILTER_OPTIONS.find((opt) => opt.value === nextFilter)?.label ?? nextFilter
    const nextCount = filterStatementRows(result.rows, nextFilter, deferredSearchQuery, maskPii).length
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

  async function handleCopySha256() {
    if (!fileSha256) return
    if (copyShaTimerRef.current !== null) {
      clearTimeout(copyShaTimerRef.current)
      copyShaTimerRef.current = null
    }
    copyRepeatToggleRef.current = !copyRepeatToggleRef.current
    const repeatSuffix = copyRepeatToggleRef.current ? "\u00a0" : ""

    try {
      await navigator.clipboard.writeText(fileSha256)
      setCopyShaStatus("copied")
      setAnnouncement(`Đã sao chép mã vân tay SHA-256 của tệp sao kê.${repeatSuffix}`)
    } catch {
      setCopyShaStatus("failed")
      setAnnouncement(`Không sao chép tự động được mã SHA-256; bạn hãy bôi đen và chép trực tiếp.${repeatSuffix}`)
    }

    copyShaTimerRef.current = setTimeout(() => {
      copyShaTimerRef.current = null
      setCopyShaStatus("idle")
    }, 2000)
  }

  function handleToggleZeroMemoCsv(nextChecked: boolean) {
    setZeroMemoCsv(nextChecked)
    setAnnouncement(
      nextChecked
        ? "Đã bật chế độ ẩn toàn bộ lời nhắn tự do khi tải tệp CSV (xóa lời nhắn tự do; giữ ngày, loại giao dịch, số tiền, số dư, tài khoản đối ứng đã che và mã đối soát GV hợp lệ)."
        : "Đã tắt chế độ ẩn toàn bộ lời nhắn tự do khi tải tệp CSV (giữ lời nhắn đã che SĐT, CCCD, email và số tài khoản)."
    )
  }

  function handleExportRedactedCsv() {
    if (isParsing || !result || result.rows.length === 0) return
    const exported = buildRedactedStatementCsv(result, { zeroMemo: zeroMemoCsv })
    if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      setAnnouncement("Trình duyệt hiện tại không hỗ trợ tạo tệp tải xuống trực tiếp.")
      return
    }

    const blob = new Blob([exported.csv], { type: "text/csv;charset=utf-8;" })
    triggerBlobDownload(blob, exported.filename)

    setAnnouncement(
      zeroMemoCsv
        ? `Đã tải tệp CSV đã ẩn toàn bộ lời nhắn tự do (${exported.rowCount} giao dịch).`
        : `Đã tải tệp CSV đã ẩn thông tin cá nhân (${exported.rowCount} giao dịch).`
    )
  }

  function handlePrintReport() {
    if (isParsing || !result || result.rows.length === 0) return
    const now = new Date()
    lastCommittedPrintMsRef.current = now.getTime()
    flushSync(() => {
      setExplicitPrintedAt(now)
      setAnnouncement("Đang mở hộp thoại in biên bản đối soát A4 / Lưu PDF của trình duyệt.")
    })
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  function handleCheckerClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (!result) return
    const el = event.target as Element | null
    const trigger = typeof el?.closest === "function" ? el.closest("[data-ai-summary-trigger]") : null
    if (!trigger || trigger.hasAttribute("disabled") || trigger.getAttribute("aria-busy") === "true") return
    recordGaPublicEvent("statement_ai_summary_click", { source: result.sourceKind })
  }

  return (
    <div data-statement-checker onClickCapture={handleCheckerClickCapture} className="min-w-0 space-y-6">
      {/* Screen-reader polite status announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true" data-checker-live>
        {announcement}
      </div>

      {/* Above-the-fold input tabs (file dropzone + direct paste) + 9 bank quick-chips (zero outer card border, zero nested boxes) */}
      <div data-statement-input-card className="min-w-0 space-y-4 print:hidden">
        <ClientTabs value={inputMode} onValueChange={handleInputModeChange} className="min-w-0">
          <ClientTabsList aria-label="Chọn cách nhập sao kê">
            <ClientTabsTrigger value="file" data-input-tab="file">
              Tải tệp sao kê
            </ClientTabsTrigger>
            <ClientTabsTrigger value="paste" data-input-tab="paste">
              Dán từ Excel / Sheets / Zalo
            </ClientTabsTrigger>
          </ClientTabsList>

          <ClientTabsContent value="file" className="mt-4 space-y-4">
            <div
              data-dropzone
              data-dragging={isDragging ? "true" : "false"}
              onDragEnter={handleDragOver}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                "min-w-0 rounded-md border border-dashed p-4 transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary motion-reduce:transition-none sm:p-6",
                isDragging ? "border-primary bg-primary-soft" : "border-border bg-surface hover:border-primary"
              )}
            >
              <input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.pdf"
                aria-describedby={fileHintId}
                aria-invalid={errorState ? "true" : undefined}
                onChange={handleFileChange}
                className="sr-only"
              />

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "inline-flex size-11 shrink-0 items-center justify-center rounded transition-colors duration-150 motion-reduce:transition-none",
                      isDragging ? "bg-raised text-primary" : "bg-primary-soft text-primary"
                    )}
                  >
                    <LedgerIcon width={24} height={24} />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <p className="text-base font-semibold text-fg">
                      {isDragging
                        ? "Thả tệp sao kê vào đây để tự động nhận diện và đối soát ngay"
                        : "Kéo thả tệp sao kê PDF gốc, CSV, TSV hoặc Excel (.xlsx) vào đây"}
                    </p>
                    <p id={fileHintId} className="text-sm text-muted tabular-nums">
                      PDF gốc (≤ 15 MB · 150 trang) · CSV, TSV, XLSX (≤ 5 MB · 5.000 dòng) · 0 tải lên máy chủ
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
                  <label htmlFor={fileInputId} className="btn-primary cursor-pointer max-sm:w-full">
                    {isParsing ? (isReadingPdf ? "Đang đọc PDF..." : "Đang đọc tệp...") : "Chọn tệp từ máy"}
                  </label>

                  {result?.sourceKind === "local_file" && (
                    <Button
                      variant="ghost"
                      size="md"
                      className="max-sm:w-full"
                      onClick={() => selectSampleBank(activeSampleId)}
                    >
                      Quay lại sao kê mẫu
                    </Button>
                  )}
                </div>
              </div>

              {result?.sourceKind === "local_file" && result.fileName && (
                <p data-local-file-name className="mt-3 text-sm font-medium text-primary">
                  Đang phân tích cục bộ tệp: <strong className="font-semibold break-all">{result.fileName}</strong>
                </p>
              )}
            </div>

            {isParsing && (isReadingPdf || pdfProgress !== null) && (
              <div data-pdf-progress-panel className="space-y-3 rounded-md bg-surface p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <SpinnerIcon />
                    <div className="min-w-0">
                      <p className="font-semibold text-fg tabular-nums" data-pdf-progress-text>
                        {pdfProgress
                          ? `Đang đọc PDF cục bộ: trang ${pdfProgress.currentPage} / ${pdfProgress.totalPages}...`
                          : "Đang mở tệp PDF cục bộ..."}
                      </p>
                      <p className="text-sm text-muted">
                        Dữ liệu đang được tách bảng trực tiếp ngay trên trình duyệt của bạn (0 tải lên máy chủ).
                      </p>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    className="min-h-11 shrink-0"
                    data-pdf-cancel-btn
                    onClick={handleCancelLocalRead}
                  >
                    Hủy
                  </Button>
                </div>

                <Progress
                  value={pdfProgress ? pdfProgress.currentPage : null}
                  max={pdfProgress ? pdfProgress.totalPages : 100}
                  size="md"
                  track="border"
                  tone="primary"
                  aria-label="Tiến trình đọc sao kê PDF cục bộ"
                  getValueLabel={(val, max) => `Trang ${val} / ${max}`}
                />
              </div>
            )}

            {errorState?.code === "PDF_SCANNED_NO_TEXT" && (
              <Callout
                tone="warning"
                role="alert"
                data-pdf-scanned-callout
                title="Tệp PDF này là bản scan / ảnh chụp (không có lớp chữ kỹ thuật số)"
              >
                <p className="max-w-[68ch] text-sm text-fg">
                  Tệp PDF bạn chọn chỉ chứa hình ảnh trang in nên trình duyệt không thể đọc lớp văn bản để đối soát số
                  dư liên tục chính xác.
                </p>
                <p className="max-w-[68ch] text-sm text-fg">
                  Bạn hãy tải tệp <strong className="font-semibold text-fg">PDF sao kê gốc kỹ thuật số</strong> hoặc{" "}
                  <strong className="font-semibold text-fg">Excel (.xlsx) / CSV</strong> trực tiếp từ ứng dụng hoặc
                  Internet Banking của ngân hàng rồi thả lại vào đây.
                </p>
                <div className="pt-1">
                  <ButtonLink href="/kiem-tra" variant="secondary" size="md" className="text-primary">
                    Chụp ảnh trang (JPEG/PNG/WebP) &amp; quét AI tại /kiem-tra
                  </ButtonLink>
                </div>
              </Callout>
            )}

            {errorState?.code === "PDF_ENCRYPTED" && (
              <Callout
                tone="danger"
                role="alert"
                data-pdf-encrypted-callout
                title="Tệp PDF sao kê đang được bảo vệ bằng mật khẩu"
              >
                <p className="max-w-[68ch] text-sm text-fg">
                  Ngân hàng thường đặt mật khẩu mặc định cho tệp PDF sao kê gửi qua email (ví dụ: CCCD, ngày sinh hoặc
                  mã khách hàng). Vì Give xử lý 100% cục bộ và không gửi tệp lên máy chủ, công cụ không tự mở khóa mật
                  khẩu.
                </p>
                <p className="max-w-[68ch] text-sm text-fg">
                  Hãy mở tệp PDF trên thiết bị cá nhân rồi lưu hoặc in lại thành bản{" "}
                  <strong className="font-semibold text-fg">PDF không mật khẩu</strong>, hoặc xuất bản{" "}
                  <strong className="font-semibold text-fg">PDF không khóa / Excel (.xlsx) / CSV</strong> từ ứng dụng
                  ngân hàng rồi thử lại.
                </p>
              </Callout>
            )}

            {errorState &&
              errorState.code !== null &&
              errorState.code !== "PDF_SCANNED_NO_TEXT" &&
              errorState.code !== "PDF_ENCRYPTED" && (
                <Callout tone="danger" role="alert" data-checker-error title="Không thể đọc tệp sao kê">
                  <p className="text-sm text-fg">{errorState.message}</p>
                </Callout>
              )}

            {pendingSource && errorState?.code !== "PDF_SCANNED_NO_TEXT" && errorState?.code !== "PDF_ENCRYPTED" && (
              <div data-ai-mapper-panel className="space-y-3 rounded-md bg-surface p-4">
                <div className="flex items-start gap-2">
                  <SparkIcon width={18} height={18} className="mt-0.5 shrink-0 text-primary" />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-fg">
                        Tệp có tên cột lạ? Nhờ Trợ lý AI Give nhận diện vị trí cột (tùy chọn)
                      </p>
                      <InfoTip
                        id={aiPrivacyHintId}
                        variant="help"
                        label="Chi tiết dữ liệu ẩn danh gửi cho Trợ lý AI Give khi nhận diện cột"
                      >
                        Chỉ gửi tiêu đề và tối đa 3 dòng mẫu đã ẩn SĐT, CCCD, số tài khoản (tối đa 15 dòng, ≤ 8 KB —
                        tuyệt đối không tải lên tệp PDF/Excel/CSV gốc) tới Trợ lý AI Give. Toàn bộ phép toán đối soát số
                        dư VND và lọc mã GV vẫn chạy 100% cục bộ trên trình duyệt.
                      </InfoTip>
                    </div>
                    <p className="max-w-[68ch] text-sm text-muted">
                      Chỉ gửi 3 dòng mẫu đã ẩn thông tin cá nhân (≤ 8 KB); phép toán đối soát số dư vẫn chạy 100% cục
                      bộ.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="secondary"
                    size="md"
                    data-ai-map-trigger
                    aria-describedby={aiPrivacyHintId}
                    aria-busy={isAiMapping || undefined}
                    disabled={isAiMapping || isParsing}
                    onClick={() => void handleOptInAiColumnMap()}
                  >
                    {isAiMapping ? (
                      <>
                        <SpinnerIcon />
                        <span>Đang nhờ AI nhận diện cấu trúc cột...</span>
                      </>
                    ) : (
                      <>
                        <SparkIcon width={18} height={18} />
                        <span>Nhờ AI nhận diện cột (chỉ gửi 3 dòng đầu đã ẩn danh)</span>
                      </>
                    )}
                  </Button>
                </div>

                {aiErrorMessage && (
                  <Callout tone="warning" role="alert" data-ai-mapper-error title="Chưa thể nhận diện cột bằng AI">
                    <p className="text-sm text-fg">{aiErrorMessage}</p>
                  </Callout>
                )}
              </div>
            )}
          </ClientTabsContent>

          <ClientTabsContent value="paste" className="mt-4 space-y-4">
            <form
              data-paste-panel
              onSubmit={handlePasteSubmit}
              noValidate
              className="min-w-0 space-y-3 rounded-md border border-dashed border-border bg-surface p-4 sm:p-6"
            >
              <div className="min-w-0 space-y-1">
                <label htmlFor={pasteTextareaId} className="block text-base font-semibold text-fg">
                  Dán trực tiếp các dòng sao kê từ Excel, Google Sheets hoặc Zalo
                </label>
                <p id={pasteHintId} className="text-sm text-muted tabular-nums">
                  Tự nhận diện cột cách nhau bằng Tab, dấu phẩy (,) hoặc chấm phẩy (;). Tối đa 5 MB, 5.000 dòng. Xử lý
                  100% trên trình duyệt, 0 tải lên máy chủ.
                </p>
              </div>

              <Textarea
                ref={pasteTextareaRef}
                id={pasteTextareaId}
                data-paste-textarea
                rows={6}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={pasteText}
                aria-invalid={pasteError ? "true" : "false"}
                aria-describedby={pasteError ? `${pasteHintId} ${pasteErrorId}` : pasteHintId}
                onChange={(event) => {
                  setPasteText(event.target.value)
                  if (pasteError) setPasteError(null)
                }}
                onPaste={handlePasteEvent}
                onKeyDown={handlePasteKeyDown}
                placeholder={
                  "Ngày giao dịch\tPhát sinh nợ\tPhát sinh có\tSố dư\tNội dung\n01/11/2026\t0\t500.000\t5.500.000\tUNG HO NUOC SACH"
                }
                className="[field-sizing:fixed] max-h-72 min-h-36 overflow-x-auto bg-bg whitespace-pre"
              />

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <Button type="submit" variant="primary" size="md" data-paste-submit className="min-h-11 max-sm:w-full">
                  Kiểm tra dữ liệu đã dán
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  data-paste-clear
                  disabled={pasteText.length === 0 && !pasteError && activeResultSource !== "paste"}
                  onClick={handleClearPaste}
                  className="min-h-11 max-sm:w-full"
                >
                  Xóa nội dung
                </Button>

                {result?.sourceKind === "local_file" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    className="min-h-11 max-sm:w-full"
                    onClick={() => selectSampleBank(activeSampleId)}
                  >
                    Quay lại sao kê mẫu
                  </Button>
                )}

                <span className="text-sm text-muted sm:ml-auto">
                  Nhấn Ctrl+Enter (hoặc Cmd+Enter) để kiểm tra nhanh
                </span>
              </div>

              {activeResultSource === "paste" && pasteDelimiterLabel && (
                <p data-paste-active-note className="text-sm font-medium text-primary">
                  Đang phân tích cục bộ dữ liệu dán trực tiếp ({pasteDelimiterLabel}).
                </p>
              )}
            </form>

            {pasteError && (
              <Callout
                tone="danger"
                role="alert"
                id={pasteErrorId}
                data-paste-error
                title="Không thể kiểm tra dữ liệu đã dán"
              >
                <p className="text-sm text-fg">{pasteError}</p>
              </Callout>
            )}
          </ClientTabsContent>
        </ClientTabs>

        {errorState && errorState.code === null && (
          <Callout tone="danger" role="alert" data-checker-error title="Không thể tải dữ liệu sao kê">
            <p className="text-sm text-fg">{errorState.message}</p>
          </Callout>
        )}

        {/* Integrated 9 instant 1-tap NAPAS bank sample quick-chips */}
        <div className="space-y-2" data-sample-strip>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p id={sampleGroupId} className="text-sm font-medium text-muted">
              Thử ngay sao kê mẫu 1 chạm (9 ngân hàng):
            </p>
            {result?.sourceKind === "sample" && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <span>
                  Mẫu <strong className="font-semibold text-fg">{activePreset.bankName}</strong> · TK giả lập{" "}
                  <span className="font-semibold text-fg tabular-nums">{activePreset.accountLabel}</span> ·{" "}
                  <span className="tabular-nums">{activePreset.periodLabel}</span>
                </span>
                <InfoTip label="Mô tả chi tiết bộ sao kê mẫu đang xem">{activePreset.description}</InfoTip>
              </div>
            )}
          </div>

          <ScrollRow ringRoom fadeClassName="" wrapClassName="-my-1" className="gap-2 py-1">
            <div role="group" aria-labelledby={sampleGroupId} className="flex items-center gap-2">
              {STATEMENT_SAMPLE_CHIPS.map((preset) => {
                const isSelected = result?.sourceKind === "sample" && activeSampleId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    data-sample-bank={preset.id}
                    onMouseEnter={preloadSampleBankPresets}
                    onFocus={preloadSampleBankPresets}
                    onClick={() => selectSampleBank(preset.id)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded px-3 py-2 text-sm whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none",
                      isSelected
                        ? "bg-primary-soft font-semibold text-primary"
                        : "bg-surface font-medium text-fg hover:bg-border"
                    )}
                  >
                    {isSelected && <CheckIcon width={16} height={16} />}
                    <span>{preset.shortLabel}</span>
                  </button>
                )
              })}
            </div>
          </ScrollRow>
        </div>
      </div>

      {/* Reconciliation results workspace (hidden completely after clearing pasted content) */}
      {result && balanceMeta && detectionMethod && detectionSummary ? (
        <>
          {/* Reconciliation KPI Summary Card */}
          <Card data-statement-kpi-card className="print:hidden">
            <CardHeader>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {result.sourceKind === "sample" ? (
                  <Badge tone="warning" wrap data-source-badge="sample">
                    Dữ liệu mẫu minh họa
                  </Badge>
                ) : (
                  <Badge tone="brand" wrap data-source-badge="local_file" icon={<LockIcon width={14} height={14} />}>
                    {activeResultSource === "paste"
                      ? "Dữ liệu dán trực tiếp (chỉ xử lý cục bộ)"
                      : "Tệp từ máy của bạn (chỉ xử lý cục bộ)"}
                  </Badge>
                )}

                <Badge
                  tone="info"
                  wrap
                  data-detected-bank={result.layout.bankId}
                  icon={<BankIcon width={14} height={14} />}
                >
                  {result.layout.bankId === "generic"
                    ? "Chưa xác định ngân hàng"
                    : `Nhận diện: ${result.layout.bankName}`}
                </Badge>

                {result.pdfMeta && (
                  <Badge tone="info" wrap data-pdf-meta-badge icon={<LedgerIcon width={14} height={14} />}>
                    <span className="tabular-nums">
                      {result.pdfMeta.processedPages < result.pdfMeta.totalPages
                        ? `PDF · ${result.pdfMeta.processedPages}/${result.pdfMeta.totalPages} trang · xử lý cục bộ`
                        : `PDF · ${result.pdfMeta.processedPages} trang · xử lý cục bộ`}
                    </span>
                  </Badge>
                )}

                {detectionMethod === "ai-override" && (
                  <Badge tone="info" wrap data-ai-override-badge icon={<SparkIcon width={14} height={14} />}>
                    AI hỗ trợ nhận diện cột · Toán học đối soát chạy cục bộ
                  </Badge>
                )}

                <Badge
                  tone={balanceMeta.tone}
                  wrap
                  data-balance-status={result.summary.balanceStatus}
                  className="tabular-nums"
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

              <CardTitle as="h2">Kết quả đối soát sao kê</CardTitle>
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
                <div className="flex items-center gap-2 text-sm text-muted" data-pii-summary>
                  <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
                  <span className="min-w-0 tabular-nums">
                    Tự ẩn <strong className="font-semibold text-fg">{result.summary.piiRedactedItemsCount}</strong> mục
                    SĐT/CCCD/STK trên{" "}
                    <strong className="font-semibold text-fg">{result.summary.piiRedactedRowsCount}</strong> giao dịch.
                  </span>
                  <InfoTip label="Chi tiết bảo vệ dữ liệu cá nhân theo Nghị định 13/2023" className="shrink-0">
                    Tự động nhận diện SĐT, CCCD và số tài khoản đối ứng để che ẩn khi công khai sao kê theo Nghị định
                    13/2023/NĐ-CP. Bạn có thể bật hoặc tắt hiển thị nguyên văn ngay trên thiết bị của mình.
                  </InfoTip>
                </div>
              )}

              {result.summary.balanceStatus === "discrepancy" && (
                <Callout
                  tone="warning"
                  title="Phát hiện sai lệch chuỗi số dư liên tục"
                  data-balance-discrepancy-callout
                >
                  <p className="text-sm text-fg tabular-nums">
                    Phát hiện {result.summary.balanceDiscrepancies.length} vị trí số dư sau giao dịch không khớp với số
                    dư liền kề cộng/trừ phát sinh (ví dụ dòng #{result.summary.balanceDiscrepancies[0]?.rowNumber}:
                    chênh {formatVnd(Math.abs(result.summary.balanceDiscrepancies[0]?.deltaVnd ?? 0))}). Có thể tệp bị
                    thiếu dòng hoặc bị chỉnh sửa thủ công.
                  </p>
                </Callout>
              )}

              {result.pdfMeta?.truncatedByPages && (
                <Callout
                  tone="info"
                  title={`Giới hạn ${MAX_PDF_PAGES} trang PDF trên trình duyệt`}
                  data-pdf-truncated-callout
                >
                  <p className="text-sm text-fg tabular-nums">
                    Tệp PDF này có tổng cộng {result.pdfMeta.totalPages} trang, nên trình duyệt chỉ đọc{" "}
                    {result.pdfMeta.processedPages} trang đầu tiên (tối đa {MAX_PDF_PAGES} trang) để giữ bộ nhớ nhanh và
                    an toàn. Nếu cần đối soát trọn năm, bạn có thể tách tệp PDF theo tháng/quý hoặc xuất sao kê CSV /
                    Excel (.xlsx) từ ngân hàng.
                  </p>
                </Callout>
              )}

              {result.summary.truncated &&
                (!result.pdfMeta?.truncatedByPages || result.summary.totalRows >= MAX_PARSED_ROWS) && (
                  <Callout tone="info" title="Giới hạn 5.000 dòng trên trình duyệt" data-truncated-callout>
                    <p className="text-sm text-fg tabular-nums">
                      Tệp sao kê dài hơn 5.000 giao dịch nên trình duyệt chỉ đọc 5.000 dòng đầu tiên để giữ tốc độ mượt
                      mà.
                    </p>
                  </Callout>
                )}

              {result.sourceKind === "local_file" && fileSha256 && (
                <div
                  data-file-sha256-row
                  className="flex flex-col gap-3 rounded-md bg-surface p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-muted">
                      <LockIcon width={16} height={16} className="shrink-0 text-primary" />
                      <span>Mã vân tay tệp gốc (SHA-256 cục bộ)</span>
                      <InfoTip label="Ý nghĩa mã vân tay tệp gốc SHA-256 khi đối chiếu sao kê">
                        {SHA256_INFOTIP_COPY}
                      </InfoTip>
                    </div>
                    <p data-file-sha256-value className="min-w-0 text-fg">
                      <MachineId className="text-fg">{fileSha256}</MachineId>
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-copy-sha256
                    onClick={() => void handleCopySha256()}
                    className="min-h-11 shrink-0 max-sm:w-full"
                  >
                    {copyShaStatus === "copied" ? (
                      <>
                        <CheckIcon width={16} height={16} className="text-primary" />
                        <span>Đã sao chép</span>
                      </>
                    ) : copyShaStatus === "failed" ? (
                      <span>Không chép được</span>
                    ) : (
                      <span>Sao chép mã băm</span>
                    )}
                  </Button>
                </div>
              )}

              <div data-statement-export-actions className="space-y-3 border-t border-border pt-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      data-export-redacted-csv
                      disabled={isParsing || result.rows.length === 0}
                      onClick={handleExportRedactedCsv}
                      className="max-sm:w-full"
                    >
                      <DownloadIcon width={18} height={18} />
                      <span>Tải CSV đã ẩn thông tin cá nhân</span>
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      data-print-reconciliation-report
                      disabled={isParsing || result.rows.length === 0}
                      onClick={handlePrintReport}
                      className="max-sm:w-full"
                    >
                      <PrinterIcon width={18} height={18} />
                      <span>In biên bản A4 / PDF</span>
                    </Button>

                    <StatementAuditCardExportButton
                      result={result}
                      sha256Hex={fileSha256}
                      disabled={isParsing || result.rows.length === 0}
                      className="max-sm:w-full"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 text-sm text-muted">
                    <span>Xuất cục bộ chuẩn Nghị định 13 &amp; 93</span>
                    <InfoTip
                      variant="help"
                      label="Quy tắc ẩn thông tin cá nhân Nghị định 13 khi tải CSV và in biên bản A4"
                    >
                      Tệp CSV tải xuống luôn tự động che SĐT, CCCD, email, số tài khoản đối ứng, tên tệp gốc và vô hiệu
                      hóa công thức Excel (=, +, -, @) — ngay cả khi bạn đang tạm bật xem nguyên văn trên màn hình. Bản
                      in A4 / Lưu PDF tạo biên bản đối soát kèm mã băm SHA-256 và mã QR kiểm chứng độc lập.
                    </InfoTip>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex min-h-11 items-center gap-2.5">
                    <Checkbox
                      id={zeroMemoCheckboxId}
                      data-zero-memo-csv-toggle
                      checked={zeroMemoCsv}
                      aria-describedby={zeroMemoHintId}
                      onCheckedChange={(checked) => handleToggleZeroMemoCsv(checked === true)}
                    />
                    <label
                      htmlFor={zeroMemoCheckboxId}
                      data-zero-memo-csv-label
                      className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-fg select-none"
                    >
                      Ẩn toàn bộ lời nhắn tự do (giữ ngày, loại GD, số tiền, số dư, TK đã che &amp; mã GV)
                    </label>
                  </div>
                  <InfoTip
                    id={zeroMemoHintId}
                    variant="help"
                    label="Giải thích chế độ ẩn toàn bộ lời nhắn tự do trong tệp CSV tải xuống"
                  >
                    Khi bật tùy chọn này, tệp CSV tải xuống xóa toàn bộ lời nhắn tự do từ ngân hàng (kể cả họ tên viết
                    dính liền trong lời nhắn), thay bằng nhãn chuẩn “[Đã ẩn lời nhắn — Mã đối soát: GV...]” hoặc “[Đã ẩn
                    lời nhắn tự do]”; vẫn giữ nguyên ngày giao dịch, loại thu/chi, số tiền, số dư sau GD, tài khoản đối
                    ứng đã che và mã đối soát GV hợp lệ.
                  </InfoTip>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 1-click Zero-PII AI Statement Summary Card */}
          <StatementAiSummaryCard request={buildLocalCheckerAiSummaryInput(result)} headingLevel="h2" />

          {/* 1-click Public Statement Audit Announcement Kit (DOS/Give#1526) */}
          <StatementAuditShareKit result={result} sha256Hex={fileSha256} origin={origin} />

          {/* Filter bar + Privacy Masking Toggle + Search */}
          <div role="search" aria-label="Lọc và tìm kiếm giao dịch sao kê" className="space-y-4 print:hidden">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0 space-y-2">
                <p id={filterGroupId} className="label mb-0">
                  Lọc giao dịch sao kê
                </p>
                <ScrollRow ringRoom fadeClassName="" wrapClassName="-my-1" className="gap-2 py-1">
                  <div role="group" aria-labelledby={filterGroupId} className="flex items-center gap-2">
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
                            "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded px-3 py-2 text-sm font-semibold whitespace-nowrap tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                            active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                          )}
                        >
                          {item.label} ({filterCounts[item.value]})
                        </button>
                      )
                    })}
                  </div>
                </ScrollRow>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <button
                  type="button"
                  aria-pressed={maskPii}
                  data-pii-toggle
                  onClick={handleToggleMaskPii}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded px-3 py-2 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none",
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
          <Card className="p-0 sm:p-0 print:hidden" data-statement-ledger-card>
            {visibleRows.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-12 text-center">
                <LedgerIcon width={40} height={40} className="text-muted" />
                <h3 className="mt-4 text-h3 text-fg">Không có giao dịch nào khớp bộ lọc</h3>
                <p className="mt-2 max-w-[46ch] text-sm text-muted">
                  Thử xóa từ khóa tìm kiếm hoặc chọn lại mục “Tất cả” để xem toàn bộ giao dịch trong tệp sao kê hiện
                  tại.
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
              <Table
                regionLabel={
                  result.layout.bankId === "generic"
                    ? "Bảng giao dịch sao kê"
                    : `Bảng giao dịch sao kê ${result.layout.bankName}`
                }
                scrollHint
              >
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
                            <p className="mt-1 text-sm font-medium text-primary tabular-nums" data-row-pii-note>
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
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted tabular-nums print:hidden">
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

          {/* Single contextual share bar below the reconciled results workspace (DOS/Give#731, DOS/Give#755) */}
          <div
            data-statement-result-share
            className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between print:hidden"
          >
            <p className="max-w-[68ch] text-sm text-muted">
              Chia sẻ tóm tắt kết quả đối soát (chỉ gồm tên ngân hàng, số giao dịch và trạng thái khớp số dư — 0 thông
              tin cá nhân):
            </p>
            <ShareButtons
              path="/kiem-tra-sao-ke"
              title={
                result.layout.bankId === "generic"
                  ? "Kết quả đối soát sao kê trên Give"
                  : `Kết quả đối soát sao kê ${result.layout.bankName} trên Give`
              }
              origin={origin}
              shareText={buildStatementCheckerShareSummary(result)}
              surface="statement_checker"
            />
          </div>

          {/* Monochrome-friendly Decree 93/2021 & Decree 13/2023 A4 Reconciliation Certificate (DOS/Give#797) */}
          {printModel && printQrCopy && (
            <div
              role="region"
              aria-labelledby={printHeadingId}
              data-statement-print-report
              className="decree93-report-root hidden space-y-6 text-fg print:block"
            >
              <div className="border-b border-border pb-4 print:break-inside-avoid">
                <p className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-primary uppercase">
                  <ShieldIcon width={16} height={16} className="shrink-0" />
                  <span>GIVE.VN · BIÊN BẢN ĐỐI SOÁT CỤC BỘ (NĐ 93/2021/NĐ-CP &amp; NĐ 13/2023/NĐ-CP)</span>
                </p>
                <h2 id={printHeadingId} data-print-report-title className="mt-1 text-h2 text-fg">
                  {printModel.reportTitle}
                </h2>

                <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 print:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="inline text-muted">Ngân hàng nhận diện: </dt>
                    <dd data-print-bank className="inline font-semibold break-words text-fg tabular-nums">
                      {printModel.bankDisplay}
                    </dd>
                    <span className="text-muted"> ({printModel.detectionMethodLabel})</span>
                  </div>

                  <div className="min-w-0 tabular-nums">
                    <dt className="inline text-muted">Kỳ ngày giao dịch: </dt>
                    <dd data-print-period className="inline font-semibold text-fg">
                      {printModel.periodLabel}
                    </dd>
                  </div>

                  <div className="min-w-0">
                    <dt className="inline text-muted">Nguồn dữ liệu: </dt>
                    <dd data-print-source className="inline font-semibold break-words text-fg">
                      {printModel.sourceSummaryLabel}
                    </dd>
                  </div>

                  <div className="min-w-0 tabular-nums">
                    <dt className="inline text-muted">Thời điểm lập biên bản: </dt>
                    <dd data-print-timestamp className="inline font-semibold text-fg">
                      {printModel.printedAtIso ? (
                        <time dateTime={printModel.printedAtIso}>{printModel.printedAtText} (GMT+7)</time>
                      ) : (
                        printModel.printedAtText
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-3 print:break-inside-avoid">
                <h3 className="text-h3 text-fg">1. Tổng hợp số liệu thu/chi &amp; đối chiếu mã GV</h3>
                <dl className="grid gap-3 sm:grid-cols-2 print:grid-cols-4">
                  <div className="min-w-0 rounded-md border border-border bg-surface p-3">
                    <dt className="text-xs font-medium text-muted">Tổng giao dịch đã quét</dt>
                    <dd data-print-total-rows className="mt-1 text-base font-bold text-fg tabular-nums">
                      {printModel.totalRows} giao dịch
                    </dd>
                    <p className="mt-0.5 text-xs text-muted tabular-nums">
                      {printModel.inboundCount} khoản thu · {printModel.outboundCount} khoản chi
                    </p>
                  </div>

                  <div className="min-w-0 rounded-md border border-border bg-surface p-3">
                    <dt className="text-xs font-medium text-muted">Tổng tiền vào</dt>
                    <dd data-print-total-in className="mt-1 text-base font-bold text-fg tabular-nums">
                      {formatVnd(printModel.totalInboundVnd)}
                    </dd>
                    <p className="mt-0.5 text-xs text-muted tabular-nums">
                      Chưa có mã GV: {printModel.unmatchedInboundCount} GD ({formatVnd(printModel.unmatchedInboundVnd)})
                    </p>
                  </div>

                  <div className="min-w-0 rounded-md border border-border bg-surface p-3">
                    <dt className="text-xs font-medium text-muted">Khớp mã đối chiếu GV</dt>
                    <dd data-print-matched-gv className="mt-1 text-base font-bold text-fg tabular-nums">
                      {printModel.matchedGvCount} giao dịch
                    </dd>
                    <p className="mt-0.5 text-xs text-muted tabular-nums">
                      Tổng khớp: {formatVnd(printModel.matchedGvVnd)}
                    </p>
                  </div>

                  <div className="min-w-0 rounded-md border border-border bg-surface p-3">
                    <dt className="text-xs font-medium text-muted">Tổng tiền ra / Giải ngân</dt>
                    <dd data-print-total-out className="mt-1 text-base font-bold text-fg tabular-nums">
                      {formatVnd(printModel.totalOutboundVnd)}
                    </dd>
                    <p className="mt-0.5 text-xs text-muted tabular-nums">{printModel.outboundCount} giao dịch chi</p>
                  </div>
                </dl>
              </div>

              <div className="space-y-3">
                <h3 className="text-h3 text-fg">2. Kiểm chứng chuỗi số dư liên tục chính xác tuyệt đối</h3>
                <div
                  data-print-balance-verdict={printModel.balanceStatus}
                  className="rounded-md border border-border bg-surface p-3 print:break-inside-avoid"
                >
                  <p className="font-semibold text-fg">{printModel.balanceVerdictLabel}</p>
                  <p className="mt-1 text-sm text-muted tabular-nums">{printModel.balanceVerdictDetail}</p>
                </div>

                {printModel.discrepancies.length > 0 && (
                  <div className="space-y-2">
                    <div className="overflow-x-auto rounded-md border border-border print:overflow-visible">
                      <table data-print-discrepancy-table className="w-full border-collapse text-sm tabular-nums">
                        <thead>
                          <tr className="border-b border-border bg-surface text-left">
                            <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap text-fg">
                              Dòng #
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap text-fg">
                              Ngày GD
                            </th>
                            <th scope="col" className="px-3 py-2 text-right font-semibold whitespace-nowrap text-fg">
                              Số dư kỳ vọng (VND)
                            </th>
                            <th scope="col" className="px-3 py-2 text-right font-semibold whitespace-nowrap text-fg">
                              Số dư thực tế (VND)
                            </th>
                            <th scope="col" className="px-3 py-2 text-right font-semibold whitespace-nowrap text-fg">
                              Chênh lệch (VND)
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {printModel.discrepancies.map((item) => (
                            <tr
                              key={item.rowNumber}
                              data-print-discrepancy-row={item.rowNumber}
                              className="border-b border-border last:border-b-0"
                            >
                              <td className="px-3 py-2 whitespace-nowrap text-fg">#{item.rowNumber}</td>
                              <td className="px-3 py-2 whitespace-nowrap text-fg">{item.dateText}</td>
                              <td className="px-3 py-2 text-right whitespace-nowrap text-fg">
                                {formatVnd(item.expectedVnd)}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap text-fg">
                                {formatVnd(item.actualVnd)}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold whitespace-nowrap text-danger">
                                {item.deltaVnd >= 0 ? "+" : "−"}
                                {formatVnd(Math.abs(item.deltaVnd))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {printModel.omittedDiscrepancyCount > 0 && (
                      <p data-print-discrepancy-omitted className="text-sm text-muted tabular-nums">
                        Đã hiển thị {printModel.discrepancies.length} vị trí lệch đầu tiên; còn{" "}
                        {printModel.omittedDiscrepancyCount} vị trí lệch khác trên tổng{" "}
                        {printModel.totalDiscrepancyCount} vị trí (tải tệp CSV đã ẩn thông tin cá nhân để tra cứu đầy
                        đủ).
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-3 print:break-inside-avoid">
                <h3 className="text-h3 text-fg">
                  3. Mã vân tay tệp gốc SHA-256 &amp; Bảo vệ dữ liệu cá nhân (NĐ 13/2023)
                </h3>
                <dl className="space-y-2 rounded-md border border-border bg-surface p-3 text-sm">
                  <div>
                    <dt className="font-medium text-muted">Mã băm SHA-256 tệp sao kê gốc:</dt>
                    <dd data-print-sha256 className="mt-0.5 text-fg">
                      {printModel.sha256Hex ? (
                        <MachineId className="text-fg">{printModel.sha256Hex}</MachineId>
                      ) : (
                        <span className="text-muted">{printModel.sha256Display}</span>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="font-medium text-muted">Tuân thủ Nghị định 13/2023/NĐ-CP:</dt>
                    <dd data-print-pii-summary className="mt-0.5 text-fg tabular-nums">
                      {printModel.piiSummaryText}
                    </dd>
                  </div>

                  {printModel.truncationNotes.length > 0 && (
                    <div>
                      <dt className="font-medium text-muted">Phạm vi đọc trên trình duyệt:</dt>
                      <dd data-print-truncation-notes className="mt-0.5 text-fg tabular-nums">
                        {printModel.truncationNotes.join(" ")}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {printModel.verificationQr && (
                <VerificationQrCard
                  campaignTitle={
                    result.layout.bankId === "generic"
                      ? "Công cụ kiểm tra sao kê độc lập"
                      : `Công cụ kiểm tra sao kê độc lập (${printModel.bankName})`
                  }
                  statementQr={printModel.verificationQr}
                  generatedAtText={printModel.printedAtText}
                  generatedAtIso={printModel.printedAtIso}
                  heading="Mã QR tự kiểm chứng độc lập trên trình duyệt"
                  description={printQrCopy.description}
                  timestampLabel="Thời điểm in"
                  statementQrMeta={{
                    title: "Công cụ kiểm tra sao kê độc lập (give.vn/kiem-tra-sao-ke)",
                    subtitle: printQrCopy.subtitle,
                    ariaLabel: "Mã QR mở công cụ kiểm tra sao kê độc lập tại give.vn/kiem-tra-sao-ke",
                  }}
                  noteText={printQrCopy.noteText}
                />
              )}

              <div data-print-signatures className="space-y-3 border-t border-border pt-4 print:break-inside-avoid">
                <h3 className="text-h3 text-fg">Xác nhận của đơn vị / nhóm lập biên bản</h3>
                <div className="grid gap-6 pt-2 text-sm sm:grid-cols-2 print:grid-cols-2">
                  <div className="space-y-12 rounded-md border border-dashed border-border p-4 text-center">
                    <p className="font-semibold text-fg">Người thực hiện đối soát</p>
                    <p className="text-xs text-muted">(Ký, ghi rõ họ tên)</p>
                  </div>
                  <div className="space-y-12 rounded-md border border-dashed border-border p-4 text-center">
                    <p className="font-semibold text-fg">Đại diện nhóm / tổ chức xác nhận</p>
                    <p className="text-xs text-muted">(Ký, đóng dấu nếu có)</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <Card data-statement-cleared-state className="print:hidden">
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <LedgerIcon width={36} height={36} className="text-muted" />
            <h2 className="mt-3 text-h3 text-fg">Chưa có kết quả đối soát</h2>
            <p className="mt-2 max-w-[52ch] text-sm text-muted">
              Nội dung dán và kết quả trước đó đã được xóa. Hãy dán dữ liệu sao kê mới, tải tệp từ máy hoặc chọn một sao
              kê mẫu ở trên để bắt đầu kiểm tra lại.
            </p>
          </div>
        </Card>
      )}
    </div>
  )
}
