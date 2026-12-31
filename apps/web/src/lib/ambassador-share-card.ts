import { sanitizeAmbassadorRef } from "./ambassadors"
import { isPublicStatus, TYPE_LABELS, type CampaignStatus, type CampaignType } from "./campaigns"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { formatVnd } from "./format"
import { SLUG_PATTERN } from "./slug"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure domain logic, zero-custody QR allowlist, Decree 13 PII scrubber,
 * Zalo/Facebook caption builder, and 100% browser-local HTML5 Canvas 2D
 * renderer for the Ambassador 1080x1080 PNG Story Card (Give v123C, #1637).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Zero Safari < 16.4 regex lookbehinds so older iOS/macOS WebKit parses
 *   and executes cleanly without SyntaxError (and zero lookbehind-bearing
 *   transitive imports).
 * - Zero-custody QR allowlist: encodes strictly
 *   `https://<safe give.vn origin>/chien-dich/[slug]?ref=<code>`. Never encodes
 *   VietQR, bank STK, `tel:`, `mailto:`, or third-party hosts.
 * - Decree 13 zero-PII: card and captions use strictly `display_name`,
 *   `matched_count`, and `matched_total_vnd` (zero phone, email, CCCD, bank
 *   account, or `GV...` codes).
 * - Zero U+2014 em-dashes in any rendered text, caption, or filename.
 */

export const AMBASSADOR_SHARE_CARD_SIZE = 1080 as const
export const AMBASSADOR_SHARE_CARD_EYEBROW = "ĐẠI SỨ LAN TỎA"
export const AMBASSADOR_SHARE_CARD_FALLBACK_NAME = "Đại sứ lan tỏa Give"
export const AMBASSADOR_SHARE_CARD_FALLBACK_TITLE = "Chiến dịch minh bạch trên Give.vn"
export const AMBASSADOR_SHARE_CARD_FOOTER_LINE = "give.vn · 0% phí nền tảng · Give không giữ tiền"
export const AMBASSADOR_SHARE_CARD_DISCLAIMER =
  "Số liệu đối soát công khai, không chứa thông tin cá nhân người ủng hộ (Nghị định 13/2023)."

const CANONICAL_ORIGIN = "https://give.vn"
const GIVE_SUBDOMAIN_SUFFIX = ".give.vn"
const MAX_HOSTNAME_LENGTH = 253
const MAX_DISPLAY_NAME_CHARS = 60
const MAX_CAMPAIGN_TITLE_CHARS = 110
const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const COUNT_FMT = new Intl.NumberFormat("vi-VN")

/** Control, zero-width, and bidi override chars stripped safely (no lookbehinds). */
const CONTROL_AND_INVISIBLE_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

/** Em-dash / en-dash / horizontal bar normalized to plain ASCII hyphen. */
const DASH_NORMALIZE_RE = /[\u2012-\u2015]/g

/** Lookbehind-free email matcher. */
const EMAIL_TOKEN_RE = /[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g

/** Lookbehind-free `GV-DEMO-...` and `GV...` receipt code matchers. */
const GV_DEMO_TOKEN_RE =
  /(^|[^A-Za-z0-9])(GV[-\u2010-\u2015\u2212]DEMO[-\u2010-\u2015\u2212][A-Z0-9]{2,12})(?=$|[^A-Za-z0-9])/gi
const GV_RECEIPT_TOKEN_RE = /(^|[^A-Za-z0-9])(GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10})(?=$|[^A-Za-z0-9])/gi

/** Lookbehind-free Vietnamese mobile & landline phone matcher. */
const VN_PHONE_TOKEN_RE =
  /(^|[^\p{L}\d])((?:\+?84[\s.-]?|0)(?:[35789](?:[\s.-]?\d){8}|2\d(?:[\s.-]?\d){8}))(?=$|[^\p{L}\d])/gu
const BRACKETED_VN_PHONE_TOKEN_RE =
  /\((?:\+?84[\s.-]?|0)(?:[35789]\d{1,2}|2\d{1,2})\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?=$|[^\p{L}\d])/gu

/** Lookbehind-free labeled bank account / STK / CCCD / CMND matcher. */
const LABELED_ID_OR_STK_RE =
  /(^|[^\p{L}\d])((?:số\s+tài\s+khoản|tài\s+khoản|số\s*tk|so\s*tk|stk|tk|acc|cccd|cmnd)(?:\s*[:#.-])?\s*\d(?:[\s.-]?\d){7,19})(?=$|[^\p{L}\d])/giu

/** Unformatted 9-20 digit run (CCCD / bank account / STK) not formatted as VND with dots. */
const LONG_DIGIT_RUN_RE = /(^|[^\p{L}\d.,/])(\d{9,20})(?=$|[^\p{L}\d.,/])/gu

/** Lookbehind-free formatted currency guard so e.g. `50000000 đ` is checked only after stripping currency suffix. */
const UNFORMATTED_VND_SUFFIX_RE = /(^|[^\p{L}\d.,/])([1-9]\d{8,11})\s*(?:₫|(?:đồng|vn[dđ]|đ)(?=$|[^\p{L}\d]))/giu

/** Strict DESIGN.md light semantic palette for crisp 1080x1080 Zalo/Facebook PNGs. */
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
} as const

export interface AmbassadorShareCardInput {
  readonly campaign_slug: string
  readonly campaign_title: string
  readonly campaign_type: CampaignType
  readonly campaign_status: CampaignStatus
  readonly ref_code: string
  readonly display_name: string
  readonly matched_count: number
  readonly matched_total_vnd: number
  readonly origin?: string | null
}

export interface AmbassadorShareCardCaptions {
  readonly zalo: string
  readonly facebook: string
}

export interface AmbassadorShareCardModel {
  readonly slug: string
  readonly refCode: string
  readonly campaignType: CampaignType
  readonly campaignTypeLabel: string
  readonly campaignStatus: CampaignStatus
  readonly isLive: boolean
  readonly displayName: string
  readonly campaignTitle: string
  readonly matchedCount: number
  readonly matchedTotalVnd: number
  readonly matchedCountText: string
  readonly matchedTotalText: string
  readonly hasMatchedImpact: boolean
  readonly targetPath: string
  readonly targetUrl: string
  readonly shortUrl: string
  readonly filename: string
  readonly eyebrow: string
  readonly heroCaption: string
  readonly statusPill: string
  readonly footerLine: string
  readonly disclaimer: string
  readonly qrMatrix: QrMatrix
  readonly captions: AmbassadorShareCardCaptions
}

function stripInvisibleAndEmDash(raw: string): string {
  return raw.replace(CONTROL_AND_INVISIBLE_RE, "").replace(DASH_NORMALIZE_RE, "-").replace(/\s+/g, " ").trim()
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

function containsGvToken(text: string): boolean {
  const demo = new RegExp(GV_DEMO_TOKEN_RE.source, "i")
  const receipt = new RegExp(GV_RECEIPT_TOKEN_RE.source, "i")
  return demo.test(text) || receipt.test(text)
}

/**
 * Lookbehind-free Decree 13 PII detector for short public share-card strings.
 * Catches emails, `GV...` / `GV-DEMO-...` codes, Vietnamese mobile/landline
 * phones, bracketed phones, labeled STK/CCCD/CMND, and raw 9-20 digit runs.
 */
export function containsAmbassadorCardPii(raw: string): boolean {
  const text = stripInvisibleAndEmDash(raw)
  if (!text) return false

  if (text.includes("@") && new RegExp(EMAIL_TOKEN_RE.source).test(text)) return true
  if (containsGvToken(text)) return true
  if (new RegExp(VN_PHONE_TOKEN_RE.source, "u").test(text)) return true
  if (new RegExp(BRACKETED_VN_PHONE_TOKEN_RE.source, "u").test(text)) return true
  if (new RegExp(LABELED_ID_OR_STK_RE.source, "iu").test(text)) return true

  const withoutPlainVnd = text.replace(new RegExp(UNFORMATTED_VND_SUFFIX_RE.source, "giu"), "$1 ")
  if (new RegExp(LONG_DIGIT_RUN_RE.source, "u").test(withoutPlainVnd)) return true

  return false
}

function scrubPiiTokens(raw: string, fallback: string, maxChars: number, replaceMode: "fallback" | "strip"): string {
  const normalized = stripInvisibleAndEmDash(raw)
  if (!normalized) return fallback

  if (replaceMode === "fallback" && containsAmbassadorCardPii(normalized)) {
    return fallback
  }

  let cleaned = normalized
  cleaned = cleaned.replace(new RegExp(EMAIL_TOKEN_RE.source, "g"), " ")
  cleaned = cleaned.replace(new RegExp(GV_DEMO_TOKEN_RE.source, "gi"), "$1 ")
  cleaned = cleaned.replace(new RegExp(GV_RECEIPT_TOKEN_RE.source, "gi"), "$1 ")
  cleaned = cleaned.replace(new RegExp(BRACKETED_VN_PHONE_TOKEN_RE.source, "gu"), " ")
  cleaned = cleaned.replace(new RegExp(VN_PHONE_TOKEN_RE.source, "gu"), "$1 ")
  cleaned = cleaned.replace(new RegExp(LABELED_ID_OR_STK_RE.source, "giu"), "$1 ")

  // Remove raw 9-20 digit runs unless explicitly followed by a VND unit.
  cleaned = cleaned.replace(
    new RegExp(LONG_DIGIT_RUN_RE.source, "gu"),
    (full, lead: string, digits: string, offset: number) => {
      const after = cleaned.slice(offset + full.length, offset + full.length + 8)
      if (/^\s*(?:₫|(?:đồng|vn[dđ]|đ)(?=$|[^\p{L}\d]))/iu.test(after) && /^[1-9]\d{8,11}$/.test(digits)) {
        return full
      }
      return `${lead} `
    }
  )

  cleaned = cleaned
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,.;:!?])\s*([,.;:!?])+/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:!?-]+|[\s.,;:!?-]+$/g, "")
    .trim()

  if (!cleaned || containsAmbassadorCardPii(cleaned)) return fallback
  return truncateCodePoints(cleaned, maxChars)
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `www.give.vn`) or a safe `https://<subdomain>.give.vn` without lookbehinds.
 */
export function sanitizeAmbassadorShareOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return CANONICAL_ORIGIN
  const candidate = origin.trim()
  if (!candidate) return CANONICAL_ORIGIN
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== "https:") return CANONICAL_ORIGIN
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return CANONICAL_ORIGIN
    const host = parsed.hostname.toLowerCase()
    if (host === "www.give.vn" || !host.endsWith(GIVE_SUBDOMAIN_SUFFIX) || host.length > MAX_HOSTNAME_LENGTH) {
      return CANONICAL_ORIGIN
    }
    const sub = host.slice(0, -GIVE_SUBDOMAIN_SUFFIX.length)
    const labels = sub.split(".")
    if (!labels.every((label) => SUBDOMAIN_LABEL_RE.test(label) && !label.startsWith("xn--"))) {
      return CANONICAL_ORIGIN
    }
    if (sub.replace(/\D/g, "").length >= 8) return CANONICAL_ORIGIN
    if (containsGvToken(sub) || containsAmbassadorCardPii(`https://${host}`)) return CANONICAL_ORIGIN
    return `https://${host}`
  } catch {
    return CANONICAL_ORIGIN
  }
}

export function isValidAmbassadorCardSlug(slug: string | null | undefined): slug is string {
  return typeof slug === "string" && slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug)
}

