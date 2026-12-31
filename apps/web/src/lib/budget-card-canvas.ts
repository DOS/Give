import {
  BUDGET_CATEGORIES,
  BUDGET_PLANNER_PRESETS,
  CONTINGENCY_WARNING_THRESHOLD_BPS,
  computeShareBps,
  evaluateBudgetPlan,
  formatBpsPercent,
  formatVndBigInt,
  type BudgetCampaignType,
  type BudgetCategoryId,
  type BudgetPlanDraft,
  type BudgetPlanEvaluation,
} from "./budget-planner"
import { scrubCampaignShareTitle } from "./campaign-share-caption"
import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { csvFilenameSlug } from "./csv"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import { maskStatementDescription } from "./statement-checker/privacy-masker"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/du-toan` 1080×1080 PNG Budget Proof Card ("Thẻ ảnh dự toán minh bạch",
 * Give v113D, DOS/Give#1527).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Exact `BigInt` VND arithmetic and `BigInt` basis-point percentages via
 *   `evaluateBudgetPlan`, `computeShareBps`, and `formatBpsPercent` — zero
 *   floating-point drift even for multi-trillion VND campaigns.
 * - Strict Decree 13/2023/NĐ-CP zero-PII & zero-`GV…` boundary: scrubs campaign
 *   titles fail-closed (`detectTextPiiKinds === [] && !containsGvCode`) and
 *   never reads free-text item labels, item notes, or milestone titles onto the
 *   rendered card (only static category labels, counts, and exact totals).
 * - Strict `#1208` & Decree 93/2021 neutrality: reference note is explicitly
 *   informational, never claims legal certification or tax deductibility, and
 *   contains zero banned internal/vendor jargon.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, and Be
 *   Vietnam Pro typography via `resolveCanvasSansFont()`.
 */

export const BUDGET_PROOF_CARD_SIZE = 1080 as const
export const BUDGET_PROOF_CARD_TITLE_MAX = 110
export const BUDGET_PROOF_CARD_DEFAULT_TITLE = "Dự toán minh bạch chiến dịch"
export const BUDGET_PROOF_CARD_EYEBROW = "THẺ ẢNH DỰ TOÁN MINH BẠCH"
export const BUDGET_PROOF_CARD_FOOTER_URL = "give.vn/du-toan"
export const BUDGET_PROOF_CARD_FOOTER_LINE = "give.vn/du-toan · Lập dự toán miễn phí · 0% phí nền tảng"
export const BUDGET_PROOF_CARD_FOOTER_SUBLINE = "100% tạo cục bộ trên trình duyệt · Give không giữ tiền"
export const BUDGET_PROOF_CARD_DECREE93_NOTE =
  "Tham khảo minh bạch theo Nghị định 93/2021/NĐ-CP: công khai tài khoản riêng, sao kê và chứng từ theo từng đợt chi. Bản dự toán tự lập tham khảo, không phải chứng nhận pháp lý."

const MAX_RAW_TITLE_CHARS = 2000
const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g
const MASK_PII_LABEL_PREFIX_SRC =
  "(?:(?<![\\p{L}0-9])(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|Liên\\s+hệ|Lien\\s+he|LH|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)\\s*[:#.\\-=]?\\s*)?"
const DECREE_13_MASK_BRACKET_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}\\[\\s*đã\\s+ẩn(?:\\s+[^\\]]{1,40})?\\s*\\]`,
  "giu"
)
const DECREE_13_MASKED_TAIL_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}(?:(?<!\\d)\\d{2,4}[\\s.\\-\\u2010-\\u2015\\u2212]*)?(?:•|\\*){3,}[\\s.\\-\\u2010-\\u2015\\u2212]*\\d{2,6}(?!\\d)`,
  "giu"
)
const VALID_PRESET_IDS = new Set<string>(BUDGET_PLANNER_PRESETS.map((preset) => preset.id))

