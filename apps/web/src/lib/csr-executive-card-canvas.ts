import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import {
  CSR_CORPORATE_PATH,
  CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN,
  CSR_EXECUTIVE_BRIEF_DEFAULT_SCAN_LIMIT,
  CSR_PROPOSAL_PATH,
  sanitizeCsrExecutiveBriefOrigin,
  type CsrExecutiveBriefAmountLike,
  type CsrExecutiveBriefStats,
} from "./csr-executive-brief"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/doanh-nghiep` 1080x1080 PNG Corporate CSR Executive Pitch Card
 * (Give v117B, DOS/Give#1568).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Reuses `resolveCanvasSansFont()` and `wrapCanvasLines()` from
 *   `./canvas-cards`, and `sanitizeCsrExecutiveBriefOrigin()` from
 *   `./csr-executive-brief` so origin rules stay consistent with the 6-line
 *   text brief.
 * - Honest fallback: emits a neutral principle-mode card whenever `stats` is
 *   `null`, missing, or has `matchedCampaignCount <= 0` (never fabricates
 *   `0 ₫`, `0 chiến dịch`, or `0 doanh nghiệp`). Live aggregates that are
 *   missing, malformed, or non-positive render as `"Chưa có"`.
 * - Decree 13/2023 zero-PII and zero-`GV...` fail-closed gate on every
 *   rendered string and on the exported `.png` filename.
 * - Strict `#1208` tax neutrality: zero `20%`, `TT 96/2015`, or deduction
 *   claims; zero banned internal/vendor jargon; zero U+2014 em-dashes.
 * - Follows `DESIGN.md` semantic light palette and low corner radii.
 */

export const CSR_EXECUTIVE_CARD_SIZE = 1080 as const
export const CSR_EXECUTIVE_CARD_FILENAME = "give-de-xuat-doi-ung-csr.png"
export const CSR_EXECUTIVE_CARD_EYEBROW = "TÀI TRỢ ĐỐI ỨNG CSR 1:1"
export const CSR_EXECUTIVE_CARD_LIVE_TITLE = "Chương trình tài trợ đối ứng CSR 1:1 trên Give.vn"
export const CSR_EXECUTIVE_CARD_PRINCIPLE_TITLE = "Nguyên tắc tài trợ đối ứng CSR 1:1 minh bạch sao kê"
export const CSR_EXECUTIVE_CARD_TRUST_LINE =
  "0% phí nền tảng · Give.vn không giữ tiền trung gian · Chuyển thẳng tài khoản chiến dịch"
export const CSR_EXECUTIVE_CARD_DISCLAIMER =
  "Bản tóm tắt tham khảo để trao đổi nội bộ, không kèm dữ liệu cá nhân và không phải cam kết pháp lý ràng buộc; việc hạch toán kế toán và nghĩa vụ thuế cần tham vấn bộ phận kế toán hoặc đơn vị tư vấn thuế của doanh nghiệp."
export const CSR_EXECUTIVE_CARD_FOOTER_SUBLINE =
  "Lập đề xuất CSR 1:1 khổ A4 trong 2 phút · 100% tạo cục bộ trên trình duyệt"

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER

const FORBIDDEN_TAX_CLAIMS_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|thuế\s*TNDN|thue\s*TNDN|\bCIT\b|khấu\s*trừ\s*thuế|khau\s*tru\s*thue|giảm\s*thuế|giam\s*thue|miễn\s*thuế|mien\s*thue|ưu\s*đãi\s*thuế|uu\s*dai\s*thue|hoàn\s*thuế|hoan\s*thue/i

const FORBIDDEN_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|PayOS|AER|BIN|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|gemini-|DOS\s*Claw|bốn\s*mắt|bon\s*mat|4\s*lớp|4\s*lop|Đăng\s*nhập\s*bằng\s*DOS\.Me|Dang\s*nhap\s*bang\s*DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|0%\s*giu\s*(?:ho\s*)?tien/i

/** DESIGN.md semantic light palette for crisp 1080x1080 executive pitch PNGs. */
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

export type CsrExecutiveCardMode = "live" | "principle"
export type CsrExecutiveCardFallbackReason = "unavailable" | "empty" | "guard"
export type CsrExecutiveCardTone = "brand" | "neutral"