/**
 * Strict Zero-Custody QR Target Allowlist:
 * Returns `true` ONLY for `https://[safe-sub.]give.vn/chien-dich/[slug]?ref=<code>`
 * with zero extra query params, zero hash, zero credentials, zero port.
 */
export function isAllowedAmbassadorQrUrl(url: string): boolean {
  if (typeof url !== "string" || !url.trim()) return false
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return false
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false
    if (parsed.hash !== "") return false

    const host = parsed.hostname.toLowerCase()
    const allowedOrigin = host === "give.vn" ? CANONICAL_ORIGIN : sanitizeAmbassadorShareOrigin(parsed.origin)
    if (parsed.origin.toLowerCase() !== allowedOrigin) return false

    const prefix = "/chien-dich/"
    if (!parsed.pathname.startsWith(prefix)) return false
    const slug = parsed.pathname.slice(prefix.length)
    if (!isValidAmbassadorCardSlug(slug)) return false

    const keys = Array.from(parsed.searchParams.keys())
    if (keys.length !== 1 || keys[0] !== "ref") return false
    const ref = parsed.searchParams.get("ref")
    if (!ref || sanitizeAmbassadorRef(ref) !== ref) return false

    return true
  } catch {
    return false
  }
}

function safeNonNegativeInt(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value ?? 0)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.min(Math.trunc(num), Number.MAX_SAFE_INTEGER)
}