/** DESIGN.md semantic light palette for crisp Zalo / Facebook 1080×1080 export cards. */
const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
  accent: "#C2410C",
  accentSoft: "#FFF7ED",
  warning: "#B54708",
  warningSoft: "#FFFAEB",
  danger: "#B42318",
  dangerSoft: "#FEF3F2",
} as const

export type BudgetProofCardPillTone = "brand" | "warning" | "danger" | "neutral"

export interface BudgetProofCardCategoryBar {
  readonly id: BudgetCategoryId
  readonly label: string
  readonly itemCount: number
  readonly totalVnd: bigint
  readonly totalText: string
  readonly shareBps: number
  readonly shareText: string
  readonly isContingency: boolean
}

export interface BudgetProofCardModel {
  readonly width: typeof BUDGET_PROOF_CARD_SIZE
  readonly height: typeof BUDGET_PROOF_CARD_SIZE
  readonly eyebrow: string
  readonly campaignType: BudgetCampaignType
  readonly typeBadge: string
  readonly campaignTitle: string
  readonly grandTotalVnd: bigint
  readonly grandTotalText: string
  readonly directTotalVnd: bigint
  readonly directTotalText: string
  readonly directShareBps: number
  readonly directShareText: string
  readonly itemCount: number
  readonly milestoneCount: number
  readonly countsSummaryText: string
  readonly allocatedBps: number
  readonly allocatedShareText: string
  readonly balanceStatusText: string
  readonly balanceTone: BudgetProofCardPillTone
  readonly contingencyBps: number
  readonly contingencyShareText: string
  readonly isContingencyHigh: boolean
  readonly contingencyPillText: string
  readonly contingencyPillTone: BudgetProofCardPillTone
  readonly topCategories: readonly BudgetProofCardCategoryBar[]
  readonly decree93Note: string
  readonly footerUrl: string
  readonly footerLine: string
  readonly footerSubline: string
}

function stripDecree13MaskArtifacts(raw: string): string {
  return raw.replace(DECREE_13_MASK_BRACKET_RE, " ").replace(DECREE_13_MASKED_TAIL_RE, " ")
}

function formatCleanVndBigInt(amount: bigint): string {
  return formatVndBigInt(amount).replace(/\u00a0/g, " ")
}

/**
 * Scrubs accidental Decree 13 PII (phones, CCCD/CMND, bank accounts, emails,
 * pre-masked tokens like `0792****1234` / `••••678`), `GV…` codes, raw HTML
 * angle brackets, URLs, and internal vendor jargon from a draft campaign title
 * before drawing it onto the 1080×1080 PNG card or embedding it in a filename.
 *
 * Enforces a strict fail-closed `detectTextPiiKinds(out).length === 0 && !containsGvCode(out)`
 * gate, returning `""` when nothing safe remains.
 */
