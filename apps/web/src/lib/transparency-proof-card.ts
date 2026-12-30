import { qrMatrixToSvgPath } from "./campaign-poster"
import type { CampaignType } from "./campaigns"
import {
  canvasToPngBlob,
  drawQrMatrix,
  resolveCanvasSansFont,
  waitForCanvasFonts,
  wrapCanvasLines,
} from "./canvas-cards"
import { formatVnd, progressPercent } from "./format"
import { encodeQrMatrix, truncateCodePoints, type QrMatrix } from "./viral-sharing"

/**
 * Pure browser-local Live Transparency Proof Card engine (Give v103D — DOS/Give#1414).
 *
 * Privacy, security & architecture invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Supabase, or AI SDK imports;
 *   zero network requests; zero server uploads.
 * - Strict Decree 13 compliance: ZERO donor PII and ZERO bank account numbers on
 *   the card. Any accidental phone number, bank account / CCCD digit sequence,
 *   email address, or URL credential/query in title/organizer text is redacted.
 * - Non-payment QR only: QR matrix encodes strictly the public `/sao-ke` verification
 *   page (`https://give.vn/chien-dich/<slug>/sao-ke`) or `/trai-nghiem/<slug>` for
 *   sample campaigns — NEVER VietQR (`000201...`) or transfer instructions.
 * - Never fabricates financial figures: omits totals gracefully when `raisedVnd`
 *   is missing or non-finite, and reserves "đối chiếu sao kê ngân hàng" strictly
 *   for verified positive-inflow `give` campaigns.
 * - Strict XML escaping on every dynamic string interpolated into SVG markup.
 */

export type TransparencyProofCardFormat = "square" | "story"

export interface TransparencyProofCardFormatSpec {
  readonly id: TransparencyProofCardFormat
  readonly label: string
  readonly shortLabel: string
  readonly width: number
  readonly height: number
  readonly description: string
}

export const TRANSPARENCY_PROOF_CARD_FORMATS: Record<TransparencyProofCardFormat, TransparencyProofCardFormatSpec> = {
  square: {
    id: "square",
    label: "1:1 (Zalo / Facebook)",
    shortLabel: "1:1",
    width: 1080,
    height: 1080,
    description: "Bài đăng Facebook, nhóm Zalo, tin nhắn",
  },
  story: {
    id: "story",
    label: "9:16 (Story / Reels)",
    shortLabel: "9:16",
    width: 1080,
    height: 1920,
    description: "Story Facebook, Zalo Khoảnh khắc, TikTok, Reels",
  },
}

export const TRANSPARENCY_PROOF_CARD_FORMAT_LIST: readonly TransparencyProofCardFormatSpec[] = [
  TRANSPARENCY_PROOF_CARD_FORMATS.square,
  TRANSPARENCY_PROOF_CARD_FORMATS.story,
]

export const TRANSPARENCY_PLATFORM_TRUST_LINE = "0% phí nền tảng · Sao kê công khai"
export const TRANSPARENCY_QR_NON_PAYMENT_CAPTION = "Quét để xem sao kê công khai — không phải mã chuyển tiền"
export const TRANSPARENCY_CHECKER_FOOTER = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const TRANSPARENCY_NON_CUSTODY_SUBLINE = "Give không giữ tiền · 0% phí nền tảng"
export const TRANSPARENCY_SAMPLE_BADGE = "Dự án mẫu"
export const TRANSPARENCY_TOTALS_PENDING_COPY = "Sao kê công khai đang được cập nhật trực tiếp trên Give.vn"
export const TRANSPARENCY_DECREE_13_NOTE = "Không hiển thị thông tin cá nhân & số tài khoản"

const VERIFIED_BANK_STATEMENT_BADGE = "Sao kê đối chiếu ngân hàng"
const DEFAULT_ORIGIN = "https://give.vn"
const SVG_SANS_FONT = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")

/** Light editorial palette aligned with DESIGN.md Section 4 & `canvas-cards.ts`. */
const CARD_PALETTE = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  ink: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
  accent: "#C2410C",
  accentSoft: "#FFF7ED",
  warning: "#B45309",
  warningSoft: "#FEF3C7",
  white: "#FFFFFF",
} as const

export interface TransparencyProofCardInput {
  slug: string
  title: string
  organizerName?: string | null
  organizerVerified?: boolean
  campaignType?: CampaignType
  /** Exact verified bank-reconciled total in VND, or null/undefined if unknown (never fabricated). */
  raisedVnd?: number | null
  /** Campaign funding goal in VND, or null/undefined if unknown. */
  goalVnd?: number | null
  /** Optional supporters/backers count (only shown when finite > 0). */
  supportersCount?: number | null
  /** Optional reconciled statement entries count (only shown when finite > 0). */
  reconciledCount?: number | null
  /** Output of `verifiedStatementLabel()` (`"Sao kê đối chiếu ngân hàng"` only when `paid_amount > 0` and 0 unexplained outflows). */
  verifiedStatementBadge?: string | null
  /** Toggle progress bar & percentage display (respects `display_options.progress_bar`). */
  showProgressBar?: boolean
  /** Explicitly marks demo/sample campaigns with a `"Dự án mẫu"` badge and `/trai-nghiem/<slug>` link. */
  isSample?: boolean
  /** Canonical http(s) origin; defaults to `https://give.vn`. */
  origin?: string
}

export interface TransparencyProofCardModel {
  readonly slug: string
  readonly title: string
  readonly organizerName: string | null
  readonly organizerVerified: boolean
  readonly campaignType: CampaignType
  readonly typeBadge: string
  readonly isSample: boolean
  readonly sampleBadge: string | null
  readonly raisedVnd: number | null
  readonly raisedText: string | null
  readonly totalsEyebrow: string
  readonly raisedLabel: string
  readonly goalVnd: number | null
  readonly goalText: string | null
  readonly percent: number | null
  readonly showProgressBar: boolean
  readonly supportersText: string | null
  readonly reconciledText: string | null
  readonly trustLine: string
  readonly verificationUrl: string
  readonly shortVerificationUrl: string
  readonly qr: QrMatrix
  readonly qrCaption: string
  readonly privacyNote: string
  readonly footerCta: string
  readonly footerSubline: string
}

// ---------------------------------------------------------------------------
// Decree 13 Privacy Scrubbing & XML Safety
// ---------------------------------------------------------------------------