export interface CsrExecutiveCardInput {
  readonly origin?: string | null
  readonly stats?: CsrExecutiveBriefStats | null
}

export interface CsrExecutiveCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: CsrExecutiveCardTone
}

export interface CsrExecutiveCardPrinciple {
  readonly index: number
  readonly title: string
  readonly body: string
}

export interface CsrExecutiveCardModel {
  readonly width: typeof CSR_EXECUTIVE_CARD_SIZE
  readonly height: typeof CSR_EXECUTIVE_CARD_SIZE
  readonly mode: CsrExecutiveCardMode
  readonly fallbackReason: CsrExecutiveCardFallbackReason | null
  readonly corporateUrl: string
  readonly proposalUrl: string
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: CsrExecutiveCardTone
  readonly title: string
  readonly subtitle: string
  readonly metrics:
    readonly [CsrExecutiveCardMetric, CsrExecutiveCardMetric, CsrExecutiveCardMetric, CsrExecutiveCardMetric] | null
  readonly principles: readonly CsrExecutiveCardPrinciple[] | null
  readonly caveatLines: readonly string[]
  readonly trustLine: string
  readonly disclaimer: string
  readonly footerLine: string
  readonly footerSubline: string
}

const PRINCIPLE_ITEMS: readonly CsrExecutiveCardPrinciple[] = [
  {
    index: 1,
    title: "0% phí nền tảng · Không giữ tiền trung gian",
    body: "Tiền cộng đồng qua VietQR và phần đối ứng chuyển thẳng vào tài khoản ngân hàng riêng của chiến dịch; gói phần mềm CSR (nếu dùng) tính riêng.",
  },
  {
    index: 2,
    title: "Đối soát sao kê công khai từng giao dịch",
    body: "Tách biệt rõ hạn mức cam kết đối ứng và tiền thực nhận trên sao kê; hỗ trợ xuất bộ chứng từ CSV / PDF cho báo cáo ESG và kiểm toán nội bộ.",
  },
  {
    index: 3,
    title: "Hồ sơ minh bạch theo Nghị định 93/2021",
    body: "Chọn chiến dịch đã xác minh, chốt hạn mức 1:1 và lịch đối soát trong 5–7 ngày làm việc; không kèm dữ liệu cá nhân.",
  },
] as const

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
}

function isSafeExecutiveCardText(text: string): boolean {
  if (!text || text.includes("\u2014")) return false
  const cleaned = text.replace(INVISIBLE_CHARS_RE, "")
  const folded = foldAsciiForGuard(cleaned)
  if (detectTextPiiKinds(cleaned).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCode(cleaned) || containsGvCode(folded)) return false
  if (FORBIDDEN_JARGON_RE.test(cleaned) || FORBIDDEN_JARGON_RE.test(folded)) return false
  if (FORBIDDEN_TAX_CLAIMS_RE.test(cleaned) || FORBIDDEN_TAX_CLAIMS_RE.test(folded)) return false
  return true
}

function parsePositiveIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const truncated = Math.trunc(value)
  if (truncated <= 0) return null
  return Math.min(MAX_SAFE_COUNT, truncated)
}

function parseNonNegativeIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  return Math.min(MAX_SAFE_COUNT, Math.trunc(value))
}

function parsePositiveBigIntOrNull(value: CsrExecutiveBriefAmountLike | null | undefined): bigint | null {
  if (typeof value === "bigint") {
    return value > 0n && value <= MAX_VND_BIGINT ? value : null
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? BigInt(value) : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!DECIMAL_UINT_RE.test(trimmed)) return null
    const parsed = BigInt(trimmed)
    return parsed > 0n && parsed <= MAX_VND_BIGINT ? parsed : null
  }
  return null
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatVndSpace(amount: bigint): string {
  const digits = amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return `${digits} ₫`
}

