import type { CampaignType } from "./campaigns"
import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { formatVnd } from "./format"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure, client-safe & SSR-safe model, caption, and Canvas 2D renderer for the
 * organizer 1-tap "Cảm ơn người ủng hộ" 1080x1080 PNG card & Zalo/Facebook
 * caption on `/quan-ly/chien-dich/[id]/nguoi-ung-ho` (Give v123D, DOS/Give#1638).
 *
 * Security, Decree 13/2023 zero-PII, and zero-spend invariants:
 * - Zero server-only, Node, Supabase, or AI SDK imports; 0 VND AI Gateway spend.
 * - Lookbehind-free regexes only (Safari < 16.4 safe).
 * - Zero U+2014 em-dashes in rendered PNGs, model copy, or captions.
 * - Type-level exclusion of `GV...` reference codes, bank account numbers,
 *   phones, emails, contributor user IDs, and shipping addresses.
 * - Anonymous donors are unconditionally forced to `"Người ủng hộ ẩn danh"`;
 *   `donorName` is ignored when `isAnonymous === true`.
 * - Optional `hideAmount` toggle removes all VND figures from both the PNG
 *   card and the caption.
 * - Private/draft/invalid campaign slugs never leak into share URLs or filenames.
 */

export const ORGANIZER_THANK_DONOR_DIMENSIONS = { width: 1080, height: 1080 } as const
export const ORGANIZER_THANK_DONOR_ANONYMOUS_NAME = "Người ủng hộ ẩn danh"
export const ORGANIZER_THANK_DONOR_FALLBACK_NAME = "Người ủng hộ"
export const ORGANIZER_THANK_DONOR_FALLBACK_CAMPAIGN = "chiến dịch trên Give"
export const ORGANIZER_THANK_DONOR_HEADLINE = "Cảm ơn bạn đã chung tay!"
export const ORGANIZER_THANK_DONOR_SUBHEADLINE = "Ban tổ chức trân trọng cảm ơn sự đồng hành quý báu của bạn."
export const ORGANIZER_THANK_DONOR_HIDDEN_AMOUNT_NOTE = "Số tiền được ẩn để bảo vệ quyền riêng tư"
export const ORGANIZER_THANK_DONOR_PRIVACY_NOTE = "Không chứa mã giao dịch hay thông tin cá nhân"
export const ORGANIZER_THANK_DONOR_FOOTER_TRUST = "0% phí nền tảng · Sao kê đối chiếu ngân hàng · Give không giữ tiền"
export const ORGANIZER_THANK_DONOR_TRIGGER_LABEL = "Cảm ơn người ủng hộ"
export const ORGANIZER_THANK_DONOR_COPY_LABEL = "Chép lời cảm ơn Zalo / FB"
export const ORGANIZER_THANK_DONOR_TOAST_LABEL = "lời cảm ơn gửi Zalo / Facebook"

const MAX_RAW_INPUT_CHARS = 500
const MAX_DONOR_NAME_CHARS = 60
const MAX_CAMPAIGN_TITLE_CHARS = 110
const MAX_SLUG_LENGTH = 80
const MAX_FILENAME_SLUG_LENGTH = 48
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000

/** DESIGN.md light semantic palette for 1080x1080 Zalo/Facebook PNG cards. */
const COLORS = {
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

// Lookbehind-free character hygiene regexes (Safari < 16.4 safe).
const INVISIBLE_AND_CONTROL_RE =
  /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\uE000-\uF8FF]/g
const EM_DASH_RE = /\u2014/g
const TYPO_DASH_RE = /[\u2010-\u2015\u2212]/g

// Lookbehind-free GV reference code detectors & scrubbers (handles Crockford and digit-bearing test codes).
const GV_DEMO_CODE_SRC =
  "(^|[^\\p{L}0-9])GV[-\\u2010-\\u2015\\u2212]DEMO[-\\u2010-\\u2015\\u2212][A-Z0-9]{2,12}(?![\\p{L}0-9])"
const GV_RECEIPT_CODE_SRC =
  "(^|[^\\p{L}0-9])GV(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}|(?=[A-Z0-9]*\\d)[A-Z0-9]{6,10})(?![\\p{L}0-9])"

// Lookbehind-free PII scrubbing patterns (email, phones, landlines, CCCD/CMND, bank accounts).
const EMAIL_SCRUB_RE = /(^|[^A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const LABELED_ACCOUNT_OR_ID_RE =
  /(^|[^\p{L}0-9])(?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|cccd|cmnd|tk|acc)(?:\s*[:#.\-=])?\s*\d(?:[\s.-]?\d){6,19}(?![A-Za-z0-9])/giu
const LABELED_PHONE_RE =
  /(^|[^\p{L}0-9])(?:số\s+điện\s+thoại|so\s+dien\s+thoai|điện\s+thoại|dien\s+thoai|đtdđ|dtdd|sđt|sdt|đt|dt|tel|phone|hotline|zalo)(?:\s*[:#.\-=])?\s*(?:\+?84[\s.-]?|0)?\d(?:[\s.-]?\d){6,14}(?![A-Za-z0-9])/giu
const BRACKETED_PHONE_RE =
  /(?:[(\[]\s*(?:\+?84[\s.-]*0?|0)[235789]\d{1,2}\s*[)\]]|[(\[]\s*\+?84\s*[)\]][\s.-]*[(\[]?\s*0?[235789]\d{1,2}\s*[)\]]?)[\s.-]*\d(?:[\s.-]?\d){5,7}(?![A-Za-z0-9])/g
const VN_MOBILE_OR_LANDLINE_RE =
  /(^|[^A-Za-z0-9.,/])(?:\+?84[\s.-]?|0)(?:[35789]\d(?:[\s.-]?\d){7}|2\d(?:[\s.-]?\d){8})(?![A-Za-z0-9]|[\s.-]\d)/g
const GROUPED_CCCD_12_RE = /(^|[^A-Za-z0-9.,/])0(?:[\s.-]?\d){11}(?![A-Za-z0-9]|[.,/-]\d)/g
const STANDALONE_ACCOUNT_RE = /(^|[^A-Za-z0-9.,/])\d{8,20}(?![A-Za-z0-9]|[.,/-]\d)/g
const FALLBACK_EMAIL_FRAGMENT_RE = /(^|\s)\S*@\S*/g
const FALLBACK_LONG_DIGITS_RE = /\+?\d(?:[\s.-]?\d){6,}/g
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013·|/]*\s*[)\]\uFF09]/g
const ORPHAN_LABEL_RE =
  /(^|[\s\-\u2013,:;|/•·])(?:email|số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|cccd|cmnd|đtdđ|dtdd|sđt|sdt|đt|dt|tel|phone|hotline|zalo|liên\s+hệ|lh)(?:\s*[:#.\-=])?\s*$/iu
const LEADING_SEP_RE = /^[\s\-\u2013,:;|/•·]+/u
const TRAILING_SEP_RE = /[\s\-\u2013,:;|/•·]+$/u
const SLUG_LONG_DIGITS_RE = /\d{9,}/
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i

/**
 * Strictly zero-PII input accepted by `buildOrganizerThankDonorModel`.
 * Reference codes (`GV...`), bank accounts, phones, emails, user IDs, and
 * shipping addresses are excluded at the type level.
 */
export interface OrganizerThankDonorInput {
  readonly campaignTitle: string
  readonly campaignSlug?: string | null
  readonly campaignType: CampaignType
  /** When false/omitted, share URL and filename omit `campaignSlug` so private/draft slugs never leak. */
  readonly campaignIsPublic?: boolean
  /** Ignored unconditionally when `isAnonymous === true`. */
  readonly donorName?: string | null
  readonly isAnonymous: boolean
  /** Confirmed net received VND amount (`received_amount - refunded_amount`). */
  readonly amountVnd: number
  /** Optional ISO timestamp of the contribution (formatted as `DD/MM/YYYY` in `Asia/Ho_Chi_Minh`). */
  readonly dateIso?: string | null
  readonly origin?: string | null
}

export interface OrganizerThankDonorOptions {
  /** When true, strictly omits all VND figures from both the PNG card and caption. */
  readonly hideAmount?: boolean
}

export interface OrganizerThankDonorModel {
  readonly campaignType: CampaignType
  readonly typeBadge: string
  readonly headline: string
  readonly subheadline: string
  readonly donorName: string
  readonly isAnonymous: boolean
  readonly campaignTitle: string
  readonly amountLabel: string
  readonly amountText: string | null
  readonly hideAmount: boolean
  readonly hiddenAmountNote: string
  readonly dateLabel: string
  readonly dateText: string | null
  readonly privacyNote: string
  readonly footerTrustLine: string
  readonly shareUrl: string
  readonly displayUrl: string
  readonly filename: string
  readonly caption: string
}

function stripWithPrefix(input: string, source: string, flags: string): { text: string; changed: boolean } {
  const re = new RegExp(source, flags)
  let changed = false
  const text = input.replace(re, (_full, prefix: string) => {
    changed = true
    return `${prefix} `
  })
  return { text, changed }
}

function stripRegexWithPrefix(input: string, regex: RegExp): { text: string; changed: boolean } {
  return stripWithPrefix(input, regex.source, regex.flags)
}

/** Lookbehind-free check for `GV-DEMO-...` or `GV...` receipt/reference codes. */
export function containsGvCodeSafe(text: string): boolean {
  const normalized = text.replace(TYPO_DASH_RE, "-")
  const demoRe = new RegExp(GV_DEMO_CODE_SRC, "iu")
  const receiptRe = new RegExp(GV_RECEIPT_CODE_SRC, "iu")
  return demoRe.test(normalized) || receiptRe.test(normalized)
}

function hasUnsafeText(text: string): boolean {
  if (!text) return false
  if (containsGvCodeSafe(text)) return true
  if (text.includes("\u2014")) return true
  if (detectTextPiiKinds(text).length > 0) return true
  // Belt-and-suspenders lookbehind-free checks for email/phones/accounts not already flagged.
  if (new RegExp(EMAIL_SCRUB_RE.source, "i").test(text)) return true
  if (new RegExp(BRACKETED_PHONE_RE.source, "i").test(text)) return true
  if (new RegExp(VN_MOBILE_OR_LANDLINE_RE.source, "i").test(text)) return true
  return false
}

function hasUnsafeCaptionText(caption: string): boolean {
  if (hasUnsafeText(caption)) return true
  return false
}

function stripEmDash(text: string): string {
  return text.replace(EM_DASH_RE, " - ")
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

function cleanTextForShare(raw: string | null | undefined, maxChars: number): string {
  if (typeof raw !== "string") return ""
  const bounded = raw.slice(0, MAX_RAW_INPUT_CHARS)
  let text = stripEmDash(bounded.replace(INVISIBLE_AND_CONTROL_RE, " "))
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!text) return ""

  let redacted = false
  const apply = (result: { text: string; changed: boolean }) => {
    text = result.text
    if (result.changed) redacted = true
  }

  apply(stripWithPrefix(text, GV_DEMO_CODE_SRC, "giu"))
  apply(stripWithPrefix(text, GV_RECEIPT_CODE_SRC, "giu"))
  apply(stripRegexWithPrefix(text, EMAIL_SCRUB_RE))
  apply(stripRegexWithPrefix(text, LABELED_ACCOUNT_OR_ID_RE))
  apply(stripRegexWithPrefix(text, LABELED_PHONE_RE))

  const nextBracketed = text.replace(new RegExp(BRACKETED_PHONE_RE.source, BRACKETED_PHONE_RE.flags), " ")
  if (nextBracketed !== text) {
    redacted = true
    text = nextBracketed
  }

  apply(stripRegexWithPrefix(text, VN_MOBILE_OR_LANDLINE_RE))
  apply(stripRegexWithPrefix(text, GROUPED_CCCD_12_RE))
  apply(stripRegexWithPrefix(text, STANDALONE_ACCOUNT_RE))

  text = text.replace(/\s+/g, " ").trim()
  if (redacted) {
    let prev = ""
    while (text !== prev) {
      prev = text
      text = text
        .replace(EMPTY_BRACKETS_RE, " ")
        .replace(/\s+/g, " ")
        .replace(LEADING_SEP_RE, "")
        .replace(TRAILING_SEP_RE, "")
        .replace(ORPHAN_LABEL_RE, "$1")
        .replace(TRAILING_SEP_RE, "")
        .trim()
    }
  }

  if (hasUnsafeText(text)) {
    text = text
      .replace(FALLBACK_EMAIL_FRAGMENT_RE, "$1")
      .replace(FALLBACK_LONG_DIGITS_RE, " ")
      .replace(EMPTY_BRACKETS_RE, " ")
      .replace(/\s+/g, " ")
      .replace(LEADING_SEP_RE, "")
      .replace(TRAILING_SEP_RE, "")
      .trim()
  }

  if (!text || hasUnsafeText(text)) return ""
  const truncated = truncateCodePoints(text, maxChars)
  return hasUnsafeText(truncated) ? "" : truncated
}

/**
 * Resolves the safe donor display name for PNG cards and captions.
 * Anonymous donors are unconditionally forced to `"Người ủng hộ ẩn danh"`.
 */
export function resolveThankDonorName(input: Pick<OrganizerThankDonorInput, "isAnonymous" | "donorName">): string {
  if (input.isAnonymous) return ORGANIZER_THANK_DONOR_ANONYMOUS_NAME
  const scrubbed = cleanTextForShare(input.donorName, MAX_DONOR_NAME_CHARS)
  return scrubbed || ORGANIZER_THANK_DONOR_FALLBACK_NAME
}

/** Formats a positive integer VND amount with ASCII spaces and zero U+2014 dashes. */
export function formatThankDonorAmount(amountVnd: number, hideAmount = false): string | null {
  if (hideAmount) return null
  if (typeof amountVnd !== "number" || !Number.isFinite(amountVnd) || amountVnd <= 0) return null
  const rounded = Math.round(amountVnd)
  if (!Number.isSafeInteger(rounded) || rounded <= 0) return null
  const formatted = formatVnd(rounded)
    .replace(/\u00a0/g, " ")
    .trim()
  return stripEmDash(formatted)
}

/** Formats an ISO timestamp deterministically as `DD/MM/YYYY` in Vietnam time (`UTC+7`). */
export function formatThankDonorDate(dateIso?: string | null): string | null {
  if (typeof dateIso !== "string") return null
  const trimmed = dateIso.trim()
  if (!trimmed || !ISO_DATE_RE.test(trimmed)) return null
  const parsed = new Date(trimmed)
  if (!Number.isFinite(parsed.getTime())) return null
  const vnTime = new Date(parsed.getTime() + VIETNAM_OFFSET_MS)
  const day = String(vnTime.getUTCDate()).padStart(2, "0")
  const month = String(vnTime.getUTCMonth() + 1).padStart(2, "0")
  const year = String(vnTime.getUTCFullYear())
  return `${day}/${month}/${year}`
}

function resolvePublicCampaignSlug(
  input: Pick<OrganizerThankDonorInput, "campaignSlug" | "campaignIsPublic">
): string | null {
  if (input.campaignIsPublic !== true) return null
  if (typeof input.campaignSlug !== "string") return null
  const slug = input.campaignSlug.trim()
  if (!slug || slug.length > MAX_SLUG_LENGTH) return null
  if (!SLUG_PATTERN.test(slug)) return null
  if (SLUG_LONG_DIGITS_RE.test(slug)) return null
  if (hasUnsafeText(slug)) return null
  return slug
}

function safeDisplayUrl(shareUrl: string): string {
  try {
    const parsed = new URL(shareUrl)
    return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`
  } catch {
    return "give.vn"
  }
}

function buildSafeFilename(slug: string | null): string {
  const safePart = slug
    ? slug
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, MAX_FILENAME_SLUG_LENGTH)
        .replace(/-+$/g, "")
    : ""
  return `give-cam-on-${safePart || "chien-dich"}.png`
}

function assembleCaption(params: {
  campaignType: CampaignType
  donorName: string
  isAnonymous: boolean
  campaignTitle: string
  amountText: string | null
  shareUrl: string
}): string {
  const actionVerb = params.campaignType === "back" ? "đồng hành cùng dự án" : "ủng hộ chiến dịch"
  const amountSegment = params.amountText !== null ? ` với số tiền ${params.amountText}` : ""
  const greeting = params.isAnonymous
    ? `Xin chân thành cảm ơn ${ORGANIZER_THANK_DONOR_ANONYMOUS_NAME} đã ${actionVerb} "${params.campaignTitle}"${amountSegment}.`
    : `Xin chân thành cảm ơn ${params.donorName} đã ${actionVerb} "${params.campaignTitle}"${amountSegment}.`

  const candidate = [
    greeting,
    "Mỗi đóng góp đều được đối chiếu công khai trên sao kê ngân hàng để cộng đồng cùng theo dõi.",
    `${ORGANIZER_THANK_DONOR_FOOTER_TRUST}.`,
    `Xem chi tiết: ${params.shareUrl}`,
  ].join("\n")

  const clean = stripEmDash(candidate)
  if (!hasUnsafeCaptionText(clean)) return clean

  // Fail-closed fallback strips dynamic names/titles while keeping privacy & hide-amount intact.
  const safeVerb = params.campaignType === "back" ? "đồng hành cùng dự án" : "ủng hộ chiến dịch"
  const safeFallback = [
    `Xin chân thành cảm ơn ${ORGANIZER_THANK_DONOR_FALLBACK_NAME} đã ${safeVerb} trên Give${amountSegment}.`,
    `${ORGANIZER_THANK_DONOR_FOOTER_TRUST}.`,
    `Xem chi tiết: ${CANONICAL_GIVE_SHARE_ORIGIN}`,
  ].join("\n")
  return stripEmDash(safeFallback)
}

/**
 * Builds the validated, Decree 13-safe 1080x1080 PNG card model & Zalo/Facebook
 * caption for an organizer thanking a confirmed supporter.
 */
export function buildOrganizerThankDonorModel(
  input: OrganizerThankDonorInput,
  options: OrganizerThankDonorOptions = {}
): OrganizerThankDonorModel {
  const hideAmount = options.hideAmount === true
  const isAnonymous = input.isAnonymous === true
  const campaignType: CampaignType = input.campaignType === "back" ? "back" : "give"
  const donorName = resolveThankDonorName({ isAnonymous, donorName: input.donorName })
  const scrubbedTitle = cleanTextForShare(input.campaignTitle, MAX_CAMPAIGN_TITLE_CHARS)
  const campaignTitle = scrubbedTitle || ORGANIZER_THANK_DONOR_FALLBACK_CAMPAIGN
  const amountText = formatThankDonorAmount(input.amountVnd, hideAmount)
  const dateText = formatThankDonorDate(input.dateIso)
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const publicSlug = resolvePublicCampaignSlug(input)
  const shareUrl = publicSlug ? `${safeOrigin}/chien-dich/${publicSlug}` : safeOrigin
  const displayUrl = safeDisplayUrl(shareUrl)
  const filename = buildSafeFilename(publicSlug)

  const caption = assembleCaption({
    campaignType,
    donorName,
    isAnonymous,
    campaignTitle,
    amountText,
    shareUrl,
  })

  return {
    campaignType,
    typeBadge: campaignType === "back" ? "Dự án" : "Ủng hộ",
    headline: ORGANIZER_THANK_DONOR_HEADLINE,
    subheadline: ORGANIZER_THANK_DONOR_SUBHEADLINE,
    donorName,
    isAnonymous,
    campaignTitle,
    amountLabel: campaignType === "back" ? "Số tiền đã thanh toán" : "Số tiền đã ghi nhận",
    amountText,
    hideAmount: amountText === null,
    hiddenAmountNote: ORGANIZER_THANK_DONOR_HIDDEN_AMOUNT_NOTE,
    dateLabel: "Ngày ghi nhận",
    dateText,
    privacyNote: ORGANIZER_THANK_DONOR_PRIVACY_NOTE,
    footerTrustLine: ORGANIZER_THANK_DONOR_FOOTER_TRUST,
    shareUrl,
    displayUrl,
    filename,
    caption,
  }
}

/** Convenience wrapper returning only the Decree 13-safe Zalo/Facebook thank-you caption. */
export function buildOrganizerThankDonorCaption(
  input: OrganizerThankDonorInput,
  options: OrganizerThankDonorOptions = {}
): string {
  return buildOrganizerThankDonorModel(input, options).caption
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
  bg: string,
  fg: string,
  sansFont: string
) {
  const fontSize = 24
  const height = 48
  const padX = 20
  ctx.font = `700 ${fontSize}px ${sansFont}`
  const width = Math.ceil(ctx.measureText(text).width + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 8, bg)
  ctx.fillStyle = fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  ctx.font = `700 34px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 44
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 8, COLORS.primary)
  ctx.fillStyle = "#FFFFFF"
  ctx.font = `700 28px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = COLORS.text
  ctx.font = `700 34px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
}

/**
 * Renders the 1080x1080 organizer "Cảm ơn người ủng hộ" PNG card onto `canvas`.
 * Strictly zero `GV...` reference codes, zero PII, zero U+2014 em-dashes, and
 * omits every VND digit when `model.amountText === null`.
 *
 * Returns `true` when rendered, or `false` if the browser cannot supply a 2D context.
 */
export function renderOrganizerThankDonorCanvas(canvas: HTMLCanvasElement, model: OrganizerThankDonorModel): boolean {
  const { width, height } = ORGANIZER_THANK_DONOR_DIMENSIONS
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const isBack = model.campaignType === "back"
  const barColor = isBack ? COLORS.accent : COLORS.primary
  const badgeBg = isBack ? COLORS.accentSoft : COLORS.primarySoft
  const badgeFg = isBack ? COLORS.accent : COLORS.primary
  const padX = 80
  const contentW = width - padX * 2

  // Base canvas and top accent rule
  ctx.fillStyle = COLORS.bg
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = barColor
  ctx.fillRect(0, 0, width, 18)

  // Header: type badge + Give wordmark
  const headerY = 64
  drawBadge(ctx, model.typeBadge, padX, headerY, badgeBg, badgeFg, sansFont)
  drawGiveBrand(ctx, width - padX, headerY + 2, sansFont)

  // Appreciation banner
  let y = 160
  const bannerH = 248
  fillRoundedRect(ctx, padX, y, contentW, bannerH, 12, COLORS.primarySoft)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"

  ctx.font = `700 54px ${sansFont}`
  ctx.fillStyle = COLORS.primary
  const headlineLine = wrapCanvasLines(ctx, model.headline, contentW - 80, 1)[0] ?? model.headline
  ctx.fillText(headlineLine, padX + 40, y + 36)

  ctx.font = `500 26px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  const subLines = wrapCanvasLines(ctx, model.subheadline, contentW - 80, 2)
  subLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 40, y + 110 + idx * 34)
  })

  ctx.font = `700 34px ${sansFont}`
  ctx.fillStyle = COLORS.text
  const donorLine = wrapCanvasLines(ctx, model.donorName, contentW - 80, 1)[0] ?? model.donorName
  ctx.fillText(donorLine, padX + 40, y + 184)
  y += bannerH + 40

  // Campaign title block
  ctx.font = `500 24px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  ctx.fillText("Chiến dịch", padX, y)
  y += 38

  ctx.font = `700 40px ${sansFont}`
  ctx.fillStyle = COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 3)
  for (const line of titleLines) {
    ctx.fillText(line, padX, y)
    y += 52
  }

  // Amount & privacy summary card (never renders GV... reference codes)
  y = Math.max(y + 32, 650)
  const cardH = 240
  fillRoundedRect(ctx, padX, y, contentW, cardH, 12, COLORS.surface, COLORS.border, 2)
  const innerX = padX + 40
  const innerW = contentW - 80

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 24px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  ctx.fillText(model.amountLabel, innerX, y + 32)

  if (model.amountText !== null) {
    ctx.font = `700 54px ${sansFont}`
    ctx.fillStyle = COLORS.primary
    ctx.fillText(model.amountText, innerX, y + 72, innerW)
  } else {
    ctx.font = `600 28px ${sansFont}`
    ctx.fillStyle = COLORS.text
    const hiddenLines = wrapCanvasLines(ctx, model.hiddenAmountNote, innerW, 2)
    hiddenLines.forEach((line, idx) => {
      ctx.fillText(line, innerX, y + 74 + idx * 36)
    })
  }

  // Divider inside summary card
  const divY = y + 152
  ctx.strokeStyle = COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(innerX, divY)
  ctx.lineTo(innerX + innerW, divY)
  ctx.stroke()

  // Privacy assurance & optional date (strictly zero reference code)
  ctx.font = `500 22px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  ctx.fillText(model.privacyNote, innerX, divY + 32, model.dateText ? innerW - 220 : innerW)

  if (model.dateText) {
    ctx.textAlign = "right"
    ctx.font = `500 20px ${sansFont}`
    ctx.fillStyle = COLORS.muted
    ctx.fillText(model.dateLabel, innerX + innerW, divY + 18)

    ctx.font = `600 26px ${sansFont}`
    ctx.fillStyle = COLORS.text
    ctx.fillText(model.dateText, innerX + innerW, divY + 46)
    ctx.textAlign = "left"
  }

  // Footer transparency rule
  const footerTop = 948
  ctx.strokeStyle = COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerTop)
  ctx.lineTo(width - padX, footerTop)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 22px ${sansFont}`
  ctx.fillStyle = COLORS.primary
  const trustLine = wrapCanvasLines(ctx, model.footerTrustLine, contentW, 1)[0] ?? model.footerTrustLine
  ctx.fillText(trustLine, width / 2, footerTop + 26)

  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  const urlLine = wrapCanvasLines(ctx, model.displayUrl, contentW, 1)[0] ?? model.displayUrl
  ctx.fillText(urlLine, width / 2, footerTop + 62)
  ctx.textAlign = "left"

  return true
}