/** Builds a clean, safe ASCII PNG download filename with zero U+2014 or path traversal. */
export function buildAmbassadorShareCardFilename(slug: string, refCode: string): string {
  const safeSlug =
    slug
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "chien-dich"
  const safeRef =
    refCode
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 12) || "link"
  return `give-dai-su-${safeSlug}-${safeRef}.png`
}

/**
 * Builds ready-to-paste Zalo and Facebook captions using strictly
 * `displayName`, `campaignTitle`, `matchedCount`, `matchedTotalVnd`, and
 * the allowlisted `?ref=` campaign URL (zero PII, zero `GV...`, zero U+2014).
 */
export function buildAmbassadorStoryCardCaptions(input: {
  displayName: string
  campaignTitle: string
  campaignType: CampaignType
  isLive: boolean
  matchedCount: number
  matchedTotalVnd: number
  targetUrl: string
}): AmbassadorShareCardCaptions {
  const noun = input.campaignType === "back" ? "dự án" : "chiến dịch"
  const hasImpact = input.matchedCount > 0 && input.matchedTotalVnd > 0
  const countText = COUNT_FMT.format(input.matchedCount)
  const totalText = formatVnd(input.matchedTotalVnd)

  if (input.isLive) {
    const impactLine = hasImpact
      ? `Qua liên kết của mình đã có ${countText} lượt ủng hộ đối soát (${totalText}).`
      : "Mỗi lượt ủng hộ hoặc chia sẻ đều giúp mục tiêu sớm về đích."

    const facebook = [
      `Mình (${input.displayName}) đang kêu gọi bạn bè cùng lan tỏa ${noun} "${input.campaignTitle}" trên Give.vn.`,
      impactLine,
      "Tiền ủng hộ đi thẳng vào tài khoản nhận của chiến dịch và có sao kê công khai. Give không giữ tiền, 0% phí nền tảng.",
      `Xem chi tiết & chung tay tại: ${input.targetUrl}`,
    ].join("\n\n")

    const zaloImpact = hasImpact ? ` Đã có ${countText} lượt đối soát (${totalText}).` : ""
    const zalo = stripInvisibleAndEmDash(
      `${input.displayName} mời mọi người cùng lan tỏa ${noun} "${input.campaignTitle}".${zaloImpact} Tiền đi thẳng tới tài khoản nhận, sao kê công khai trên Give.vn: ${input.targetUrl}`
    )

    return { facebook, zalo }
  }

  const endedImpact = hasImpact
    ? `Cùng nhau, liên kết của mình đã lan tỏa ${countText} lượt đối soát (${totalText}).`
    : "Cảm ơn mọi người đã quan tâm và sẻ chia cùng chiến dịch."

  const facebook = [
    `Cảm ơn mọi người đã cùng mình (${input.displayName}) đồng hành lan tỏa ${noun} "${input.campaignTitle}" trên Give.vn.`,
    endedImpact,
    `Xem tổng hợp & sao kê công khai tại: ${input.targetUrl}`,
  ].join("\n\n")

  const zalo = stripInvisibleAndEmDash(
    `Cảm ơn mọi người đã cùng ${input.displayName} lan tỏa ${noun} "${input.campaignTitle}".${hasImpact ? ` Đã lan tỏa ${countText} lượt đối soát (${totalText}).` : ""} Xem sao kê công khai: ${input.targetUrl}`
  )

  return { facebook, zalo }
}

/**
 * Builds the deterministic view-model for an Ambassador Personal QR &
 * 1080x1080 PNG Story Card. Returns `null` for non-public campaigns, invalid
 * slugs, or malformed `?ref=` codes (fail-closed zero-custody gate).
 */