function formatFooterLine(safeOrigin: string): string {
  const host = safeOrigin.replace(/^https:\/\//, "")
  return `${host}${CSR_CORPORATE_PATH} · ${host}${CSR_PROPOSAL_PATH}`
}

function collectModelStrings(model: CsrExecutiveCardModel): string[] {
  return [
    model.corporateUrl,
    model.proposalUrl,
    model.eyebrow,
    model.statusBadgeText,
    model.title,
    model.subtitle,
    ...(model.metrics ? model.metrics.flatMap((m) => [m.label, m.valueText, m.subText]) : []),
    ...(model.principles ? model.principles.flatMap((p) => [p.title, p.body]) : []),
    ...model.caveatLines,
    model.trustLine,
    model.disclaimer,
    model.footerLine,
    model.footerSubline,
  ]
}

function isModelSafe(model: CsrExecutiveCardModel): boolean {
  return (
    isSafeExecutiveCardText(CSR_EXECUTIVE_CARD_FILENAME) && collectModelStrings(model).every(isSafeExecutiveCardText)
  )
}

function buildPrincipleModel(safeOrigin: string, reason: CsrExecutiveCardFallbackReason): CsrExecutiveCardModel {
  const subtitle =
    reason === "unavailable"
      ? "Nguyên tắc tài trợ đối ứng 1:1 minh bạch sao kê luôn áp dụng cho mọi chiến dịch công khai trên Give.vn."
      : reason === "empty"
        ? "Chưa có chiến dịch đối ứng công khai nào đang mở. Nguyên tắc minh bạch luôn áp dụng từ chiến dịch đầu tiên."
        : "Tóm tắt gửi CEO / CFO / Ban CSR về mô hình tài trợ đối ứng 1:1 minh bạch sao kê trên Give.vn."

  return {
    width: CSR_EXECUTIVE_CARD_SIZE,
    height: CSR_EXECUTIVE_CARD_SIZE,
    mode: "principle",
    fallbackReason: reason,
    corporateUrl: `${safeOrigin}${CSR_CORPORATE_PATH}`,
    proposalUrl: `${safeOrigin}${CSR_PROPOSAL_PATH}`,
    eyebrow: CSR_EXECUTIVE_CARD_EYEBROW,
    statusBadgeText: "Nguyên tắc minh bạch",
    statusBadgeTone: "brand",
    title: CSR_EXECUTIVE_CARD_PRINCIPLE_TITLE,
    subtitle,
    metrics: null,
    principles: PRINCIPLE_ITEMS,
    caveatLines: [],
    trustLine: CSR_EXECUTIVE_CARD_TRUST_LINE,
    disclaimer: CSR_EXECUTIVE_CARD_DISCLAIMER,
    footerLine: formatFooterLine(safeOrigin),
    footerSubline: CSR_EXECUTIVE_CARD_FOOTER_SUBLINE,
  }
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * Corporate CSR Executive Pitch Card PNG on `/doanh-nghiep`.
 *
 * - Emits `mode: "principle"` (never fabricating `0 ₫`, `0 chiến dịch`, or
 *   `0 doanh nghiệp`) when `stats` is `null`, missing, or has no matched
 *   public campaigns.
 * - Emits `mode: "live"` with 4 public-aggregate tiles when
 *   `matchedCampaignCount > 0`, rendering `"Chưa có"` for any missing,
 *   malformed, or non-positive aggregate field.
 * - Fails closed to the canonical `https://give.vn` principle card if any
 *   output string violates Decree 13 zero-PII, zero-`GV...`, `#1208` tax
 *   neutrality, plain-language jargon, or zero U+2014 rules.
 */
export function buildCsrExecutiveCardModel(input: CsrExecutiveCardInput = {}): CsrExecutiveCardModel {
  const safeOrigin = sanitizeCsrExecutiveBriefOrigin(input.origin)
  const stats = input.stats ?? null
  const matchedCampaignCount = parsePositiveIntOrNull(stats?.matchedCampaignCount)

  if (!stats || matchedCampaignCount === null) {
    const reason: CsrExecutiveCardFallbackReason =
      stats && parseNonNegativeIntOrNull(stats.matchedCampaignCount) === 0 ? "empty" : "unavailable"
    const principleCandidate = buildPrincipleModel(safeOrigin, reason)
    return isModelSafe(principleCandidate)
      ? principleCandidate
      : buildPrincipleModel(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN, "guard")
  }

  const rawActiveCount = parseNonNegativeIntOrNull(stats.activeCampaignCount)
  const activeCampaignCount = rawActiveCount !== null ? Math.min(matchedCampaignCount, rawActiveCount) : null
  const distinctSponsorCount = parsePositiveIntOrNull(stats.distinctSponsorCount)
  const totalMatchCapVnd = parsePositiveBigIntOrNull(stats.totalMatchCapVnd)
  const totalVerifiedMatchedVnd = parsePositiveBigIntOrNull(stats.totalVerifiedMatchedVnd)
  const isTruncated = stats.isTruncated === true
  const scanLimit = parsePositiveIntOrNull(stats.scanLimit) ?? CSR_EXECUTIVE_BRIEF_DEFAULT_SCAN_LIMIT

  const campaignsMetric: CsrExecutiveCardMetric = {
    label: "CHIẾN DỊCH ĐỐI ỨNG 1:1",
    valueText: formatGroupedInt(matchedCampaignCount),
    subText:
      activeCampaignCount !== null && activeCampaignCount > 0
        ? `${formatGroupedInt(activeCampaignCount)} chiến dịch đang mở`
        : "Đã ghi nhận trên sổ cái công khai",
    tone: "neutral",
  }

  const sponsorsMetric: CsrExecutiveCardMetric =
    distinctSponsorCount !== null
      ? {
          label: "DOANH NGHIỆP ĐỒNG HÀNH",
          valueText: formatGroupedInt(distinctSponsorCount),
          subText: "Doanh nghiệp tài trợ công khai",
          tone: "neutral",
        }
      : {
          label: "DOANH NGHIỆP ĐỒNG HÀNH",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu tổng hợp",
          tone: "neutral",
        }

  const capMetric: CsrExecutiveCardMetric =
    totalMatchCapVnd !== null
      ? {
          label: "TỔNG HẠN MỨC CAM KẾT",
          valueText: formatVndSpace(totalMatchCapVnd),
          subText: "Tách biệt với tiền thực nhận",
          tone: "brand",
        }
      : {
          label: "TỔNG HẠN MỨC CAM KẾT",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu hạn mức",
          tone: "neutral",
        }

  const verifiedMetric: CsrExecutiveCardMetric =
    totalVerifiedMatchedVnd !== null
      ? {
          label: "ĐÃ ĐỐI SOÁT SAO KÊ",
          valueText: formatVndSpace(totalVerifiedMatchedVnd),
          subText: "Theo giao dịch thực nhận công khai",
          tone: "brand",
        }
      : {
          label: "ĐÃ ĐỐI SOÁT SAO KÊ",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu đối soát",
          tone: "neutral",
        }

  const caveatLines = isTruncated
    ? [`Phạm vi tổng hợp: mới tính ${formatGroupedInt(scanLimit)} chiến dịch công khai mới nhất trên hệ thống.`]
    : []

  const liveModel: CsrExecutiveCardModel = {
    width: CSR_EXECUTIVE_CARD_SIZE,
    height: CSR_EXECUTIVE_CARD_SIZE,
    mode: "live",
    fallbackReason: null,
    corporateUrl: `${safeOrigin}${CSR_CORPORATE_PATH}`,
    proposalUrl: `${safeOrigin}${CSR_PROPOSAL_PATH}`,
    eyebrow: CSR_EXECUTIVE_CARD_EYEBROW,
    statusBadgeText: "Số liệu công khai",
    statusBadgeTone: "brand",
    title: CSR_EXECUTIVE_CARD_LIVE_TITLE,
    subtitle: "Tóm tắt gửi CEO / CFO / Ban CSR · Đối soát sao kê công khai và Hồ sơ minh bạch Nghị định 93/2021.",
    metrics: [campaignsMetric, sponsorsMetric, capMetric, verifiedMetric],
    principles: null,
    caveatLines,
    trustLine: CSR_EXECUTIVE_CARD_TRUST_LINE,
    disclaimer: CSR_EXECUTIVE_CARD_DISCLAIMER,
    footerLine: formatFooterLine(safeOrigin),
    footerSubline: CSR_EXECUTIVE_CARD_FOOTER_SUBLINE,
  }

  if (isModelSafe(liveModel)) {
    return liveModel
  }

  const fallback = buildPrincipleModel(safeOrigin, "guard")
  return isModelSafe(fallback) ? fallback : buildPrincipleModel(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN, "guard")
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
  ctx.fillText(safeText, x + padX, y + height / 2 + 1, maxTextWidth)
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
 * Renders the crisp 1080x1080 Corporate CSR Executive Pitch Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro typography
 * via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderCsrExecutiveCardCanvas(canvas: HTMLCanvasElement, model: CsrExecutiveCardModel): boolean {
  const size = CSR_EXECUTIVE_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 64
  const contentW = size - padX * 2

  // 1. Clean white canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 16)

  // 2. Header row: Give wordmark (drawn first for collision bound) + eyebrow + status badge
  const headerY = 48
  const giveStartX = drawGiveBrand(ctx, size - padX, headerY, sansFont)
  const eyebrowW = drawBadge(ctx, model.eyebrow, padX, headerY, {
    bg: CARD_COLORS.primarySoft,
    fg: CARD_COLORS.primary,
    fontSize: 17,
    maxWidth: giveStartX - padX - 16,
    sansFont,
  })
  const statusBadgeX = padX + eyebrowW + 12
  const statusBadgeMaxW = giveStartX - 16 - statusBadgeX
  if (statusBadgeMaxW >= 96) {
    drawBadge(ctx, model.statusBadgeText, statusBadgeX, headerY, {
      bg: CARD_COLORS.surface,
      fg: CARD_COLORS.muted,
      fontSize: 17,
      maxWidth: statusBadgeMaxW,
      sansFont,
    })
  }

  // 3. Headline (max 2 lines) + subtitle (max 2 lines)
  let cursorY = 122
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 38px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.title, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 48
  }

  cursorY += 8
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const subtitleLines = wrapCanvasLines(ctx, model.subtitle, contentW, 2)
  for (const line of subtitleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 28
  }

  // 4. Main content area (2x2 live KPI metrics OR 3 principle panels)
  const bodyTopY = Math.max(cursorY + 26, 286)
  let bodyBottomY = bodyTopY

  if (model.mode === "live" && model.metrics) {
    const colGap = 20
    const rowGap = 20
    const colW = Math.floor((contentW - colGap) / 2)
    const tileH = 166

    model.metrics.forEach((metric, index) => {
      const col = index % 2
      const row = Math.floor(index / 2)
      const x = padX + col * (colW + colGap)
      const y = bodyTopY + row * (tileH + rowGap)
      const isBrand = metric.tone === "brand"
      const fill = isBrand ? CARD_COLORS.primarySoft : CARD_COLORS.surface
      const stroke = isBrand ? undefined : CARD_COLORS.border
      const labelColor = isBrand ? CARD_COLORS.primary : CARD_COLORS.muted
      const valueColor = isBrand ? CARD_COLORS.primary : CARD_COLORS.text

      fillRoundedRect(ctx, x, y, colW, tileH, 10, fill, stroke, 2)

      ctx.textAlign = "left"
      ctx.textBaseline = "top"
      ctx.font = `700 16px ${sansFont}`
      ctx.fillStyle = labelColor
      const labelLine = wrapCanvasLines(ctx, metric.label, colW - 48, 1)[0] ?? metric.label
      ctx.fillText(labelLine, x + 24, y + 24, colW - 48)

      const valueFontSize = metric.valueText.length >= 21 ? 26 : metric.valueText.length >= 16 ? 32 : 40
      const valueOffsetY = valueFontSize === 26 ? 66 : valueFontSize === 32 ? 62 : 58
      ctx.font = `700 ${valueFontSize}px ${sansFont}`
      ctx.fillStyle = valueColor
      ctx.fillText(metric.valueText, x + 24, y + valueOffsetY, colW - 48)

      ctx.font = `500 18px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.muted
      const subLines = wrapCanvasLines(ctx, metric.subText, colW - 48, 2)
      subLines.forEach((line, lineIdx) => {
        ctx.fillText(line, x + 24, y + 114 + lineIdx * 22, colW - 48)
      })
    })

    bodyBottomY = bodyTopY + tileH * 2 + rowGap
  } else {
    const principles = model.principles ?? PRINCIPLE_ITEMS
    const panelH = 122
    const panelGap = 16

    principles.forEach((principle, idx) => {
      const y = bodyTopY + idx * (panelH + panelGap)
      fillRoundedRect(ctx, padX, y, contentW, panelH, 10, CARD_COLORS.surface, CARD_COLORS.border, 2)

      const badgeSize = 44
      const badgeX = padX + 24
      const badgeY = y + Math.floor((panelH - badgeSize) / 2)
      fillRoundedRect(ctx, badgeX, badgeY, badgeSize, badgeSize, 8, CARD_COLORS.primarySoft)
      ctx.fillStyle = CARD_COLORS.primary
      ctx.font = `700 22px ${sansFont}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(String(principle.index), badgeX + badgeSize / 2, badgeY + badgeSize / 2 + 1)

      const textX = badgeX + badgeSize + 20
      const textW = padX + contentW - 24 - textX
      ctx.textAlign = "left"
      ctx.textBaseline = "top"
      ctx.font = `700 23px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.text
      const titleLine = wrapCanvasLines(ctx, principle.title, textW, 1)[0] ?? principle.title
      ctx.fillText(titleLine, textX, y + 20, textW)

      ctx.font = `400 18px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.muted
      const bodyLines = wrapCanvasLines(ctx, principle.body, textW, 2)
      bodyLines.forEach((line, lineIdx) => {
        ctx.fillText(line, textX, y + 56 + lineIdx * 24, textW)
      })
    })

    bodyBottomY = bodyTopY + principles.length * panelH + (principles.length - 1) * panelGap
  }

  // 5. Reserved footer, disclaimer, and trust bands anchored cleanly from bottom
  const footerDividerY = 964
  const disclaimerH = 92
  const disclaimerY = footerDividerY - 14 - disclaimerH
  const trustH = 60
  const trustY = disclaimerY - 12 - trustH

  // Optional truncation caveat line between body and trust band
  if (model.caveatLines.length > 0) {
    const caveatTopY = bodyBottomY + 14
    const caveatAvailH = trustY - 10 - caveatTopY
    if (caveatAvailH >= 44) {
      const caveatLineH = 22
      const caveatPadY = 11
      const maxLines = Math.max(1, Math.floor((caveatAvailH - caveatPadY * 2) / caveatLineH))
      const wrappedCaveats: string[] = []
      ctx.font = `500 17px ${sansFont}`
      for (const raw of model.caveatLines) {
        const remaining = maxLines - wrappedCaveats.length
        if (remaining <= 0) break
        const lines = wrapCanvasLines(ctx, raw, contentW - 44, Math.min(2, remaining))
        wrappedCaveats.push(...lines.slice(0, remaining))
      }
      if (wrappedCaveats.length > 0) {
        const boxH = Math.min(caveatAvailH, wrappedCaveats.length * caveatLineH + caveatPadY * 2)
        fillRoundedRect(ctx, padX, caveatTopY, contentW, boxH, 8, CARD_COLORS.warningSoft)
        ctx.textAlign = "left"
        ctx.textBaseline = "top"
        ctx.fillStyle = CARD_COLORS.warning
        wrappedCaveats.forEach((line, idx) => {
          ctx.fillText(line, padX + 22, caveatTopY + caveatPadY + idx * caveatLineH, contentW - 44)
        })
      }
    }
  }

  // Zero-custody / 0% platform fee trust band
  fillRoundedRect(ctx, padX, trustY, contentW, trustH, 8, CARD_COLORS.primarySoft)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const trustLines = wrapCanvasLines(ctx, model.trustLine, contentW - 44, 2)
  const trustLineH = 22
  const trustTextY = trustY + Math.max(8, Math.floor((trustH - trustLines.length * trustLineH) / 2))
  trustLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 22, trustTextY + idx * trustLineH, contentW - 44)
  })

  // Reserved #1208-neutral disclaimer band
  fillRoundedRect(ctx, padX, disclaimerY, contentW, disclaimerH, 8, CARD_COLORS.surface)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, model.disclaimer, contentW - 44, 3)
  const disclaimerTextY = disclaimerY + Math.max(11, Math.floor((disclaimerH - disclaimerLines.length * 22) / 2))
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 22, disclaimerTextY + idx * 22, contentW - 44)
  })

  // 6. Footer attribution rule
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
  ctx.fillText(model.footerLine, size / 2, footerDividerY + 20, contentW)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, size / 2, footerDividerY + 54, contentW)
  ctx.textAlign = "left"

  return true
}