/** Strictly XML-escapes every dynamic character interpolated into SVG markup. */
export function escapeSvgXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function stripControlChars(raw: string): string {
  let out = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    out += raw[i]
  }
  return out.replace(/\s+/g, " ").trim()
}

// Linear-time email regex aligned with `apps/web/src/lib/pii-guard.ts` (zero quadratic backtracking).
const EMAIL_REGEX = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g
const LABELED_PII_NUMBER_RE =
  /(?<![\p{L}0-9])(số\s+tài\s+khoản|tài\s+khoản|STK|số\s*TK|so\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐT)(?:\s*[:#.\-=])?\s*(\d(?:[\s.-]?\d){7,19})(?![A-Za-z0-9]|\.\d)/giu
const VN_PHONE_RE =
  /(?<![A-Za-z0-9*]|\d\.)(?:\+?84[\s.-]?|0)(?:[35789][\s.-]?\d(?:[\s.-]?\d){7}|2\d(?:[\s.-]?\d){8})(?![A-Za-z0-9]|\.\d)/g
const CONTIGUOUS_DIGITS_RE = /(?<![A-Za-z0-9*]|\d\.)\d{8,19}(?![A-Za-z0-9]|\.\d)/g
const GROUPED_DIGITS_RE = /(?<![A-Za-z0-9*]|\d\.)\d{2,6}(?:[\s.-]\d{2,6}){1,5}(?![A-Za-z0-9]|\.\d)/g

const CURRENCY_SUFFIX_REGEX = /^\s*(?:₫|(?:vn[dđ]|đồng|dong|đ)(?![\p{L}0-9]))/iu
const PII_OR_BANK_PREFIX_RE =
  /(?:^|[^\p{L}0-9])(?:số\s+tài\s+khoản|tài\s+khoản|STK|TK|ACC|CCCD|CMND|SĐT|SDT|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)[\s,:#.\-=]{0,4}$/iu
const YEAR_RANGE_RE = /^(?:19|20)\d{2}[\s–-](?:19|20)\d{2}$/
const FORMATTED_DATE_RE = /^(?:\d{1,2}[.-]\d{1,2}[.-](?:19|20)\d{2}|(?:19|20)\d{2}[.-]\d{1,2}[.-]\d{1,2})$/
const FORMATTED_VND_DOTS_RE = /^[1-9]\d{0,2}(?:\.\d{3}){2,}$/
const VN_INTL_PHONE_DIGITS_RE = /^84(?:[35789]\d{8}|2\d{9})$/

function isExemptUnlabeledCurrency(match: string, offset: number, full: string): boolean {
  const trailing = full.slice(offset + match.length)
  if (!CURRENCY_SUFFIX_REGEX.test(trailing)) return false
  const prefix = full.slice(Math.max(0, offset - 40), offset)
  if (PII_OR_BANK_PREFIX_RE.test(prefix)) return false
  if (match.startsWith("+") || match.startsWith("0")) return false
  const digits = match.replace(/\D/g, "")
  if (digits.length < 9 || digits.length > 12) return false
  if (VN_INTL_PHONE_DIGITS_RE.test(digits) && !digits.endsWith("000000")) return false
  return true
}

function stripInternalJargon(raw: string): string {
  return raw
    .replace(/(?<![\p{L}\p{N}_.-])DOSafe(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "cảnh báo cộng đồng")
    .replace(/\bDOS\s*Claw\b/gi, "trợ lý tự động")
    .replace(/(?<![\p{L}\p{N}_.-])NAPAS(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "ngân hàng Việt Nam")
    .replace(/(?<![\p{L}\p{N}_.-])BIN(?![\p{L}\p{N}_-]|\.[a-z0-9])/gu, "mã ngân hàng")
    .replace(/(?<![\p{L}\p{N}_.-])Tingee(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "đối soát ngân hàng")
    .replace(/(?<![\p{L}\p{N}_.-])AER(?![\p{L}\p{N}_-]|\.[a-z0-9])/gu, "chứng từ giải ngân")
    .replace(/\bgemini-[a-z0-9.-]+/gi, "tự động")
    .replace(/\s{2,}/g, " ")
    .trim()
}

/**
 * Scrubs raw emails, phone numbers, 8–19 digit bank account numbers / CCCDs,
 * URL query/credentials, and internal jargon in strictly linear time so ZERO
 * donor PII or bank account numbers can ever appear on a Transparency Proof Card,
 * while preserving ordinary year ranges (`2026-2027`), dates, and VND amounts.
 */
export function scrubProofCardText(raw: string | null | undefined, maxChars = 140): string {
  if (!raw) return ""
  let text = stripControlChars(raw)
  if (!text) return ""

  // 1. Strip raw URLs down to safe hostname
  if (text.includes("://")) {
    text = text.replace(/https?:\/\/[^\s<>"')\]}]+/gi, (match) => {
      try {
        const parsed = new URL(match)
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return ""
        return parsed.hostname.replace(/^www\./i, "")
      } catch {
        return ""
      }
    })
  }

  // 2. Redact email addresses (linear-time, guarded by `@`)
  if (text.includes("@")) {
    text = text.replace(EMAIL_REGEX, "[đã ẩn]")
  }

  // 3. Redact bracketed Vietnamese landlines e.g. "(024) 3812 3456"
  text = text.replace(BRACKETED_VN_LANDLINE_RE, "[đã ẩn]")

  // 4. Redact explicitly labeled accounts/CCCDs/phones even when glued ("STK19034567890123") or ending with "."
  text = text.replace(LABELED_PII_NUMBER_RE, (_full, label: string) => `${label} [đã ẩn]`)

  // 5. Redact Vietnamese phone numbers (contiguous or grouped)
  text = text.replace(VN_PHONE_RE, (match, offset: number, full: string) => {
    if (isExemptUnlabeledCurrency(match, offset, full)) return match
    return "[đã ẩn]"
  })

  // 6. Redact contiguous 8–19 digit bank accounts / CCCD (handles trailing sentence period ".")
  text = text.replace(CONTIGUOUS_DIGITS_RE, (match, offset: number, full: string) => {
    if (isExemptUnlabeledCurrency(match, offset, full)) return match
    return "[đã ẩn]"
  })

  // 7. Redact space/dash/dot-grouped 8–19 digit accounts / CCCD while preserving year ranges, dates & formatted VND
  text = text.replace(GROUPED_DIGITS_RE, (match, offset: number, full: string) => {
    const prefix = full.slice(Math.max(0, offset - 40), offset)
    const hasPiiPrefix = PII_OR_BANK_PREFIX_RE.test(prefix)
    if (!hasPiiPrefix) {
      if (YEAR_RANGE_RE.test(match) || FORMATTED_DATE_RE.test(match) || FORMATTED_VND_DOTS_RE.test(match)) {
        return match
      }
    }
    const digits = match.replace(/\D/g, "")
    if (digits.length < 8 || digits.length > 19) return match
    return "[đã ẩn]"
  })

  // Collapse repeated redaction tokens cleanly
  text = stripInternalJargon(text.replace(/(?:\[đã ẩn\](?:\s*[-·,:;/]?\s*)?){2,}/g, "[đã ẩn] "))

  return truncateCodePoints(text, maxChars)
}

function resolveSafeOrigin(origin?: string | null): string {
  if (!origin) return DEFAULT_ORIGIN
  try {
    const parsed = new URL(origin)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : DEFAULT_ORIGIN
  } catch {
    return DEFAULT_ORIGIN
  }
}

function sanitizeCampaignSlug(rawSlug: string): string {
  const cleaned = rawSlug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return cleaned.slice(0, 80)
}

/**
 * Builds the strict public verification URL encoded into the card QR:
 * - Real campaign: `<origin>/chien-dich/<slug>/sao-ke`
 * - Sample campaign (`isSample: true`): `<origin>/trai-nghiem/<slug>`
 */
export function buildTransparencyVerificationUrl(
  slug: string,
  options: { isSample?: boolean; origin?: string } = {}
): { url: string; shortUrl: string } {
  const baseOrigin = resolveSafeOrigin(options.origin)
  const safeSlug = sanitizeCampaignSlug(slug)
  const path = safeSlug
    ? options.isSample
      ? `/trai-nghiem/${encodeURIComponent(safeSlug)}`
      : `/chien-dich/${encodeURIComponent(safeSlug)}/sao-ke`
    : "/kiem-tra"
  const url = `${baseOrigin}${path}`
  try {
    const parsed = new URL(url)
    return { url, shortUrl: `${parsed.host}${parsed.pathname}` }
  } catch {
    return { url: `${DEFAULT_ORIGIN}${path}`, shortUrl: `give.vn${path}` }
  }
}

/** Builds a clean, safe export filename for PNG or SVG downloads. */
export function buildTransparencyProofCardFilename(
  slug: string,
  format: TransparencyProofCardFormat,
  ext: "png" | "svg"
): string {
  const safeSlug = sanitizeCampaignSlug(slug) || "chien-dich"
  const ratio = format === "story" ? "9x16" : "1x1"
  return `give-the-minh-bach-${safeSlug}-${ratio}.${ext}`
}

// ---------------------------------------------------------------------------
// Card Model Builder
// ---------------------------------------------------------------------------

export function buildTransparencyProofCardModel(input: TransparencyProofCardInput): TransparencyProofCardModel {
  const isSample = Boolean(input.isSample)
  const campaignType: CampaignType = input.campaignType === "back" ? "back" : "give"
  const safeSlug = sanitizeCampaignSlug(input.slug)
  const title = scrubProofCardText(input.title, 110) || "Chiến dịch minh bạch trên Give.vn"
  const rawOrg = scrubProofCardText(input.organizerName, 64)
  const organizerName = rawOrg || null

  const validRaised =
    typeof input.raisedVnd === "number" && Number.isFinite(input.raisedVnd) && input.raisedVnd >= 0
      ? Math.round(input.raisedVnd)
      : null
  const validGoal =
    typeof input.goalVnd === "number" && Number.isFinite(input.goalVnd) && input.goalVnd > 0
      ? Math.round(input.goalVnd)
      : null

  const raisedText = validRaised !== null ? formatVnd(validRaised) : null
  const goalText = validGoal !== null ? formatVnd(validGoal) : null
  const percent = validRaised !== null && validGoal !== null ? progressPercent(validRaised, validGoal) : null

  const validSupporters =
    typeof input.supportersCount === "number" && Number.isFinite(input.supportersCount) && input.supportersCount > 0
      ? Math.round(input.supportersCount)
      : null
  const supportersText =
    validSupporters !== null
      ? `${COUNT_FORMAT.format(validSupporters)} ${campaignType === "give" ? "lượt ủng hộ" : "người đồng hành"}`
      : null

  const validReconciled =
    typeof input.reconciledCount === "number" && Number.isFinite(input.reconciledCount) && input.reconciledCount > 0
      ? Math.round(input.reconciledCount)
      : null
  const reconciledText =
    validReconciled !== null ? `${COUNT_FORMAT.format(validReconciled)} giao dịch đã đối chiếu` : null

  // Reserve bank-reconciled claims strictly for verified positive-inflow `give` campaigns.
  const isBankReconciledGive =
    !isSample &&
    campaignType === "give" &&
    validRaised !== null &&
    validRaised > 0 &&
    (input.verifiedStatementBadge === VERIFIED_BANK_STATEMENT_BADGE ||
      (input.verifiedStatementBadge === undefined && validReconciled !== null && validReconciled > 0))

  const totalsEyebrow = isSample
    ? "SỐ LIỆU MINH HỌA · DỰ ÁN MẪU"
    : validRaised === null
      ? "SAO KÊ CÔNG KHAI TRÊN GIVE.VN"
      : campaignType === "back"
        ? "SỐ TIỀN CAM KẾT CÔNG KHAI"
        : isBankReconciledGive
          ? "SỐ LIỆU ĐỐI CHIẾU SAO KÊ NGÂN HÀNG"
          : "SAO KÊ CÔNG KHAI TRÊN GIVE.VN"

  const raisedLabel = isSample
    ? campaignType === "give"
      ? "Đã nhận minh họa"
      : "Đã cam kết minh họa"
    : campaignType === "back"
      ? "Đã cam kết công khai"
      : isBankReconciledGive
        ? "Đã nhận đối chiếu sao kê"
        : "Đã ghi nhận công khai"

  const { url: verificationUrl, shortUrl: shortVerificationUrl } = buildTransparencyVerificationUrl(safeSlug, {
    isSample,
    origin: input.origin,
  })
  const qr = encodeQrMatrix(verificationUrl)

  return {
    slug: safeSlug,
    title,
    organizerName,
    organizerVerified: Boolean(input.organizerVerified),
    campaignType,
    typeBadge: campaignType === "give" ? "Từ thiện" : "Dự án sáng tạo",
    isSample,
    sampleBadge: isSample ? TRANSPARENCY_SAMPLE_BADGE : null,
    raisedVnd: validRaised,
    raisedText,
    totalsEyebrow,
    raisedLabel,
    goalVnd: validGoal,
    goalText,
    percent,
    showProgressBar: input.showProgressBar !== false && percent !== null,
    supportersText,
    reconciledText,
    trustLine: TRANSPARENCY_PLATFORM_TRUST_LINE,
    verificationUrl,
    shortVerificationUrl,
    qr,
    qrCaption: TRANSPARENCY_QR_NON_PAYMENT_CAPTION,
    privacyNote: TRANSPARENCY_DECREE_13_NOTE,
    footerCta: TRANSPARENCY_CHECKER_FOOTER,
    footerSubline: TRANSPARENCY_NON_CUSTODY_SUBLINE,
  }
}

// ---------------------------------------------------------------------------
// Pure SVG Renderer (DOM-free & Unit-Testable)
// ---------------------------------------------------------------------------

function appendSingleEllipsis(text: string, maxChars: number): string {
  const trimmed = text.replace(/…+$/, "").trimEnd()
  if (Array.from(trimmed).length < maxChars) {
    return `${trimmed}…`
  }
  return truncateCodePoints(trimmed, maxChars)
}

function wrapSvgLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean)
  if (words.length === 0 || maxLines <= 0) return []

  const lines: string[] = []
  let current = ""

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (Array.from(candidate).length <= maxCharsPerLine) {
      current = candidate
      continue
    }
    if (current) {
      lines.push(current)
      current = word
    } else {
      lines.push(truncateCodePoints(word, maxCharsPerLine))
      current = ""
    }
    if (lines.length === maxLines) {
      lines[maxLines - 1] = appendSingleEllipsis(lines[maxLines - 1]!, maxCharsPerLine)
      return lines
    }
  }

  if (current) {
    if (lines.length < maxLines) {
      lines.push(truncateCodePoints(current, maxCharsPerLine))
    } else {
      lines[maxLines - 1] = appendSingleEllipsis(lines[maxLines - 1]!, maxCharsPerLine)
    }
  }

  return lines
}

function estimateBadgeWidth(label: string, fontSize: number, padX = 20): number {
  const charCount = Array.from(label).length
  return Math.max(100, Math.ceil(charCount * fontSize * 0.58 + padX * 2))
}

function renderSvgBadge(
  label: string,
  x: number,
  y: number,
  opts: { bg: string; fg: string; fontSize?: number; height?: number; padX?: number }
): { markup: string; width: number } {
  const fontSize = opts.fontSize ?? 22
  const height = opts.height ?? 44
  const padX = opts.padX ?? 20
  const width = estimateBadgeWidth(label, fontSize, padX)
  const textY = y + height / 2 + fontSize * 0.34
  const markup = [
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="${opts.bg}"/>`,
    `<text x="${x + width / 2}" y="${textY.toFixed(1)}" text-anchor="middle" font-family="${escapeSvgXml(SVG_SANS_FONT)}" font-size="${fontSize}" font-weight="700" fill="${opts.fg}">${escapeSvgXml(label)}</text>`,
  ].join("")
  return { markup, width }
}

function renderSvgQrBlock(matrix: QrMatrix, x: number, y: number, boxSize: number): string {
  const path = qrMatrixToSvgPath(matrix)
  if (!path || matrix.size <= 0) return ""
  const scale = boxSize / matrix.size
  return [
    `<rect x="${x - 14}" y="${y - 14}" width="${boxSize + 28}" height="${boxSize + 28}" rx="10" fill="${CARD_PALETTE.white}" stroke="${CARD_PALETTE.border}" stroke-width="2"/>`,
    `<rect x="${x}" y="${y}" width="${boxSize}" height="${boxSize}" fill="${CARD_PALETTE.white}"/>`,
    `<g transform="translate(${x} ${y}) scale(${scale.toFixed(6)})"><path d="${path}" fill="${CARD_PALETTE.ink}"/></g>`,
  ].join("")
}

function computeTotalsBoxHeight(model: TransparencyProofCardModel, isStory: boolean): number {
  if (model.raisedText !== null) {
    if (isStory) {
      if (model.showProgressBar) return model.reconciledText ? 280 : 244
      return model.reconciledText ? 244 : 204
    }
    return model.showProgressBar ? 202 : 164
  }
  if (isStory) return model.goalText ? 212 : 172
  return model.goalText ? 192 : 152
}

/**
 * Renders the Live Transparency Proof Card as a crisp, standalone, XSS-safe
 * SVG string (`1080×1080` for `"square"`, `1080×1920` for `"story"`).
 */
export function renderTransparencyProofCardSvg(
  model: TransparencyProofCardModel,
  format: TransparencyProofCardFormat = "square"
): string {
  const spec = TRANSPARENCY_PROOF_CARD_FORMATS[format] ?? TRANSPARENCY_PROOF_CARD_FORMATS.square
  const { width, height } = spec
  const isStory = format === "story"
  const isGive = model.campaignType === "give"
  const topBarFill = isGive ? CARD_PALETTE.primary : CARD_PALETTE.accent
  const typeBg = isGive ? CARD_PALETTE.primarySoft : CARD_PALETTE.accentSoft
  const typeFg = isGive ? CARD_PALETTE.primary : CARD_PALETTE.accent
  const padX = 68
  const contentW = width - padX * 2
  const fontAttr = escapeSvgXml(SVG_SANS_FONT)

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeSvgXml(`Thẻ minh bạch Give.vn: ${model.title}`)}">`,
    `<rect width="${width}" height="${height}" fill="${CARD_PALETTE.bg}"/>`,
    `<rect width="${width}" height="16" fill="${topBarFill}"/>`,
  ]

  // 1. Header Row: Badges left + Give.vn brand right
  const headerY = isStory ? 68 : 48
  const proofBadge = renderSvgBadge("Thẻ minh bạch", padX, headerY, {
    bg: CARD_PALETTE.primarySoft,
    fg: CARD_PALETTE.primary,
    fontSize: 22,
    height: 44,
  })
  parts.push(proofBadge.markup)

  const nextBadgeX = padX + proofBadge.width + 12
  if (model.sampleBadge) {
    const samplePill = renderSvgBadge(model.sampleBadge, nextBadgeX, headerY, {
      bg: CARD_PALETTE.warningSoft,
      fg: CARD_PALETTE.warning,
      fontSize: 22,
      height: 44,
    })
    parts.push(samplePill.markup)
  } else {
    const typePill = renderSvgBadge(model.typeBadge, nextBadgeX, headerY, {
      bg: typeBg,
      fg: typeFg,
      fontSize: 22,
      height: 44,
    })
    parts.push(typePill.markup)
  }

  // Give.vn brand mark (top right)
  const markX = width - padX - 168
  parts.push(
    `<rect x="${markX}" y="${headerY}" width="44" height="44" rx="8" fill="${CARD_PALETTE.primary}"/>`,
    `<text x="${markX + 22}" y="${headerY + 31}" text-anchor="middle" font-family="${fontAttr}" font-size="27" font-weight="700" fill="${CARD_PALETTE.white}">G</text>`,
    `<text x="${markX + 56}" y="${headerY + 32}" font-family="${fontAttr}" font-size="30" font-weight="700" fill="${CARD_PALETTE.ink}">Give.vn</text>`
  )

  // 2. Campaign Title & Organizer
  let cursorY = isStory ? 168 : 132
  const titleFontSize = isStory ? 50 : 40
  const titleLineStep = isStory ? 64 : 52
  const titleLines = wrapSvgLines(model.title, isStory ? 30 : 36, isStory ? 3 : 2)
  for (const line of titleLines) {
    parts.push(
      `<text x="${padX}" y="${cursorY + titleFontSize * 0.85}" font-family="${fontAttr}" font-size="${titleFontSize}" font-weight="700" fill="${CARD_PALETTE.ink}">${escapeSvgXml(line)}</text>`
    )
    cursorY += titleLineStep
  }

  if (model.organizerName) {
    cursorY += isStory ? 14 : 8
    const orgSuffix = model.organizerVerified ? " · Đã xác minh" : ""
    const orgText = truncateCodePoints(`${model.organizerName}${orgSuffix}`, isStory ? 58 : 62)
    parts.push(
      `<text x="${padX}" y="${cursorY + 24}" font-family="${fontAttr}" font-size="${isStory ? 26 : 23}" font-weight="500" fill="${CARD_PALETTE.muted}">${escapeSvgXml(orgText)}</text>`
    )
    cursorY += isStory ? 44 : 36
  }

  // 3. Verified Totals Panel
  cursorY += isStory ? 32 : 18
  const totalsH = computeTotalsBoxHeight(model, isStory)

  parts.push(
    `<rect x="${padX}" y="${cursorY}" width="${contentW}" height="${totalsH}" rx="12" fill="${CARD_PALETTE.surface}" stroke="${CARD_PALETTE.border}" stroke-width="2"/>`
  )

  const innerX = padX + 32
  const innerW = contentW - 64

  parts.push(
    `<text x="${innerX}" y="${cursorY + 40}" font-family="${fontAttr}" font-size="18" font-weight="700" letter-spacing="0.6" fill="${CARD_PALETTE.primary}">${escapeSvgXml(model.totalsEyebrow)}</text>`
  )

  if (model.raisedText !== null) {
    const figureY = cursorY + (isStory ? 108 : 94)
    parts.push(
      `<text x="${innerX}" y="${figureY}" font-family="${fontAttr}" font-size="${isStory ? 54 : 44}" font-weight="700" fill="${CARD_PALETTE.ink}">${escapeSvgXml(model.raisedText)}</text>`
    )
    if (model.showProgressBar && model.percent !== null) {
      parts.push(
        `<text x="${innerX + innerW}" y="${figureY}" text-anchor="end" font-family="${fontAttr}" font-size="${isStory ? 44 : 36}" font-weight="700" fill="${CARD_PALETTE.primary}">${escapeSvgXml(`${model.percent}%`)}</text>`
      )
    }

    const metaParts: string[] = [model.raisedLabel]
    if (model.goalText) metaParts.push(`Mục tiêu ${model.goalText}`)
    if (model.supportersText) metaParts.push(model.supportersText)
    const metaLine = truncateCodePoints(metaParts.join(" · "), isStory ? 66 : 72)
    parts.push(
      `<text x="${innerX}" y="${figureY + (isStory ? 44 : 36)}" font-family="${fontAttr}" font-size="${isStory ? 23 : 20}" font-weight="500" fill="${CARD_PALETTE.muted}">${escapeSvgXml(metaLine)}</text>`
    )

    if (model.showProgressBar && model.percent !== null) {
      const barY = figureY + (isStory ? 72 : 64)
      const barH = 16
      const clamped = Math.max(0, Math.min(100, model.percent))
      const fillW = Math.round((innerW * clamped) / 100)
      parts.push(
        `<rect x="${innerX}" y="${barY}" width="${innerW}" height="${barH}" rx="6" fill="${CARD_PALETTE.border}"/>`
      )
      if (fillW > 0) {
        parts.push(
          `<rect x="${innerX}" y="${barY}" width="${Math.max(14, fillW)}" height="${barH}" rx="6" fill="${CARD_PALETTE.primary}"/>`
        )
      }
      if (isStory && model.reconciledText) {
        parts.push(
          `<text x="${innerX}" y="${barY + 48}" font-family="${fontAttr}" font-size="20" font-weight="500" fill="${CARD_PALETTE.muted}">${escapeSvgXml(model.reconciledText)}</text>`
        )
      }
    } else if (isStory && model.reconciledText) {
      parts.push(
        `<text x="${innerX}" y="${figureY + 86}" font-family="${fontAttr}" font-size="20" font-weight="500" fill="${CARD_PALETTE.muted}">${escapeSvgXml(model.reconciledText)}</text>`
      )
    }
  } else {
    const pendingLines = wrapSvgLines(TRANSPARENCY_TOTALS_PENDING_COPY, isStory ? 44 : 52, 2)
    const pendingStartY = cursorY + 86
    const pendingStep = isStory ? 40 : 34
    pendingLines.forEach((line, idx) => {
      parts.push(
        `<text x="${innerX}" y="${pendingStartY + idx * pendingStep}" font-family="${fontAttr}" font-size="${isStory ? 28 : 24}" font-weight="600" fill="${CARD_PALETTE.ink}">${escapeSvgXml(line)}</text>`
      )
    })
    if (model.goalText) {
      const goalY = pendingStartY + Math.max(1, pendingLines.length - 1) * pendingStep + (isStory ? 46 : 38)
      parts.push(
        `<text x="${innerX}" y="${goalY}" font-family="${fontAttr}" font-size="20" font-weight="500" fill="${CARD_PALETTE.muted}">${escapeSvgXml(`Mục tiêu: ${model.goalText}`)}</text>`
      )
    }
  }

  // 4. Platform Trust Pill (`0% phí nền tảng · Sao kê công khai`)
  cursorY += totalsH + (isStory ? 28 : 18)
  const trustH = isStory ? 68 : 54
  parts.push(
    `<rect x="${padX}" y="${cursorY}" width="${contentW}" height="${trustH}" rx="10" fill="${CARD_PALETTE.primarySoft}"/>`
  )
  parts.push(
    `<text x="${width / 2}" y="${cursorY + trustH / 2 + 8}" text-anchor="middle" font-family="${fontAttr}" font-size="${isStory ? 25 : 22}" font-weight="700" fill="${CARD_PALETTE.primary}">${escapeSvgXml(model.trustLine)}</text>`
  )

  // 5. Public Statement QR Verification Panel (STRICTLY non-payment)
  cursorY += trustH + (isStory ? 32 : 18)
  const footerH = isStory ? 148 : 108
  const footerY = height - footerH
  const qrPanelH = Math.max(240, footerY - cursorY - (isStory ? 32 : 18))

  parts.push(
    `<rect x="${padX}" y="${cursorY}" width="${contentW}" height="${qrPanelH}" rx="12" fill="${CARD_PALETTE.surface}" stroke="${CARD_PALETTE.border}" stroke-width="2"/>`
  )

  if (isStory) {
    const qrBoxSize = Math.min(440, Math.max(280, qrPanelH - 340))
    const qrX = Math.floor((width - qrBoxSize) / 2)
    const qrY = cursorY + 56
    parts.push(renderSvgQrBlock(model.qr, qrX, qrY, qrBoxSize))

    let textY = qrY + qrBoxSize + 64
    const captionLines = wrapSvgLines(model.qrCaption, 34, 2)
    captionLines.forEach((line, idx) => {
      parts.push(
        `<text x="${width / 2}" y="${textY + idx * 42}" text-anchor="middle" font-family="${fontAttr}" font-size="30" font-weight="700" fill="${CARD_PALETTE.ink}">${escapeSvgXml(line)}</text>`
      )
    })
    textY += captionLines.length * 42 + 22

    const shortUrlDisplay = truncateCodePoints(model.shortVerificationUrl, 52)
    parts.push(
      `<text x="${width / 2}" y="${textY}" text-anchor="middle" font-family="${fontAttr}" font-size="25" font-weight="600" fill="${CARD_PALETTE.primary}">${escapeSvgXml(shortUrlDisplay)}</text>`
    )
    parts.push(
      `<text x="${width / 2}" y="${textY + 46}" text-anchor="middle" font-family="${fontAttr}" font-size="21" font-weight="500" fill="${CARD_PALETTE.muted}">${escapeSvgXml(model.privacyNote)}</text>`
    )
  } else {
    const qrBoxSize = Math.min(230, Math.max(180, qrPanelH - 64))
    const qrX = padX + 42
    const qrY = Math.floor(cursorY + (qrPanelH - qrBoxSize) / 2)
    parts.push(renderSvgQrBlock(model.qr, qrX, qrY, qrBoxSize))

    const textX = qrX + qrBoxSize + 44
    let ty = qrY + 22
    parts.push(
      `<text x="${textX}" y="${ty}" font-family="${fontAttr}" font-size="18" font-weight="700" letter-spacing="0.6" fill="${CARD_PALETTE.primary}">MÃ QR ĐỐI CHIẾU SAO KÊ</text>`
    )
    ty += 42
    const captionLines = wrapSvgLines(model.qrCaption, 30, 3)
    captionLines.forEach((line, idx) => {
      parts.push(
        `<text x="${textX}" y="${ty + idx * 34}" font-family="${fontAttr}" font-size="25" font-weight="700" fill="${CARD_PALETTE.ink}">${escapeSvgXml(line)}</text>`
      )
    })
    ty += captionLines.length * 34 + 20

    const shortUrlDisplay = truncateCodePoints(model.shortVerificationUrl, 52)
    parts.push(
      `<text x="${textX}" y="${ty}" font-family="${fontAttr}" font-size="19" font-weight="600" fill="${CARD_PALETTE.primary}">${escapeSvgXml(shortUrlDisplay)}</text>`
    )
    parts.push(
      `<text x="${textX}" y="${ty + 34}" font-family="${fontAttr}" font-size="18" font-weight="500" fill="${CARD_PALETTE.muted}">${escapeSvgXml(truncateCodePoints(model.privacyNote, 52))}</text>`
    )
  }

  // 6. Growth Loop Footer (`Kiểm tra độ tin cậy tại give.vn/kiem-tra`)
  parts.push(
    `<rect x="0" y="${footerY}" width="${width}" height="${footerH}" fill="${CARD_PALETTE.primary}"/>`,
    `<text x="${width / 2}" y="${footerY + (isStory ? 62 : 46)}" text-anchor="middle" font-family="${fontAttr}" font-size="${isStory ? 30 : 25}" font-weight="700" fill="${CARD_PALETTE.white}">${escapeSvgXml(model.footerCta)}</text>`,
    `<text x="${width / 2}" y="${footerY + (isStory ? 106 : 82)}" text-anchor="middle" font-family="${fontAttr}" font-size="${isStory ? 22 : 19}" font-weight="500" fill="${CARD_PALETTE.primarySoft}">${escapeSvgXml(model.footerSubline)}</text>`,
    `</svg>`
  )

  return parts.join("")
}

// ---------------------------------------------------------------------------
// Browser Canvas 2D PNG Export Renderer
// ---------------------------------------------------------------------------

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

function drawCanvasBadge(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  opts: { bg: string; fg: string; sansFont: string; fontSize?: number; height?: number; padX?: number }
): number {
  const fontSize = opts.fontSize ?? 22
  const height = opts.height ?? 44
  const padX = opts.padX ?? 20
  ctx.font = `700 ${fontSize}px ${opts.sansFont}`
  const width = Math.max(100, Math.ceil(ctx.measureText(label).width + padX * 2))
  fillRoundedRect(ctx, x, y, width, height, 8, opts.bg)
  ctx.fillStyle = opts.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(label, x + padX, y + height / 2 + 1)
  return width
}

/**
 * Draws the Live Transparency Proof Card onto an `HTMLCanvasElement` at crisp
 * export resolution (`1080×1080` or `1080×1920`). 100% browser-local.
 */
export function renderTransparencyProofCardCanvas(
  canvas: HTMLCanvasElement,
  model: TransparencyProofCardModel,
  format: TransparencyProofCardFormat = "square"
): void {
  const spec = TRANSPARENCY_PROOF_CARD_FORMATS[format] ?? TRANSPARENCY_PROOF_CARD_FORMATS.square
  const { width, height } = spec
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const sansFont = resolveCanvasSansFont()
  const isStory = format === "story"
  const isGive = model.campaignType === "give"
  const topBarFill = isGive ? CARD_PALETTE.primary : CARD_PALETTE.accent
  const typeBg = isGive ? CARD_PALETTE.primarySoft : CARD_PALETTE.accentSoft
  const typeFg = isGive ? CARD_PALETTE.primary : CARD_PALETTE.accent
  const padX = 68
  const contentW = width - padX * 2

  // Background + top bar
  ctx.fillStyle = CARD_PALETTE.bg
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = topBarFill
  ctx.fillRect(0, 0, width, 16)

  // 1. Header row
  const headerY = isStory ? 68 : 48
  const proofW = drawCanvasBadge(ctx, "Thẻ minh bạch", padX, headerY, {
    bg: CARD_PALETTE.primarySoft,
    fg: CARD_PALETTE.primary,
    sansFont,
  })
  if (model.sampleBadge) {
    drawCanvasBadge(ctx, model.sampleBadge, padX + proofW + 12, headerY, {
      bg: CARD_PALETTE.warningSoft,
      fg: CARD_PALETTE.warning,
      sansFont,
    })
  } else {
    drawCanvasBadge(ctx, model.typeBadge, padX + proofW + 12, headerY, {
      bg: typeBg,
      fg: typeFg,
      sansFont,
    })
  }

  // Give.vn brand right
  ctx.font = `700 30px ${sansFont}`
  const brandLabelW = ctx.measureText("Give.vn").width
  const markSize = 44
  const markX = width - padX - (markSize + 12 + brandLabelW)
  fillRoundedRect(ctx, markX, headerY, markSize, markSize, 8, CARD_PALETTE.primary)
  ctx.fillStyle = CARD_PALETTE.white
  ctx.font = `700 27px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", markX + markSize / 2, headerY + markSize / 2 + 1)
  ctx.textAlign = "left"
  ctx.fillStyle = CARD_PALETTE.ink
  ctx.font = `700 30px ${sansFont}`
  ctx.fillText("Give.vn", markX + markSize + 12, headerY + markSize / 2 + 1)

  // 2. Title & organizer
  let cursorY = isStory ? 168 : 132
  const titleFontSize = isStory ? 50 : 40
  const titleLineStep = isStory ? 64 : 52
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 ${titleFontSize}px ${sansFont}`
  ctx.fillStyle = CARD_PALETTE.ink
  const titleLines = wrapCanvasLines(ctx, model.title, contentW, isStory ? 3 : 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += titleLineStep
  }

  if (model.organizerName) {
    cursorY += isStory ? 14 : 8
    ctx.font = `500 ${isStory ? 26 : 23}px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.muted
    const orgSuffix = model.organizerVerified ? " · Đã xác minh" : ""
    const orgLine = wrapCanvasLines(ctx, `${model.organizerName}${orgSuffix}`, contentW, 1)[0] ?? ""
    ctx.fillText(orgLine, padX, cursorY)
    cursorY += isStory ? 44 : 36
  }

  // 3. Totals Panel
  cursorY += isStory ? 32 : 18
  const totalsH = computeTotalsBoxHeight(model, isStory)
  fillRoundedRect(ctx, padX, cursorY, contentW, totalsH, 12, CARD_PALETTE.surface, CARD_PALETTE.border, 2)

  const innerX = padX + 32
  const innerW = contentW - 64

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 18px ${sansFont}`
  ctx.fillStyle = CARD_PALETTE.primary
  ctx.fillText(model.totalsEyebrow, innerX, cursorY + 24)

  if (model.raisedText !== null) {
    const figureY = cursorY + (isStory ? 60 : 52)
    ctx.font = `700 ${isStory ? 54 : 44}px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.ink
    ctx.fillText(model.raisedText, innerX, figureY)

    if (model.showProgressBar && model.percent !== null) {
      ctx.textAlign = "right"
      ctx.font = `700 ${isStory ? 44 : 36}px ${sansFont}`
      ctx.fillStyle = CARD_PALETTE.primary
      ctx.fillText(`${model.percent}%`, innerX + innerW, figureY + 4)
      ctx.textAlign = "left"
    }

    const metaParts: string[] = [model.raisedLabel]
    if (model.goalText) metaParts.push(`Mục tiêu ${model.goalText}`)
    if (model.supportersText) metaParts.push(model.supportersText)
    ctx.font = `500 ${isStory ? 23 : 20}px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.muted
    const metaLine = wrapCanvasLines(ctx, metaParts.join(" · "), innerW, 1)[0] ?? ""
    ctx.fillText(metaLine, innerX, figureY + (isStory ? 68 : 56))

    if (model.showProgressBar && model.percent !== null) {
      const barY = figureY + (isStory ? 116 : 98)
      const barH = 16
      fillRoundedRect(ctx, innerX, barY, innerW, barH, 6, CARD_PALETTE.border)
      const fillW = Math.round((innerW * Math.max(0, Math.min(100, model.percent))) / 100)
      if (fillW > 0) {
        fillRoundedRect(ctx, innerX, barY, Math.max(14, fillW), barH, 6, CARD_PALETTE.primary)
      }
      if (isStory && model.reconciledText) {
        ctx.font = `500 20px ${sansFont}`
        ctx.fillStyle = CARD_PALETTE.muted
        ctx.fillText(model.reconciledText, innerX, barY + 28)
      }
    } else if (isStory && model.reconciledText) {
      ctx.font = `500 20px ${sansFont}`
      ctx.fillStyle = CARD_PALETTE.muted
      ctx.fillText(model.reconciledText, innerX, figureY + 110)
    }
  } else {
    ctx.font = `600 ${isStory ? 28 : 24}px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.ink
    const pendingStartY = cursorY + 62
    const pendingStep = isStory ? 40 : 34
    const pendingLines = wrapCanvasLines(ctx, TRANSPARENCY_TOTALS_PENDING_COPY, innerW, 2)
    pendingLines.forEach((line, idx) => {
      ctx.fillText(line, innerX, pendingStartY + idx * pendingStep)
    })
    if (model.goalText) {
      const goalY = pendingStartY + pendingLines.length * pendingStep + (isStory ? 14 : 12)
      ctx.font = `500 20px ${sansFont}`
      ctx.fillStyle = CARD_PALETTE.muted
      ctx.fillText(`Mục tiêu: ${model.goalText}`, innerX, goalY)
    }
  }

  // 4. Platform Trust Pill
  cursorY += totalsH + (isStory ? 28 : 18)
  const trustH = isStory ? 68 : 54
  fillRoundedRect(ctx, padX, cursorY, contentW, trustH, 10, CARD_PALETTE.primarySoft)
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.font = `700 ${isStory ? 25 : 22}px ${sansFont}`
  ctx.fillStyle = CARD_PALETTE.primary
  ctx.fillText(model.trustLine, width / 2, cursorY + trustH / 2 + 1)

  // 5. Public Statement QR Verification Panel
  cursorY += trustH + (isStory ? 32 : 18)
  const footerH = isStory ? 148 : 108
  const footerY = height - footerH
  const qrPanelH = Math.max(240, footerY - cursorY - (isStory ? 32 : 18))
  fillRoundedRect(ctx, padX, cursorY, contentW, qrPanelH, 12, CARD_PALETTE.surface, CARD_PALETTE.border, 2)

  if (isStory) {
    const qrBoxSize = Math.min(440, Math.max(280, qrPanelH - 340))
    const qrX = Math.floor((width - qrBoxSize) / 2)
    const qrY = cursorY + 56
    fillRoundedRect(
      ctx,
      qrX - 14,
      qrY - 14,
      qrBoxSize + 28,
      qrBoxSize + 28,
      10,
      CARD_PALETTE.white,
      CARD_PALETTE.border,
      2
    )
    drawQrMatrix(ctx, model.qr, qrX, qrY, qrBoxSize)

    ctx.textAlign = "center"
    ctx.textBaseline = "top"
    let textY = qrY + qrBoxSize + 40
    ctx.font = `700 30px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.ink
    const captionLines = wrapCanvasLines(ctx, model.qrCaption, contentW - 80, 2)
    captionLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, textY + idx * 42)
    })
    textY += captionLines.length * 42 + 18

    ctx.font = `600 25px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.primary
    const urlLine = wrapCanvasLines(ctx, model.shortVerificationUrl, contentW - 80, 1)[0] ?? model.shortVerificationUrl
    ctx.fillText(urlLine, width / 2, textY)

    ctx.font = `500 21px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.muted
    ctx.fillText(model.privacyNote, width / 2, textY + 42)
  } else {
    const qrBoxSize = Math.min(230, Math.max(180, qrPanelH - 64))
    const qrX = padX + 42
    const qrY = Math.floor(cursorY + (qrPanelH - qrBoxSize) / 2)
    fillRoundedRect(
      ctx,
      qrX - 14,
      qrY - 14,
      qrBoxSize + 28,
      qrBoxSize + 28,
      10,
      CARD_PALETTE.white,
      CARD_PALETTE.border,
      2
    )
    drawQrMatrix(ctx, model.qr, qrX, qrY, qrBoxSize)

    const textX = qrX + qrBoxSize + 44
    const textW = padX + contentW - 32 - textX
    let ty = qrY + 8

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 18px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.primary
    ctx.fillText("MÃ QR ĐỐI CHIẾU SAO KÊ", textX, ty)
    ty += 34

    ctx.font = `700 25px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.ink
    const captionLines = wrapCanvasLines(ctx, model.qrCaption, textW, 3)
    captionLines.forEach((line, idx) => {
      ctx.fillText(line, textX, ty + idx * 34)
    })
    ty += captionLines.length * 34 + 14

    ctx.font = `600 19px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.primary
    const urlLine = wrapCanvasLines(ctx, model.shortVerificationUrl, textW, 1)[0] ?? model.shortVerificationUrl
    ctx.fillText(urlLine, textX, ty)

    ctx.font = `500 18px ${sansFont}`
    ctx.fillStyle = CARD_PALETTE.muted
    const privacyLine = wrapCanvasLines(ctx, model.privacyNote, textW, 1)[0] ?? model.privacyNote
    ctx.fillText(privacyLine, textX, ty + 32)
  }

  // 6. Growth Loop Footer Banner
  ctx.fillStyle = CARD_PALETTE.primary
  ctx.fillRect(0, footerY, width, footerH)

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 ${isStory ? 30 : 25}px ${sansFont}`
  ctx.fillStyle = CARD_PALETTE.white
  ctx.fillText(model.footerCta, width / 2, footerY + (isStory ? 34 : 24))

  ctx.font = `500 ${isStory ? 22 : 19}px ${sansFont}`
  ctx.fillStyle = CARD_PALETTE.primarySoft
  ctx.fillText(model.footerSubline, width / 2, footerY + (isStory ? 82 : 62))
  ctx.textAlign = "left"
}

/**
 * Renders the Live Transparency Proof Card onto an offscreen 1080px HTML5 Canvas
 * and resolves to a PNG `Blob` purely inside the browser.
 */
export async function renderTransparencyProofCardPngBlob(
  model: TransparencyProofCardModel,
  format: TransparencyProofCardFormat = "square"
): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Canvas PNG rendering requires a browser DOM.")
  }

  await waitForCanvasFonts()
  const canvas = document.createElement("canvas")
  renderTransparencyProofCardCanvas(canvas, model, format)
  const blob = await canvasToPngBlob(canvas)
  if (!blob) {
    throw new Error("Không thể tạo tệp ảnh PNG trên trình duyệt này.")
  }
  return blob
}