export function buildAmbassadorShareCardModel(
  input: AmbassadorShareCardInput | null | undefined
): AmbassadorShareCardModel | null {
  if (!input) return null
  if (!isPublicStatus(input.campaign_status)) return null

  const slug = typeof input.campaign_slug === "string" ? input.campaign_slug.trim().toLowerCase() : ""
  if (!isValidAmbassadorCardSlug(slug)) return null

  const refCode = sanitizeAmbassadorRef(input.ref_code)
  if (!refCode) return null

  const safeOrigin = sanitizeAmbassadorShareOrigin(input.origin)
  const targetPath = `/chien-dich/${encodeURIComponent(slug)}?ref=${encodeURIComponent(refCode)}`
  const targetUrl = `${safeOrigin}${targetPath}`

  if (!isAllowedAmbassadorQrUrl(targetUrl)) return null

  const campaignType: CampaignType = input.campaign_type === "back" ? "back" : "give"
  const isLive = input.campaign_status === "live"
  const displayName = scrubPiiTokens(
    input.display_name,
    AMBASSADOR_SHARE_CARD_FALLBACK_NAME,
    MAX_DISPLAY_NAME_CHARS,
    "fallback"
  )
  const campaignTitle = scrubPiiTokens(
    input.campaign_title,
    AMBASSADOR_SHARE_CARD_FALLBACK_TITLE,
    MAX_CAMPAIGN_TITLE_CHARS,
    "strip"
  )

  const matchedCount = safeNonNegativeInt(input.matched_count)
  const matchedTotalVnd = safeNonNegativeInt(input.matched_total_vnd)
  const hasMatchedImpact = matchedCount > 0 && matchedTotalVnd > 0
  const matchedCountText = `${COUNT_FMT.format(matchedCount)} lượt`
  const matchedTotalText = formatVnd(matchedTotalVnd)
  const shortUrl = `${new URL(safeOrigin).host}/chien-dich/${slug}`
  const filename = buildAmbassadorShareCardFilename(slug, refCode)

  const captions = buildAmbassadorStoryCardCaptions({
    displayName,
    campaignTitle,
    campaignType,
    isLive,
    matchedCount,
    matchedTotalVnd,
    targetUrl,
  })

  return {
    slug,
    refCode,
    campaignType,
    campaignTypeLabel: TYPE_LABELS[campaignType],
    campaignStatus: input.campaign_status,
    isLive,
    displayName,
    campaignTitle,
    matchedCount,
    matchedTotalVnd,
    matchedCountText,
    matchedTotalText,
    hasMatchedImpact,
    targetPath,
    targetUrl,
    shortUrl,
    filename,
    eyebrow: AMBASSADOR_SHARE_CARD_EYEBROW,
    heroCaption: isLive ? "Lời kêu gọi đồng hành từ" : "Cảm ơn đã đồng hành lan tỏa cùng",
    statusPill: isLive ? "Đang gây quỹ · Sao kê công khai" : "Đã kết thúc · Xem sao kê công khai",
    footerLine: AMBASSADOR_SHARE_CARD_FOOTER_LINE,
    disclaimer: AMBASSADOR_SHARE_CARD_DISCLAIMER,
    qrMatrix: encodeQrMatrix(targetUrl),
    captions,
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

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  fg: string,
  sansFont: string,
  fontSize = 22
): number {
  ctx.font = `700 ${fontSize}px ${sansFont}`
  const padX = 20
  const height = 46
  const width = Math.ceil(ctx.measureText(text).width + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 8, bg)
  ctx.fillStyle = fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
  return width
}

function drawGiveMark(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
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
 * Renders the crisp 1080x1080 Ambassador Story Card & Personal QR onto `canvas`
 * using browser Canvas 2D (0 network requests, 0 VND AI spend).
 * Returns `false` if the 2D canvas context is unavailable.
 */
export function renderAmbassadorShareCardCanvas(canvas: HTMLCanvasElement, model: AmbassadorShareCardModel): boolean {
  const size = AMBASSADOR_SHARE_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const isGive = model.campaignType === "give"
  const themeColor = isGive ? CARD_COLORS.primary : CARD_COLORS.accent
  const themeSoft = isGive ? CARD_COLORS.primarySoft : CARD_COLORS.accentSoft
  const padX = 68
  const contentW = size - padX * 2

  // Background + top semantic bar
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = themeColor
  ctx.fillRect(0, 0, size, 16)

  // Header row: eyebrow pill + campaign type pill + Give mark
  const headerY = 54
  const eyebrowW = drawPill(ctx, model.eyebrow, padX, headerY, themeSoft, themeColor, sansFont, 21)
  drawPill(
    ctx,
    model.campaignTypeLabel,
    padX + eyebrowW + 14,
    headerY,
    CARD_COLORS.surface,
    CARD_COLORS.muted,
    sansFont,
    21
  )
  drawGiveMark(ctx, size - padX, headerY + 2, sansFont)

  // Ambassador hero banner
  const heroY = 128
  const heroH = 166
  fillRoundedRect(ctx, padX, heroY, contentW, heroH, 12, themeSoft)

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.heroCaption, padX + 36, heroY + 28)

  ctx.font = `700 44px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const nameLine = wrapCanvasLines(ctx, model.displayName, contentW - 72, 1)[0] ?? model.displayName
  ctx.fillText(nameLine, padX + 36, heroY + 64)

  ctx.font = `600 21px ${sansFont}`
  ctx.fillStyle = themeColor
  ctx.fillText(model.statusPill, padX + 36, heroY + 122)

  // Campaign title block
  let titleY = 322
  ctx.font = `500 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Chiến dịch", padX, titleY)
  titleY += 32

  ctx.font = `700 38px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, titleY)
    titleY += 50
  }

  // Main split area: Impact + Trust (left) | Personal Campaign QR (right)
  const bodyY = Math.max(titleY + 20, 480)
  const bodyH = 434
  const gap = 28
  const leftW = 508
  const rightW = contentW - leftW - gap
  const rightX = padX + leftW + gap

  // Left card: verified matched impact (or honest rallying prompt) + non-custody points
  fillRoundedRect(ctx, padX, bodyY, leftW, bodyH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  const lx = padX + 32
  const lw = leftW - 64

  if (model.hasMatchedImpact) {
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `500 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText("Tổng đã lan tỏa (đối soát)", lx, bodyY + 34)

    ctx.font = `700 46px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(model.matchedTotalText, lx, bodyY + 68, lw)

    ctx.font = `500 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText("Lượt ủng hộ đã đối soát", lx, bodyY + 138)

    ctx.font = `700 34px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText(model.matchedCountText, lx, bodyY + 170, lw)
  } else {
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 34px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    const rallyLines = wrapCanvasLines(
      ctx,
      model.isLive
        ? "Mỗi lượt chia sẻ đều đưa chiến dịch gần hơn tới mục tiêu."
        : "Cảm ơn bạn đã chung tay lan tỏa minh bạch.",
      lw,
      3
    )
    let ry = bodyY + 36
    for (const line of rallyLines) {
      ctx.fillText(line, lx, ry)
      ry += 44
    }
    ctx.font = `500 21px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText("Quét mã QR để xem & ủng hộ", lx, bodyY + 180)
  }

  // Divider inside left card
  const divY = bodyY + 236
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(lx, divY)
  ctx.lineTo(lx + lw, divY)
  ctx.stroke()

  // Trust bullets (zero-custody & Decree 13)
  const bullets = [
    "Tiền đi thẳng tới tài khoản chiến dịch",
    "Sao kê ngân hàng đối chiếu công khai",
    "Không lộ thông tin người ủng hộ",
  ]
  ctx.font = `500 21px ${sansFont}`
  let by = divY + 26
  for (const item of bullets) {
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText("✓", lx, by)
    ctx.fillStyle = CARD_COLORS.text
    const line = wrapCanvasLines(ctx, item, lw - 32, 1)[0] ?? item
    ctx.fillText(line, lx + 28, by)
    by += 44
  }

  // Right card: personal campaign QR (strictly /chien-dich/[slug]?ref=<code>)
  fillRoundedRect(ctx, rightX, bodyY, rightW, bodyH, 12, CARD_COLORS.bg, CARD_COLORS.border, 2)
  const qrBoxSize = 304
  const qrX = Math.floor(rightX + (rightW - qrBoxSize) / 2)
  const qrY = bodyY + 28

  fillRoundedRect(ctx, qrX - 8, qrY - 8, qrBoxSize + 16, qrBoxSize + 16, 8, "#FFFFFF", CARD_COLORS.border, 2)
  drawQrMatrix(ctx, model.qrMatrix, qrX, qrY, qrBoxSize)

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.isLive ? "Quét để xem & ủng hộ" : "Quét để xem sao kê", rightX + rightW / 2, qrY + qrBoxSize + 24)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const shortLine = wrapCanvasLines(ctx, model.shortUrl, rightW - 36, 1)[0] ?? model.shortUrl
  ctx.fillText(shortLine, rightX + rightW / 2, qrY + qrBoxSize + 60)

  // Footer
  const footerY = 948
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerY)
  ctx.lineTo(size - padX, footerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, footerY + 26)

  ctx.font = `400 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLine = wrapCanvasLines(ctx, model.disclaimer, contentW, 1)[0] ?? model.disclaimer
  ctx.fillText(disclaimerLine, size / 2, footerY + 64)
  ctx.textAlign = "left"

  return true
}
