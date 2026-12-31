import { resolveCanvasSansFont, wrapCanvasLines } from "@/lib/canvas-cards"
import { csvFilenameSlug } from "@/lib/csv"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import {
  normalizeStatementAuditSha256Short,
  scrubStatementAuditBankLabel,
  STATEMENT_AUDIT_TOOL_PATH,
} from "./share-kit"
import { MAX_PARSED_ROWS, type StatementCheckResult } from "./types"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/kiem-tra-sao-ke` 1080x1080 PNG Public Statement Audit Proof Card
 * ("Báo cáo kiểm tra sao kê", Give v115C, DOS/Give#1548).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Strict Decree 13/2023/ND-CP zero-PII & zero-`GV...` gate: renders ONLY
 *   masked bank label, row count, inflow/outflow aggregates, neutral
 *   non-accusatory balance continuity status, optional validated first-12-hex
 *   local SHA-256 fingerprint, honest sample/AI-override/truncation/skipped-row
 *   caveats, and `give.vn/kiem-tra-sao-ke` footer.
 * - NEVER emits account numbers, donor/counterparty names, raw descriptions,
 *   local filenames, bank BINs, or `GV...` reference codes.
 * - Fail-closed verification: every drawn string and exported `.png` filename
 *   must satisfy `detectTextPiiKinds(text).length === 0 && !containsGvCode(text)`
 *   and contain zero U+2014 em-dashes (owner ban 2026-12-29).
 * - Strict `#1208` legal/tax neutrality and non-accusatory balance wording.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, Be Vietnam
 *   Pro typography via `resolveCanvasSansFont()`, and monospace SHA-256 prefix.
 */

export const STATEMENT_AUDIT_CARD_SIZE = 1080 as const
export const STATEMENT_AUDIT_CARD_EYEBROW = "BÁO CÁO KIỂM TRA SAO KÊ"
export const STATEMENT_AUDIT_CARD_FOOTER_URL = `give.vn${STATEMENT_AUDIT_TOOL_PATH}`
export const STATEMENT_AUDIT_CARD_FOOTER_LINE = `${STATEMENT_AUDIT_CARD_FOOTER_URL} · Kiểm tra sao kê miễn phí`
export const STATEMENT_AUDIT_CARD_FOOTER_SUBLINE = "100% tạo cục bộ trên trình duyệt · Give không giữ tiền"
export const STATEMENT_AUDIT_CARD_NEUTRAL_NOTE =
  "Chỉ gồm số liệu tổng hợp (ẩn thông tin cá nhân theo Nghị định 13/2023). Kết quả mang tính tham khảo đối chiếu, không thay thế xác nhận của ngân hàng."

const MAX_SAFE_COUNT = 1_000_000_000
const MAX_SAFE_VND = Number.MAX_SAFE_INTEGER
const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"

/** DESIGN.md semantic light palette for crisp Zalo / Facebook 1080x1080 export cards. */
const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
  warning: "#B54708",
  warningSoft: "#FFFAEB",
} as const

export type StatementAuditCardTone = "brand" | "warning" | "neutral"

export interface BuildStatementAuditCardOptions {
  /** Optional 64-char hex SHA-256 digest of local file bytes (ignored for samples or invalid strings). */
  readonly sha256Hex?: string | null
}

export interface StatementAuditCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly highlight: boolean
}

export interface StatementAuditCardModel {
  readonly width: typeof STATEMENT_AUDIT_CARD_SIZE
  readonly height: typeof STATEMENT_AUDIT_CARD_SIZE
  readonly eyebrow: string
  readonly sourceBadgeText: string
  readonly sourceBadgeTone: StatementAuditCardTone
  readonly isSample: boolean
  readonly isAiColumnOverride: boolean
  readonly bankLabel: string
  readonly title: string
  readonly countsLine: string
  readonly balanceSectionLabel: string
  readonly balanceHeadline: string
  readonly balanceDetail: string
  readonly balanceTone: StatementAuditCardTone
  readonly metrics: readonly [
    StatementAuditCardMetric,
    StatementAuditCardMetric,
    StatementAuditCardMetric,
    StatementAuditCardMetric,
  ]
  readonly sha256Label: string
  readonly sha256Short: string | null
  readonly caveatLines: readonly string[]
  readonly footerUrl: string
  readonly footerLine: string
  readonly footerSubline: string
}