export function scrubBudgetCardTitle(rawTitle?: string | null): string {
  if (typeof rawTitle !== "string") return ""
  const preCleaned = stripDecree13MaskArtifacts(
    rawTitle
      .slice(0, MAX_RAW_TITLE_CHARS)
      .normalize("NFKC")
      .replace(INVISIBLE_CHARS_RE, "")
      .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
      .replace(/["“”]/g, "")
      .replace(/[<>]/g, " ")
      .replace(URL_RE, " ")
  ).trim()
  if (!preCleaned) return ""

  let scrubbed = scrubCampaignShareTitle(preCleaned, BUDGET_PROOF_CARD_TITLE_MAX)
  if (!scrubbed) return ""

  const afterArtifactStrip = stripDecree13MaskArtifacts(scrubbed).replace(/\s+/g, " ").trim()
  if (afterArtifactStrip !== scrubbed) {
    scrubbed = scrubCampaignShareTitle(afterArtifactStrip, BUDGET_PROOF_CARD_TITLE_MAX)
  }

  if (scrubbed && (detectTextPiiKinds(scrubbed).length > 0 || containsGvCode(scrubbed))) {
    const masked = stripDecree13MaskArtifacts(maskStatementDescription(scrubbed).masked)
    scrubbed = scrubCampaignShareTitle(masked, BUDGET_PROOF_CARD_TITLE_MAX)
  }

  if (!scrubbed || detectTextPiiKinds(scrubbed).length > 0 || containsGvCode(scrubbed)) {
    return ""
  }
  return scrubbed
}

function isFilenameSegmentClean(segment: string): boolean {
  const fullName = `give-du-toan-${segment}.png`
  return (
    detectTextPiiKinds(segment).length === 0 &&
    !containsGvCode(segment) &&
    detectTextPiiKinds(fullName).length === 0 &&
    !containsGvCode(fullName)
  )
}

/**
 * Builds a Decree-13-safe ASCII `.png` filename slug (dashes only, zero
 * underscores, zero raw PII, zero `GV…` codes, allowlisted preset fallback).
 */
export function buildBudgetProofCardFilename(draft: Pick<BudgetPlanDraft, "campaignTitle" | "presetId">): string {
  const safePresetId = typeof draft.presetId === "string" && VALID_PRESET_IDS.has(draft.presetId) ? draft.presetId : ""
  const fallbackSlug = safePresetId ? csvFilenameSlug(safePresetId, "du-toan") : "du-toan"
  const cleanTitle = scrubBudgetCardTitle(draft.campaignTitle)
  if (!cleanTitle) {
    return `give-du-toan-${fallbackSlug}.png`
  }
  const candidateSlug = csvFilenameSlug(cleanTitle, fallbackSlug)
  const safeSlug = isFilenameSegmentClean(candidateSlug) ? candidateSlug : fallbackSlug
  return `give-du-toan-${safeSlug}.png`
}

function buildBalanceSummary(evaluation: BudgetPlanEvaluation): {
  readonly text: string
  readonly tone: BudgetProofCardPillTone
} {
  if (evaluation.grandTotalVnd === 0n) {
    return { text: "Chưa có hạng mục chi", tone: "neutral" }
  }
  if (evaluation.milestones.length === 0) {
    return { text: "Chưa chia đợt giải ngân", tone: "warning" }
  }
  if (evaluation.unallocatedVnd === 0n) {
    return { text: "Giải ngân khớp 100%", tone: "brand" }
  }
  if (evaluation.unallocatedVnd < 0n) {
    const displayPct = evaluation.allocatedBps <= 10000 ? "> 100%" : formatBpsPercent(evaluation.allocatedBps)
    return { text: `Vượt dự toán (${displayPct})`, tone: "danger" }
  }
  const displayPct = evaluation.allocatedBps >= 10000 ? "99,99%" : formatBpsPercent(evaluation.allocatedBps)
  return { text: `Đã phân bổ ${displayPct}`, tone: "warning" }
}

function buildContingencyPill(evaluation: BudgetPlanEvaluation): {
  readonly text: string
  readonly tone: BudgetProofCardPillTone
} {
  if (evaluation.grandTotalVnd === 0n) {
    return { text: "Dự phòng 0% (≤ 15%)", tone: "neutral" }
  }
  if (evaluation.isContingencyHigh) {
    if (evaluation.contingencyBps <= CONTINGENCY_WARNING_THRESHOLD_BPS) {
      return { text: "Dự phòng > 15% (nên giảm)", tone: "warning" }
    }
    return { text: `Dự phòng ${formatBpsPercent(evaluation.contingencyBps)} (> 15%, nên giảm)`, tone: "warning" }
  }
  return { text: `Dự phòng ${formatBpsPercent(evaluation.contingencyBps)} (≤ 15%)`, tone: "brand" }
}

/**
 * Pure, deterministic view-model builder for the 1080×1080 Budget Proof Card.
 * Never mutates inputs, preserves exact `BigInt` VND totals and basis-point
 * percentages, and guarantees Decree-13 zero-PII / zero-`GV…` / `#1208`-neutral
 * text across every field.
 */
export function buildBudgetProofCardModel(
  draft: BudgetPlanDraft,
  evaluation: BudgetPlanEvaluation = evaluateBudgetPlan(draft)
): BudgetProofCardModel {
  const campaignType: BudgetCampaignType = draft.campaignType === "creative" ? "creative" : "charity"
  const scrubbedTitle = scrubBudgetCardTitle(draft.campaignTitle)
  const campaignTitle = scrubbedTitle || BUDGET_PROOF_CARD_DEFAULT_TITLE

  const directShareBps = computeShareBps(evaluation.directProgramTotalVnd, evaluation.grandTotalVnd)
  const balance = buildBalanceSummary(evaluation)
  const contingencyPill = buildContingencyPill(evaluation)
  const contingencyShareText =
    evaluation.isContingencyHigh && evaluation.contingencyBps <= CONTINGENCY_WARNING_THRESHOLD_BPS
      ? "> 15%"
      : formatBpsPercent(evaluation.contingencyBps)

  const categoryOrder = new Map<BudgetCategoryId, number>(BUDGET_CATEGORIES.map((cat, idx) => [cat.id, idx]))

  const topCategories: BudgetProofCardCategoryBar[] = evaluation.categoryTotals
    .filter((entry) => entry.totalVnd > 0n)
    .slice()
    .sort((a, b) => {
      if (b.totalVnd > a.totalVnd) return 1
      if (b.totalVnd < a.totalVnd) return -1
      return (categoryOrder.get(a.category.id) ?? 0) - (categoryOrder.get(b.category.id) ?? 0)
    })
    .slice(0, BUDGET_CATEGORIES.length)
    .map((entry) => {
      const isContingency = entry.category.id === "contingency"
      return {
        id: entry.category.id,
        label: entry.category.shortLabel,
        itemCount: entry.itemCount,
        totalVnd: entry.totalVnd,
        totalText: formatCleanVndBigInt(entry.totalVnd),
        shareBps: entry.shareBps,
        shareText: isContingency ? contingencyShareText : formatBpsPercent(entry.shareBps),
        isContingency,
      }
    })

  const itemCount = evaluation.items.length
  const milestoneCount = evaluation.milestones.length

  return {
    width: BUDGET_PROOF_CARD_SIZE,
    height: BUDGET_PROOF_CARD_SIZE,
    eyebrow: BUDGET_PROOF_CARD_EYEBROW,
    campaignType,
    typeBadge: campaignType === "creative" ? "Dự án sáng tạo" : "Từ thiện",
    campaignTitle,
    grandTotalVnd: evaluation.grandTotalVnd,
    grandTotalText: formatCleanVndBigInt(evaluation.grandTotalVnd),
    directTotalVnd: evaluation.directProgramTotalVnd,
    directTotalText: formatCleanVndBigInt(evaluation.directProgramTotalVnd),
    directShareBps,
    directShareText: formatBpsPercent(directShareBps),
    itemCount,
    milestoneCount,
    countsSummaryText: `${itemCount} hạng mục · ${milestoneCount} đợt giải ngân`,
    allocatedBps: evaluation.allocatedBps,
    allocatedShareText: formatBpsPercent(evaluation.allocatedBps),
    balanceStatusText: balance.text,
    balanceTone: balance.tone,
    contingencyBps: evaluation.contingencyBps,
    contingencyShareText,
    isContingencyHigh: evaluation.isContingencyHigh,
    contingencyPillText: contingencyPill.text,
    contingencyPillTone: contingencyPill.tone,
    topCategories,
    decree93Note: BUDGET_PROOF_CARD_DECREE93_NOTE,
    footerUrl: BUDGET_PROOF_CARD_FOOTER_URL,
    footerLine: BUDGET_PROOF_CARD_FOOTER_LINE,
    footerSubline: BUDGET_PROOF_CARD_FOOTER_SUBLINE,
  }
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

function resolvePillColors(tone: BudgetProofCardPillTone): { bg: string; fg: string } {
  switch (tone) {
    case "brand":
      return { bg: CARD_COLORS.primarySoft, fg: CARD_COLORS.primary }
    case "warning":
      return { bg: CARD_COLORS.warningSoft, fg: CARD_COLORS.warning }
    case "danger":
      return { bg: CARD_COLORS.dangerSoft, fg: CARD_COLORS.danger }
    default:
      return { bg: CARD_COLORS.bg, fg: CARD_COLORS.muted }
  }
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: { bg: string; fg: string; fontSize?: number; height?: number; padX?: number; sansFont: string }
): number {
  const fontSize = options.fontSize ?? 22
  const height = options.height ?? 44
  const padX = options.padX ?? 18
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const textWidth = ctx.measureText(text).width
  const width = Math.ceil(textWidth + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 8, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
  return width
}

function drawRightAlignedPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightEdge: number,
  y: number,
  options: {
    bg: string
    fg: string
    sansFont: string
    maxWidth: number
    fontSize?: number
    height?: number
    padX?: number
  }
) {
  const fontSize = options.fontSize ?? 18
  const height = options.height ?? 42
  const padX = options.padX ?? 14
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const safeText = wrapCanvasLines(ctx, text, Math.max(80, options.maxWidth - padX * 2), 1)[0] ?? text
  const textWidth = Math.min(ctx.measureText(safeText).width, Math.max(80, options.maxWidth - padX * 2))
  const width = Math.ceil(textWidth + padX * 2)
  const x = rightEdge - width
  fillRoundedRect(ctx, x, y, width, height, 8, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(safeText, x + padX, y + height / 2 + 1)
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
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
}

/**
 * Renders the crisp 1080×1080 Budget Proof Card PNG onto `canvas` using
 * `DESIGN.md` semantic light colors, Be Vietnam Pro font resolution via
 * `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `true` when rendered successfully, or `false` if a 2D canvas context
 * is unavailable.
 */
export function renderBudgetProofCardCanvas(canvas: HTMLCanvasElement, model: BudgetProofCardModel): boolean {
  const size = BUDGET_PROOF_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const isCreative = model.campaignType === "creative"
  const topBarColor = isCreative ? CARD_COLORS.accent : CARD_COLORS.primary
  const typeBg = isCreative ? CARD_COLORS.accentSoft : CARD_COLORS.primarySoft
  const typeFg = isCreative ? CARD_COLORS.accent : CARD_COLORS.primary
  const padX = 72
  const contentW = size - padX * 2

  // 1. Clean white canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = topBarColor
  ctx.fillRect(0, 0, size, 16)

  // 2. Header row: campaign type badge + eyebrow + Give wordmark
  const headerY = 52
  const typeW = drawBadge(ctx, model.typeBadge, padX, headerY, {
    bg: typeBg,
    fg: typeFg,
    sansFont,
  })
  drawBadge(ctx, model.eyebrow, padX + typeW + 12, headerY, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.muted,
    fontSize: 18,
    sansFont,
  })
  drawGiveBrand(ctx, size - padX, headerY + 1, sansFont)

  // 3. Campaign title (max 2 lines) + counts summary line
  let cursorY = 124
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 38px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 48
  }

  cursorY += 8
  ctx.font = `500 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.countsSummaryText, padX, cursorY)

  // 4. Hero summary panel (exact BigInt grand total + contingency & balance pills)
  const summaryY = Math.max(cursorY + 42, 268)
  const summaryH = 180
  fillRoundedRect(ctx, padX, summaryY, contentW, summaryH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

  const innerX = padX + 32
  const innerRight = padX + contentW - 32
  const leftMaxW = 430
  const rightPillMaxW = contentW - 64 - leftMaxW - 20

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("TỔNG DỰ TOÁN CHIẾN DỊCH", innerX, summaryY + 26)

  ctx.font = `700 50px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.grandTotalText, innerX, summaryY + 58, leftMaxW)

  ctx.font = `500 21px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const directLine = `Chi trực tiếp: ${model.directTotalText} (${model.directShareText})`
  ctx.fillText(directLine, innerX, summaryY + 126, leftMaxW)

  const contingencyColors = resolvePillColors(model.contingencyPillTone)
  drawRightAlignedPill(ctx, model.contingencyPillText, innerRight, summaryY + 34, {
    bg: contingencyColors.bg,
    fg: contingencyColors.fg,
    sansFont,
    maxWidth: Math.max(240, rightPillMaxW),
  })

  const balanceColors = resolvePillColors(model.balanceTone)
  drawRightAlignedPill(ctx, model.balanceStatusText, innerRight, summaryY + 94, {
    bg: balanceColors.bg,
    fg: balanceColors.fg,
    sansFont,
    maxWidth: Math.max(240, rightPillMaxW),
  })

  // 5. Category share breakdown bars (top categories sorted by exact BigInt total)
  const breakdownHeaderY = summaryY + summaryH + 34
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText("Cơ cấu hạng mục theo tỷ trọng", padX, breakdownHeaderY)

  ctx.textAlign = "right"
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Đơn vị: VND", size - padX, breakdownHeaderY + 4)
  ctx.textAlign = "left"

  const barsTopY = breakdownHeaderY + 44
  const noteY = 852

  if (model.topCategories.length === 0) {
    const emptyH = noteY - barsTopY - 24
    fillRoundedRect(ctx, padX, barsTopY, contentW, emptyH, 10, CARD_COLORS.surface)
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.font = `600 24px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText("Chưa có hạng mục chi nào trong bản dự toán", size / 2, barsTopY + emptyH / 2)
    ctx.textAlign = "left"
  } else {
    const rowCount = model.topCategories.length
    const availableH = noteY - barsTopY - 18
    const rowStep = Math.min(72, Math.floor(availableH / rowCount))
    const barH = 14

    model.topCategories.forEach((cat, idx) => {
      const rowY = barsTopY + idx * rowStep
      const isWarningBar = cat.isContingency && model.isContingencyHigh
      const fillColor = isWarningBar ? CARD_COLORS.warning : CARD_COLORS.primary

      ctx.textAlign = "left"
      ctx.textBaseline = "top"
      ctx.font = `600 22px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.text
      const labelText = `${cat.label} (${cat.itemCount} mục)`
      ctx.fillText(labelText, padX, rowY, contentW * 0.54)

      ctx.textAlign = "right"
      ctx.font = `700 22px ${sansFont}`
      ctx.fillStyle = isWarningBar ? CARD_COLORS.warning : CARD_COLORS.text
      ctx.fillText(`${cat.totalText} · ${cat.shareText}`, size - padX, rowY, contentW * 0.42)
      ctx.textAlign = "left"

      const barY = rowY + 32
      fillRoundedRect(ctx, padX, barY, contentW, barH, 6, CARD_COLORS.border)
      const clampedBps = Math.max(0, Math.min(10000, cat.shareBps))
      const fillW = Math.round((contentW * clampedBps) / 10000)
      if (fillW > 0) {
        fillRoundedRect(ctx, padX, barY, Math.max(12, fillW), barH, 6, fillColor)
      }
    })
  }

  // 6. Decree 93/2021 neutral reference note band
  const noteH = 96
  fillRoundedRect(ctx, padX, noteY, contentW, noteH, 10, CARD_COLORS.surface)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const noteLines = wrapCanvasLines(ctx, model.decree93Note, contentW - 48, 3)
  noteLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 24, noteY + 14 + idx * 24)
  })

  // 7. Footer attribution band
  const footerDividerY = 972
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerDividerY)
  ctx.lineTo(size - padX, footerDividerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, footerDividerY + 22)

  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, size / 2, footerDividerY + 58)
  ctx.textAlign = "left"

  return true
}