function sanitizeNonNegativeInt(value: number | null | undefined, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(max, Math.trunc(value))
}

function formatGroupedInt(value: number): string {
  return Math.max(0, Math.trunc(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVnd(amount: number): string {
  return `${formatGroupedInt(amount)} ₫`
}

const EM_DASH_CHAR = String.fromCharCode(0x2014)

function isSafeCardText(text: string): boolean {
  return detectTextPiiKinds(text).length === 0 && !containsGvCode(text) && !text.includes(EM_DASH_CHAR)
}

interface BalanceDisplay {
  readonly headline: string
  readonly detail: string
  readonly tone: StatementAuditCardTone
}

function buildNeutralBalanceDisplay(result: StatementCheckResult): BalanceDisplay {
  const { balanceStatus, balanceCheckedTransitions, balanceDiscrepancies } = result.summary
  const checkedTransitions = sanitizeNonNegativeInt(balanceCheckedTransitions, MAX_SAFE_COUNT)

  switch (balanceStatus) {
    case "continuous":
      return {
        headline: "Khớp chuỗi số dư liên tục",
        detail:
          checkedTransitions > 0
            ? `Khớp 100% qua ${formatGroupedInt(checkedTransitions)} bước chuyển đã kiểm tra (0 chênh lệch).`
            : "Khớp 100% các bước chuyển số dư đã kiểm tra (0 chênh lệch).",
        tone: "brand",
      }
    case "discrepancy": {
      const discrepancyCount = Array.isArray(balanceDiscrepancies)
        ? sanitizeNonNegativeInt(balanceDiscrepancies.length, MAX_SAFE_COUNT)
        : 0
      return {
        headline:
          discrepancyCount > 0
            ? `Ghi nhận ${formatGroupedInt(discrepancyCount)} vị trí chênh lệch số dư`
            : "Ghi nhận chênh lệch chuỗi số dư",
        detail:
          "Cần đối chiếu thêm với bản sao kê gốc từ ngân hàng (có thể do thứ tự sắp xếp, giao dịch chuyển trang hoặc định dạng xuất tệp).",
        tone: "warning",
      }
    }
    case "no_balance_column":
      return {
        headline: "Không có cột số dư sau giao dịch",
        detail: "Tệp này chỉ tổng hợp số liệu thu/chi và số lượng giao dịch khớp mã GV.",
        tone: "neutral",
      }
    case "insufficient_rows":
    default:
      return {
        headline: "Chưa đủ dòng có cột số dư",
        detail: "Cần tối thiểu 2 giao dịch kèm số dư sau giao dịch để kiểm tra chuỗi liên tục.",
        tone: "neutral",
      }
  }
}

function buildTruncationText(result: StatementCheckResult, totalRows: number): string | null {
  const parts: string[] = []
  if (result.pdfMeta?.truncatedByPages) {
    const processed = sanitizeNonNegativeInt(result.pdfMeta.processedPages, MAX_SAFE_COUNT)
    const totalPages = sanitizeNonNegativeInt(result.pdfMeta.totalPages, MAX_SAFE_COUNT)
    if (processed > 0 && totalPages >= processed) {
      parts.push(`${formatGroupedInt(processed)}/${formatGroupedInt(totalPages)} trang PDF đầu tiên`)
    }
  }
  if (result.summary.truncated && (parts.length === 0 || totalRows >= MAX_PARSED_ROWS)) {
    parts.push(`${formatGroupedInt(totalRows)} dòng giao dịch đầu tiên`)
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

function collectModelStrings(model: StatementAuditCardModel): string[] {
  return [
    model.eyebrow,
    model.sourceBadgeText,
    model.bankLabel,
    model.title,
    model.countsLine,
    model.balanceSectionLabel,
    model.balanceHeadline,
    model.balanceDetail,
    ...model.metrics.flatMap((m) => [m.label, m.valueText, m.subText]),
    model.sha256Label,
    ...(model.sha256Short ? [model.sha256Short] : []),
    ...model.caveatLines,
    model.footerUrl,
    model.footerLine,
    model.footerSubline,
  ]
}

function assembleCardModel(params: {
  readonly bankLabel: string
  readonly isSample: boolean
  readonly isAiColumnOverride: boolean
  readonly totalRows: number
  readonly matchedGvCount: number
  readonly unmatchedInboundCount: number
  readonly outboundCount: number
  readonly totalInboundVnd: number
  readonly matchedGvVnd: number
  readonly unmatchedInboundVnd: number
  readonly totalOutboundVnd: number
  readonly skippedInvalidRows: number
  readonly truncationText: string | null
  readonly balance: BalanceDisplay
  readonly sha256Short: string | null
}): StatementAuditCardModel {
  const {
    bankLabel,
    isSample,
    isAiColumnOverride,
    totalRows,
    matchedGvCount,
    unmatchedInboundCount,
    outboundCount,
    totalInboundVnd,
    matchedGvVnd,
    unmatchedInboundVnd,
    totalOutboundVnd,
    skippedInvalidRows,
    truncationText,
    balance,
    sha256Short,
  } = params

  const inboundCount = matchedGvCount + unmatchedInboundCount
  const sourceBadgeText = isSample
    ? "Dữ liệu mẫu minh họa"
    : isAiColumnOverride
      ? "AI hỗ trợ nhận diện cột"
      : "Xử lý 100% cục bộ"
  const sourceBadgeTone: StatementAuditCardTone = isSample ? "warning" : isAiColumnOverride ? "neutral" : "brand"

  const title = isSample ? `Kiểm tra sao kê mẫu ${bankLabel}` : `Kiểm tra sao kê ${bankLabel}`
  const countsLine = isAiColumnOverride
    ? `${formatGroupedInt(totalRows)} giao dịch · Đối soát cục bộ trên trình duyệt`
    : `${formatGroupedInt(totalRows)} giao dịch đã kiểm tra · Số liệu tổng hợp ẩn danh`

  const caveatLines: string[] = []
  if (isSample) {
    caveatLines.push("Dữ liệu mẫu minh họa dựng sẵn để trải nghiệm, không phải sao kê giao dịch thực tế.")
  }
  if (isAiColumnOverride) {
    caveatLines.push("AI hỗ trợ nhận diện cột từ mẫu tối đa 3 dòng đã ẩn danh; toàn bộ phép tính đối soát chạy cục bộ.")
  }
  if (truncationText) {
    caveatLines.push(`Phạm vi đọc trên trình duyệt: ${truncationText}.`)
  }
  if (skippedInvalidRows > 0) {
    caveatLines.push(
      `Lưu ý phạm vi: ${formatGroupedInt(skippedInvalidRows)} dòng không đọc được số tiền, chưa tính vào tổng.`
    )
  }
  caveatLines.push(STATEMENT_AUDIT_CARD_NEUTRAL_NOTE)

  return {
    width: STATEMENT_AUDIT_CARD_SIZE,
    height: STATEMENT_AUDIT_CARD_SIZE,
    eyebrow: STATEMENT_AUDIT_CARD_EYEBROW,
    sourceBadgeText,
    sourceBadgeTone,
    isSample,
    isAiColumnOverride,
    bankLabel,
    title,
    countsLine,
    balanceSectionLabel: "KIỂM TRA CHUỖI SỐ DƯ LIÊN TỤC",
    balanceHeadline: balance.headline,
    balanceDetail: balance.detail,
    balanceTone: balance.tone,
    metrics: [
      {
        label: "TỔNG TIỀN VÀO",
        valueText: formatCleanVnd(totalInboundVnd),
        subText: `${formatGroupedInt(inboundCount)} khoản thu`,
        highlight: false,
      },
      {
        label: "TỔNG TIỀN RA",
        valueText: formatCleanVnd(totalOutboundVnd),
        subText: `${formatGroupedInt(outboundCount)} khoản chi`,
        highlight: false,
      },
      {
        label: "KHỚP MÃ GV",
        valueText: `${formatGroupedInt(matchedGvCount)} giao dịch`,
        subText: formatCleanVnd(matchedGvVnd),
        highlight: true,
      },
      {
        label: "CHƯA CÓ MÃ GV",
        valueText: `${formatGroupedInt(unmatchedInboundCount)} giao dịch`,
        subText: formatCleanVnd(unmatchedInboundVnd),
        highlight: false,
      },
    ],
    sha256Label: "Mã vân tay tệp gốc (SHA-256, 12 ký tự đầu)",
    sha256Short,
    caveatLines,
    footerUrl: STATEMENT_AUDIT_CARD_FOOTER_URL,
    footerLine: STATEMENT_AUDIT_CARD_FOOTER_LINE,
    footerSubline: STATEMENT_AUDIT_CARD_FOOTER_SUBLINE,
  }
}

/**
 * Pure, deterministic view-model builder for the 1080x1080 Statement Audit Proof
 * Card PNG. Never mutates inputs, excludes all donor/account/filename/GV-code
 * fields, and fails closed if any string triggers PII, `GV...`, or U+2014 checks.
 */
export function buildStatementAuditCardModel(
  result: StatementCheckResult,
  options: BuildStatementAuditCardOptions = {}
): StatementAuditCardModel {
  const isSample = result.sourceKind === "sample"
  const isAiColumnOverride = !isSample && result.layout.detectionMethod === "ai-override"

  const totalRows = sanitizeNonNegativeInt(result.summary.totalRows, MAX_SAFE_COUNT)
  const matchedGvCount = Math.min(totalRows, sanitizeNonNegativeInt(result.summary.matchedGvCount, MAX_SAFE_COUNT))
  const unmatchedInboundCount = Math.min(
    Math.max(0, totalRows - matchedGvCount),
    sanitizeNonNegativeInt(result.summary.unmatchedInboundCount, MAX_SAFE_COUNT)
  )
  const outboundCount = Math.min(
    Math.max(0, totalRows - matchedGvCount - unmatchedInboundCount),
    sanitizeNonNegativeInt(result.summary.outboundCount, MAX_SAFE_COUNT)
  )

  const totalInboundVnd = sanitizeNonNegativeInt(result.summary.totalInboundVnd, MAX_SAFE_VND)
  const matchedGvVnd = Math.min(totalInboundVnd, sanitizeNonNegativeInt(result.summary.matchedGvVnd, MAX_SAFE_VND))
  const unmatchedInboundVnd = Math.min(
    Math.max(0, totalInboundVnd - matchedGvVnd),
    sanitizeNonNegativeInt(result.summary.unmatchedInboundVnd, MAX_SAFE_VND)
  )
  const totalOutboundVnd = sanitizeNonNegativeInt(result.summary.totalOutboundVnd, MAX_SAFE_VND)
  const skippedInvalidRows = sanitizeNonNegativeInt(result.summary.skippedInvalidRows, MAX_SAFE_COUNT)

  const bankLabel =
    result.layout.bankId === "generic" ? "ngân hàng" : scrubStatementAuditBankLabel(result.layout.bankName)
  const sha256Short = normalizeStatementAuditSha256Short(options.sha256Hex, result.sourceKind)
  const balance = buildNeutralBalanceDisplay(result)
  const truncationText = buildTruncationText(result, totalRows)

  const sharedParams = {
    isSample,
    isAiColumnOverride,
    totalRows,
    matchedGvCount,
    unmatchedInboundCount,
    outboundCount,
    totalInboundVnd,
    matchedGvVnd,
    unmatchedInboundVnd,
    totalOutboundVnd,
    skippedInvalidRows,
    truncationText,
    balance,
  }

  const primary = assembleCardModel({
    ...sharedParams,
    bankLabel,
    sha256Short,
  })

  if (collectModelStrings(primary).every(isSafeCardText)) {
    return primary
  }

  // Fail-closed fallback: drop bank label and SHA-256 prefix if anything unsafe remains.
  return assembleCardModel({
    ...sharedParams,
    bankLabel: "ngân hàng",
    sha256Short: null,
  })
}

/**
 * Builds a Decree-13-safe ASCII `.png` filename slug using ONLY the scrubbed
 * bank label and sample marker (never the user's local filename or `GV...` codes).
 */
export function buildStatementAuditCardFilename(result: Pick<StatementCheckResult, "sourceKind" | "layout">): string {
  const isSample = result.sourceKind === "sample"
  const fallbackSlug = isSample ? "mau-ngan-hang" : "ngan-hang"
  const cleanBank =
    result.layout.bankId === "generic" ? "ngan-hang" : scrubStatementAuditBankLabel(result.layout.bankName)
  const baseLabel = isSample ? `mau ${cleanBank}` : cleanBank
  const candidateSlug = csvFilenameSlug(baseLabel, fallbackSlug)
  const candidateFilename = `give-bao-cao-sao-ke-${candidateSlug}.png`
  if (
    !candidateSlug ||
    candidateFilename.includes("_") ||
    !isSafeCardText(candidateSlug) ||
    !isSafeCardText(candidateFilename)
  ) {
    return `give-bao-cao-sao-ke-${fallbackSlug}.png`
  }
  return candidateFilename
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2
) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
}

function resolveToneColors(tone: StatementAuditCardTone): { bg: string; fg: string; accentBar: string } {
  switch (tone) {
    case "brand":
      return { bg: CARD_COLORS.primarySoft, fg: CARD_COLORS.primary, accentBar: CARD_COLORS.primary }
    case "warning":
      return { bg: CARD_COLORS.warningSoft, fg: CARD_COLORS.warning, accentBar: CARD_COLORS.warning }
    default:
      return { bg: CARD_COLORS.surface, fg: CARD_COLORS.muted, accentBar: CARD_COLORS.primary }
  }
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: {
    bg: string
    fg: string
    fontSize?: number
    height?: number
    padX?: number
    maxWidth?: number
    sansFont: string
  }
): number {
  const fontSize = options.fontSize ?? 18
  const height = options.height ?? 42
  const padX = options.padX ?? 16
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const maxTextWidth =
    options.maxWidth !== undefined ? Math.max(48, options.maxWidth - padX * 2) : Number.POSITIVE_INFINITY
  const safeText = options.maxWidth !== undefined ? (wrapCanvasLines(ctx, text, maxTextWidth, 1)[0] ?? text) : text
  const textWidth = Math.min(ctx.measureText(safeText).width, maxTextWidth)
  const width = Math.ceil(textWidth + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 6, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(safeText, x + padX, y + height / 2 + 1)
  return width
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string): number {
  ctx.font = `700 32px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 8, CARD_COLORS.primary)
  ctx.fillStyle = "#FFFFFF"
  ctx.font = `700 26px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = CARD_COLORS.text
  ctx.font = `700 32px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
  return startX
}

/**
 * Renders the crisp 1080x1080 Statement Audit Proof Card PNG onto `canvas`
 * using `DESIGN.md` semantic light colors, Be Vietnam Pro font resolution via
 * `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `true` when rendered successfully, or `false` if a 2D canvas context
 * is unavailable.
 */
export function renderStatementAuditCardCanvas(canvas: HTMLCanvasElement, model: StatementAuditCardModel): boolean {
  const size = STATEMENT_AUDIT_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 64
  const contentW = size - padX * 2
  const topBarColor = model.isSample || model.balanceTone === "warning" ? CARD_COLORS.warning : CARD_COLORS.primary

  // 1. Clean white canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = topBarColor
  ctx.fillRect(0, 0, size, 16)

  // 2. Header row: Give wordmark (drawn first for explicit collision bound) + eyebrow + source badge
  const headerY = 48
  const giveStartX = drawGiveBrand(ctx, size - padX, headerY, sansFont)
  const eyebrowW = drawBadge(ctx, model.eyebrow, padX, headerY, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.muted,
    fontSize: 18,
    maxWidth: giveStartX - padX - 16,
    sansFont,
  })
  const sourceBadgeX = padX + eyebrowW + 12
  const sourceBadgeMaxW = giveStartX - 16 - sourceBadgeX
  if (sourceBadgeMaxW >= 96) {
    const sourceColors = resolveToneColors(model.sourceBadgeTone)
    drawBadge(ctx, model.sourceBadgeText, sourceBadgeX, headerY, {
      bg: sourceColors.bg,
      fg: sourceColors.fg,
      fontSize: 18,
      maxWidth: sourceBadgeMaxW,
      sansFont,
    })
  }

  // 3. Headline (max 2 lines) + aggregate counts subtitle
  let cursorY = 114
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 35px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.title, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 44
  }

  cursorY += 6
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const countsLine = wrapCanvasLines(ctx, model.countsLine, contentW, 1)[0] ?? model.countsLine
  ctx.fillText(countsLine, padX, cursorY)

  // 4. Neutral balance continuity hero panel
  const balanceY = Math.max(cursorY + 34, 212)
  const balanceH = 142
  const balanceColors = resolveToneColors(model.balanceTone)
  fillRoundedRect(ctx, padX, balanceY, contentW, balanceH, 10, balanceColors.bg, CARD_COLORS.border, 2)

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.balanceSectionLabel, padX + 28, balanceY + 18)

  ctx.font = `700 29px ${sansFont}`
  ctx.fillStyle = model.balanceTone === "neutral" ? CARD_COLORS.text : balanceColors.fg
  const headlineText = wrapCanvasLines(ctx, model.balanceHeadline, contentW - 56, 1)[0] ?? model.balanceHeadline
  ctx.fillText(headlineText, padX + 28, balanceY + 44)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const detailLines = wrapCanvasLines(ctx, model.balanceDetail, contentW - 56, 2)
  detailLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 28, balanceY + 86 + idx * 23)
  })

  // 5. 2x2 aggregate KPI metrics grid (zero PII, zero GV codes)
  const gridTopY = balanceY + balanceH + 18
  const colGap = 20
  const rowGap = 16
  const colW = Math.floor((contentW - colGap) / 2)
  const tileH = 114

  model.metrics.forEach((metric, index) => {
    const col = index % 2
    const row = Math.floor(index / 2)
    const x = padX + col * (colW + colGap)
    const y = gridTopY + row * (tileH + rowGap)
    const bg = metric.highlight ? CARD_COLORS.primarySoft : CARD_COLORS.surface
    const valueColor = metric.highlight ? CARD_COLORS.primary : CARD_COLORS.text

    fillRoundedRect(ctx, x, y, colW, tileH, 10, bg)

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `600 16px ${sansFont}`
    ctx.fillStyle = metric.highlight ? CARD_COLORS.primary : CARD_COLORS.muted
    ctx.fillText(metric.label, x + 24, y + 16, colW - 48)

    ctx.font = `700 31px ${sansFont}`
    ctx.fillStyle = valueColor
    ctx.fillText(metric.valueText, x + 24, y + 42, colW - 48)

    ctx.font = `500 18px ${sansFont}`
    ctx.fillStyle = metric.highlight ? CARD_COLORS.text : CARD_COLORS.muted
    ctx.fillText(metric.subText, x + 24, y + 82, colW - 48)
  })

  let sectionCursorY = gridTopY + tileH * 2 + rowGap + 18

  // 6. Optional local SHA-256 12-hex fingerprint band (local files only)
  if (model.sha256Short) {
    const shaH = 54
    fillRoundedRect(ctx, padX, sectionCursorY, contentW, shaH, 8, CARD_COLORS.surface, CARD_COLORS.border, 2)

    const hashDisplay = `${model.sha256Short}…`
    ctx.font = `700 23px ${MONO_FONT}`
    const hashWidth = Math.ceil(ctx.measureText(hashDisplay).width)
    const labelMaxW = Math.max(120, contentW - 48 - hashWidth - 20)

    ctx.textAlign = "left"
    ctx.textBaseline = "middle"
    ctx.font = `500 17px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const safeShaLabel = wrapCanvasLines(ctx, model.sha256Label, labelMaxW, 1)[0] ?? model.sha256Label
    ctx.fillText(safeShaLabel, padX + 24, sectionCursorY + shaH / 2, labelMaxW)

    ctx.textAlign = "right"
    ctx.font = `700 23px ${MONO_FONT}`
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText(hashDisplay, padX + contentW - 24, sectionCursorY + shaH / 2)
    ctx.textAlign = "left"

    sectionCursorY += shaH + 14
  }

  // 7. Honest scope caveats & GUARANTEED Decree 13 / #1208 neutral note band
  const footerDividerY = 968
  const caveatMaxY = footerDividerY - 16
  const caveatH = Math.max(96, caveatMaxY - sectionCursorY)
  fillRoundedRect(ctx, padX, sectionCursorY, contentW, caveatH, 10, CARD_COLORS.surface)

  const caveatPadY = 12
  const lineHeight = 21
  const maxTotalLines = Math.max(2, Math.floor((caveatH - caveatPadY * 2) / lineHeight))
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 16px ${sansFont}`

  // Always reserve full space for the mandatory neutral Decree 13 / #1208 disclaimer first.
  const disclaimerText =
    model.caveatLines.length > 0 ? model.caveatLines[model.caveatLines.length - 1]! : STATEMENT_AUDIT_CARD_NEUTRAL_NOTE
  const optionalCaveats = model.caveatLines.length > 1 ? model.caveatLines.slice(0, -1) : []
  const disclaimerLines = wrapCanvasLines(ctx, disclaimerText, contentW - 48, Math.min(3, maxTotalLines))
  const optionalBudget = Math.max(0, maxTotalLines - disclaimerLines.length)

  const scopeLinesToDraw: string[] = []
  for (const rawCaveat of optionalCaveats) {
    const remaining = optionalBudget - scopeLinesToDraw.length
    if (remaining <= 0) break
    const wrapped = wrapCanvasLines(ctx, rawCaveat, contentW - 48, Math.min(2, remaining))
    for (const line of wrapped) {
      if (scopeLinesToDraw.length >= optionalBudget) break
      scopeLinesToDraw.push(line)
    }
  }

  let textY = sectionCursorY + caveatPadY
  ctx.fillStyle = CARD_COLORS.muted
  for (const line of scopeLinesToDraw) {
    ctx.fillText(line, padX + 24, textY)
    textY += lineHeight
  }

  if (
    scopeLinesToDraw.length > 0 &&
    textY + disclaimerLines.length * lineHeight <= sectionCursorY + caveatH - caveatPadY
  ) {
    const remainingGap = sectionCursorY + caveatH - caveatPadY - disclaimerLines.length * lineHeight - textY
    textY += Math.min(8, Math.max(0, remainingGap))
  }
  ctx.fillStyle = CARD_COLORS.text
  for (const line of disclaimerLines) {
    ctx.fillText(line, padX + 24, textY)
    textY += lineHeight
  }

  // 8. Footer attribution band
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerDividerY)
  ctx.lineTo(size - padX, footerDividerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, footerDividerY + 20)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, size / 2, footerDividerY + 54)
  ctx.textAlign = "left"

  return true
}
