import { TYPE_LABELS } from "./campaigns"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import {
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  VERIFIED_RECEIPT_FOOTER,
  VERIFIED_RECEIPT_STATUS_LABEL,
  VERIFIED_RECEIPT_SUBTITLE,
  VERIFIED_RECEIPT_TITLE,
} from "./donation-receipt"
import { formatVnd } from "./format"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/(public)/donations/[code]` 1080x1080 PNG Verified Receipt Card
 * (Give v124D, DOS/Give#1650).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend; zero cookies.
 * - Decree 13/2023/NĐ-CP zero-PII: donor name, bank account number, and
 *   transfer narrative are excluded at the type level and scrubbed/screened at
 *   runtime.
 * - Reference code (`GV...`) is masked by default so no raw code leaks onto a
 *   shared image; callers must explicitly opt in via the in-memory
 *   `includeReferenceCode` toggle. Download filename never contains `GV...`.
 * - Verification QR points strictly to `https://give.vn` (or safe
 *   `https://<subdomain>.give.vn`) `/chien-dich/<slug>/sao-ke` with zero query
 *   string or fragment (explicitly NOT VietQR).
 * - `#1208` legal/tax neutrality: always renders `NON_TAX_INVOICE_DISCLAIMER`
 *   (or a verified neutral `receipt.disclaimer`).
 * - Zero U+2014 em-dashes in rendered text or filenames; zero Safari `< 16.4`
 *   lookbehind regexes.
 */

export const RECEIPT_CARD_SIZE = 1080 as const
export const RECEIPT_CARD_FILENAME_FALLBACK = "give-bien-nhan-doi-soat.png"
export const RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE = "Chiến dịch công khai trên Give.vn"
export const RECEIPT_CARD_DEFAULT_TYPE_LABEL = TYPE_LABELS.give
export const RECEIPT_CARD_MASKED_CODE_NOTE = "Đã ẩn mã mặc định"
export const RECEIPT_CARD_VISIBLE_CODE_NOTE = "Hiển thị theo lựa chọn của bạn"
export const RECEIPT_CARD_QR_EYEBROW = "MÃ QR XÁC THỰC (KHÔNG PHẢI VIETQR)"
export const RECEIPT_CARD_QR_CAPTION = "Quét để đối chiếu sao kê công khai"
export const RECEIPT_CARD_PRIVACY_NOTE = "Ẩn tên người ủng hộ, số tài khoản & nội dung chuyển khoản (Nghị định 13)"
export const RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE = NON_PUBLIC_STATEMENT_NOTE
export const RECEIPT_CARD_UNTRUSTED_QR_NOTE = "Chưa có liên kết sao kê công khai give.vn để tạo mã QR trên ảnh."

const MAX_HOSTNAME_LENGTH = 253
const GIVE_SUBDOMAIN_SUFFIX = ".give.vn"
const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const STATEMENT_PATH_PREFIX = "/chien-dich/"
const STATEMENT_PATH_SUFFIX = "/sao-ke"
const SAFE_REF_CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,23}$/
const ALLOWED_TYPE_LABELS = new Set<string>(Object.values(TYPE_LABELS))

// Lookbehind-free GV code detection (Safari < 16.4 safe).
const GV_DEMO_CODE_SCAN_RE =
  /(?:^|[^\p{L}0-9])(GV[-\u2010-\u2015\u2212]DEMO[-\u2010-\u2015\u2212][A-Z0-9]{2,12})(?![\p{L}0-9])/iu
const GV_RECEIPT_CODE_SCAN_RE = /(?:^|[^\p{L}0-9])(GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10})(?![\p{L}0-9])/iu
const GV_DEMO_CODE_STRIP_RE =
  /(^|[^\p{L}0-9])GV[-\u2010-\u2015\u2212]DEMO[-\u2010-\u2015\u2212][A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_RECEIPT_CODE_STRIP_RE = /(^|[^\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/giu

// Simple non-lookbehind check for positive legal/tax claim spoofing in user text.
const SPOOFED_TAX_CLAIM_RE =
  /khấu\s+trừ\s+thuế|khau\s+tru\s+thue|miễn\s+thuế|mien\s+thue|hoàn\s+thuế|hoan\s+thue|giảm\s+thuế|giam\s+thue|hóa\s+đơn\s+VAT|hoa\s+don\s+VAT|chứng\s+từ\s+thuế|chung\s+tu\s+thue|TT\s*96|96\/2015|\bCIT\b|thuế\s+TNDN|thue\s+TNDN/i

/** DESIGN.md semantic light palette aligned with `canvas-cards.ts`. */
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

const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"

/**
 * Strictly Decree 13-safe input accepted by `buildReceiptCardModel`.
 * Donor name, email, phone, CCCD, bank account number, and transfer narrative
 * have no fields here.
 */
export interface ReceiptCardInput {
  readonly receivedAmount: number | string | null | undefined
  readonly referenceCode: string
  readonly campaignTitle: string
  readonly campaignTypeLabel?: string | null
  readonly organizerName?: string | null
  readonly organizerVerified?: boolean
  readonly planPeriodLabel?: string | null
  readonly createdAtText?: string | null
  readonly issuedAtText?: string | null
  /** Public campaign statement URL only (`https://*.give.vn/chien-dich/<slug>/sao-ke`, no query). */
  readonly statementQrUrl?: string | null
  readonly disclaimer?: string | null
  readonly footerNote?: string | null
}

export interface ReceiptCardOptions {
  /**
   * Optional in-memory opt-in to display the raw `GV...` reference code on the
   * exported PNG. Defaults strictly to `false` (masked).
   */
  readonly includeReferenceCode?: boolean
}

export interface SafeReceiptQrTarget {
  readonly url: string
  readonly shortUrl: string
  readonly slug: string
}

export interface ReceiptCardModel {
  readonly width: typeof RECEIPT_CARD_SIZE
  readonly height: typeof RECEIPT_CARD_SIZE
  readonly title: string
  readonly subtitle: string
  readonly statusLabel: string
  readonly amountText: string
  readonly campaignTitle: string
  readonly campaignTypeLabel: string
  readonly organizerLabel: string | null
  readonly planPeriodLabel: string | null
  readonly referenceCodeDisplay: string
  readonly referenceCodeNote: string
  readonly isReferenceCodeMasked: boolean
  readonly createdAtText: string | null
  readonly issuedAtText: string | null
  readonly qrTarget: SafeReceiptQrTarget | null
  readonly qr: QrMatrix | null
  readonly qrUnavailableNote: string
  readonly qrEyebrow: string
  readonly qrCaption: string
  readonly privacyNote: string
  readonly disclaimer: string
  readonly footerNote: string
  readonly filename: string
}

function normalizeText(raw: string): string {
  return raw
    .replace(INVISIBLE_CHARS_RE, "")
    .normalize("NFKC")
    .normalize("NFC")
    .replace(/\s*\u2014\s*/g, " - ")
    .replace(/\s+/g, " ")
    .trim()
}

function containsGvCodeSafe(text: string): boolean {
  return GV_DEMO_CODE_SCAN_RE.test(text) || GV_RECEIPT_CODE_SCAN_RE.test(text)
}

function stripGvCodesSafe(text: string): string {
  return text.replace(GV_DEMO_CODE_STRIP_RE, "$1").replace(GV_RECEIPT_CODE_STRIP_RE, "$1").replace(/\s+/g, " ").trim()
}

function isSafeDisplayText(text: string): boolean {
  if (!text || text.includes("\u2014")) return false
  if (containsGvCodeSafe(text)) return false
  if (detectTextPiiKinds(text).length > 0) return false
  if (SPOOFED_TAX_CLAIM_RE.test(text)) return false
  return true
}

function sanitizeCampaignTitle(rawTitle: string | null | undefined): string {
  if (typeof rawTitle !== "string") return RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE
  const cleaned = stripGvCodesSafe(normalizeText(rawTitle))
  if (!cleaned || cleaned === "-" || !isSafeDisplayText(cleaned)) return RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE
  return cleaned
}

function sanitizeOrganizerName(rawName: string | null | undefined): string | null {
  if (typeof rawName !== "string") return null
  const cleaned = stripGvCodesSafe(normalizeText(rawName))
  if (!cleaned || cleaned === "-" || !isSafeDisplayText(cleaned)) return null
  return cleaned
}

function sanitizeMetadataText(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const cleaned = normalizeText(raw)
  if (!cleaned || cleaned === "-") return null
  if (!isSafeDisplayText(cleaned)) return null
  return cleaned
}

function sanitizeDisclaimer(raw: string | null | undefined): string {
  const fallback = normalizeText(NON_TAX_INVOICE_DISCLAIMER)
  if (typeof raw !== "string") return fallback
  const cleaned = normalizeText(raw)
  return cleaned === fallback ? cleaned : fallback
}

function sanitizeFooterNote(raw: string | null | undefined): string {
  const fallback = normalizeText(VERIFIED_RECEIPT_FOOTER)
  if (typeof raw !== "string") return fallback
  const cleaned = normalizeText(raw)
  if (!cleaned || !isSafeDisplayText(cleaned)) return fallback
  return cleaned
}

function parsePositiveVndAmount(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const parsed = Number(trimmed)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

function isSafeGiveSubdomain(subPart: string): boolean {
  const labels = subPart.split(".")
  if (!labels.every((label) => SUBDOMAIN_LABEL_RE.test(label) && !label.startsWith("xn--"))) return false
  if (subPart.replace(/\D/g, "").length >= 8) return false
  if (containsGvCodeSafe(subPart)) return false
  return detectTextPiiKinds(`https://${subPart}${GIVE_SUBDOMAIN_SUFFIX}`).length === 0
}

/**
 * Strictly validates the QR target against `https://give.vn` (canonicalizing
 * `www.give.vn`) or a safe `https://<subdomain>.give.vn` origin with an exact
 * `/chien-dich/<valid-slug>/sao-ke` path, zero query parameters, and zero
 * hash fragments. Returns `null` (fail-closed) for everything else.
 */
export function sanitizeReceiptQrUrl(rawUrl: string | null | undefined): SafeReceiptQrTarget | null {
  if (typeof rawUrl !== "string") return null
  const candidate = rawUrl.trim()
  if (!candidate || candidate.includes("?") || candidate.includes("#")) return null

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return null
  }

  if (parsed.protocol !== "https:") return null
  if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return null
  if (parsed.search !== "" || parsed.hash !== "") return null

  const rawHost = parsed.hostname.toLowerCase()
  let host: string
  if (rawHost === "give.vn" || rawHost === "www.give.vn") {
    host = "give.vn"
  } else if (rawHost.endsWith(GIVE_SUBDOMAIN_SUFFIX) && rawHost.length <= MAX_HOSTNAME_LENGTH) {
    const subPart = rawHost.slice(0, -GIVE_SUBDOMAIN_SUFFIX.length)
    if (!isSafeGiveSubdomain(subPart)) return null
    host = rawHost
  } else {
    return null
  }

  const pathname = parsed.pathname
  if (!pathname.startsWith(STATEMENT_PATH_PREFIX) || !pathname.endsWith(STATEMENT_PATH_SUFFIX)) return null
  const slug = pathname.slice(STATEMENT_PATH_PREFIX.length, -STATEMENT_PATH_SUFFIX.length)
  if (!slug || slug.length > 80 || !SLUG_PATTERN.test(slug)) return null
  if (containsGvCodeSafe(slug) || detectTextPiiKinds(slug).length > 0) return null

  return {
    url: `https://${host}${pathname}`,
    shortUrl: `${host}${pathname}`,
    slug,
  }
}

/**
 * Masks a `GV...` receipt reference code so it can never leak or match raw
 * receipt code scanners by default (e.g. `GVABCDEFG` -> `GV•••••FG`).
 */
export function maskReceiptReferenceCode(referenceCode: string): string {
  const normalized = referenceCode.trim().toUpperCase()
  if (!normalized) return "GV••••"
  if (normalized.startsWith("GV")) {
    if (normalized.length < 6) return "GV••••"
    const tail = normalized.slice(-2)
    const hiddenCount = Math.max(4, normalized.length - 4)
    return `GV${"•".repeat(hiddenCount)}${tail}`
  }
  if (normalized.length < 4) return "••••"
  const tail = normalized.slice(-2)
  const hiddenCount = Math.max(4, normalized.length - 2)
  return `${"•".repeat(hiddenCount)}${tail}`
}

/**
 * Builds the `1080x1080` verified receipt PNG view-model, or returns `null`
 * (fail-closed) when `receivedAmount` is not a positive safe VND integer or
 * `referenceCode` is blank/malformed.
 */
export function buildReceiptCardModel(
  input: ReceiptCardInput,
  options: ReceiptCardOptions = {}
): ReceiptCardModel | null {
  const receivedAmount = parsePositiveVndAmount(input.receivedAmount)
  if (receivedAmount === null) return null

  const normalizedRef = typeof input.referenceCode === "string" ? input.referenceCode.trim().toUpperCase() : ""
  if (!SAFE_REF_CODE_RE.test(normalizedRef)) return null

  const includeReferenceCode = options.includeReferenceCode === true
  const isReferenceCodeMasked = !includeReferenceCode
  const referenceCodeDisplay = includeReferenceCode ? normalizedRef : maskReceiptReferenceCode(normalizedRef)
  const referenceCodeNote = includeReferenceCode ? RECEIPT_CARD_VISIBLE_CODE_NOTE : RECEIPT_CARD_MASKED_CODE_NOTE

  const campaignTitle = sanitizeCampaignTitle(input.campaignTitle)
  const campaignTypeLabel =
    typeof input.campaignTypeLabel === "string" && ALLOWED_TYPE_LABELS.has(input.campaignTypeLabel.trim())
      ? input.campaignTypeLabel.trim()
      : RECEIPT_CARD_DEFAULT_TYPE_LABEL

  const organizerName = sanitizeOrganizerName(input.organizerName)
  const organizerLabel = organizerName
    ? `${organizerName}${input.organizerVerified === true ? " · Đã xác minh" : ""}`
    : null

  const planPeriodLabel = sanitizeMetadataText(input.planPeriodLabel)
  const createdAtText = sanitizeMetadataText(input.createdAtText)
  const issuedAtText = sanitizeMetadataText(input.issuedAtText)
  const qrTarget = sanitizeReceiptQrUrl(input.statementQrUrl)
  const qr = qrTarget ? encodeQrMatrix(qrTarget.url) : null
  const hasRawQrUrl = typeof input.statementQrUrl === "string" && input.statementQrUrl.trim().length > 0
  const qrUnavailableNote = hasRawQrUrl ? RECEIPT_CARD_UNTRUSTED_QR_NOTE : RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE

  const disclaimer = sanitizeDisclaimer(input.disclaimer)
  const footerNote = sanitizeFooterNote(input.footerNote)
  const amountText = formatVnd(receivedAmount).replace(/\u00a0/g, " ")
  const filename = qrTarget ? `give-bien-nhan-${qrTarget.slug}.png` : RECEIPT_CARD_FILENAME_FALLBACK

  return {
    width: RECEIPT_CARD_SIZE,
    height: RECEIPT_CARD_SIZE,
    title: normalizeText(VERIFIED_RECEIPT_TITLE),
    subtitle: normalizeText(VERIFIED_RECEIPT_SUBTITLE),
    statusLabel: normalizeText(VERIFIED_RECEIPT_STATUS_LABEL),
    amountText,
    campaignTitle,
    campaignTypeLabel,
    organizerLabel,
    planPeriodLabel,
    referenceCodeDisplay,
    referenceCodeNote,
    isReferenceCodeMasked,
    createdAtText,
    issuedAtText,
    qrTarget,
    qr,
    qrUnavailableNote,
    qrEyebrow: RECEIPT_CARD_QR_EYEBROW,
    qrCaption: RECEIPT_CARD_QR_CAPTION,
    privacyNote: RECEIPT_CARD_PRIVACY_NOTE,
    disclaimer,
    footerNote,
    filename,
  }
}

/** Splits a URL cleanly across up to `maxLines` lines at `/` or `-` (or char boundary), zero lookbehinds. */
function wrapUrlLines(ctx: CanvasRenderingContext2D, url: string, maxWidth: number, maxLines: number): string[] {
  if (maxLines <= 0 || !url) return []
  if (ctx.measureText(url).width <= maxWidth) return [url]

  const tokens: string[] = []
  let start = 0
  for (let i = 0; i < url.length; i++) {
    const ch = url[i]
    if (ch === "/" || ch === "-") {
      tokens.push(url.slice(start, i + 1))
      start = i + 1
    }
  }
  if (start < url.length) tokens.push(url.slice(start))

  const lines: string[] = []
  let current = ""

  for (const token of tokens) {
    const candidate = `${current}${token}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
      continue
    }
    if (current) {
      lines.push(current)
      current = ""
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1]!
        let chars = Array.from(last)
        while (chars.length > 1 && ctx.measureText(`${chars.join("")}…`).width > maxWidth) {
          chars = chars.slice(0, -1)
        }
        lines[maxLines - 1] = `${chars.join("")}…`
        return lines
      }
    }
    if (ctx.measureText(token).width <= maxWidth) {
      current = token
    } else {
      for (const ch of Array.from(token)) {
        const next = `${current}${ch}`
        if (ctx.measureText(next).width <= maxWidth) {
          current = next
        } else {
          if (current) lines.push(current)
          if (lines.length === maxLines) {
            let chars = Array.from(lines[maxLines - 1]!)
            while (chars.length > 1 && ctx.measureText(`${chars.join("")}…`).width > maxWidth) {
              chars = chars.slice(0, -1)
            }
            lines[maxLines - 1] = `${chars.join("")}…`
            return lines
          }
          current = ch
        }
      }
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, maxLines)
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
  options: { bg: string; fg: string; fontSize?: number; height?: number; padX?: number; sansFont: string }
): number {
  const fontSize = options.fontSize ?? 22
  const height = options.height ?? 44
  const padX = options.padX ?? 18
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const width = Math.ceil(ctx.measureText(text).width + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 6, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
  return width
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  ctx.font = `700 32px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 6, CARD_COLORS.primary)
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
 * Renders the `1080x1080` verified receipt PNG card onto `canvas`.
 * Returns `false` if the browser cannot supply a 2D rendering context.
 */
export function renderReceiptCardCanvas(canvas: HTMLCanvasElement, model: ReceiptCardModel): boolean {
  canvas.width = RECEIPT_CARD_SIZE
  canvas.height = RECEIPT_CARD_SIZE
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const size = RECEIPT_CARD_SIZE
  const padX = 64
  const contentW = size - padX * 2

  // Background and top brand stripe
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 14)

  // Header row: status badge + type badge + Give wordmark
  const headerY = 34
  const statusW = drawBadge(ctx, model.statusLabel.toUpperCase(), padX, headerY, {
    bg: CARD_COLORS.primarySoft,
    fg: CARD_COLORS.primary,
    fontSize: 20,
    height: 40,
    sansFont,
  })
  const isBack = model.campaignTypeLabel === TYPE_LABELS.back
  drawBadge(ctx, model.campaignTypeLabel, padX + statusW + 12, headerY, {
    bg: isBack ? CARD_COLORS.accentSoft : CARD_COLORS.surface,
    fg: isBack ? CARD_COLORS.accent : CARD_COLORS.muted,
    fontSize: 20,
    height: 40,
    sansFont,
  })
  drawGiveBrand(ctx, size - padX, headerY - 1, sansFont)

  // Title & subtitle
  let cursorY = 88
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 34px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.title, padX, cursorY)
  cursorY += 42

  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const subtitleLine = wrapCanvasLines(ctx, model.subtitle, contentW, 1)[0] ?? model.subtitle
  ctx.fillText(subtitleLine, padX, cursorY)
  cursorY += 34

  // Hero verified amount card
  const heroH = 124
  fillRoundedRect(ctx, padX, cursorY, contentW, heroH, 8, CARD_COLORS.primarySoft, CARD_COLORS.border, 2)
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Số tiền đã đối soát", padX + 28, cursorY + 18)

  ctx.font = `700 46px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.amountText, padX + 28, cursorY + 46, contentW - 56)

  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText("Khoản ủng hộ đã vào tài khoản nhận của chiến dịch.", padX + 28, cursorY + 94, contentW - 56)
  cursorY += heroH + 16

  // Details card (zero PII)
  const detailsX = padX
  const detailsW = contentW
  const detailsInnerX = detailsX + 28
  const detailsInnerW = detailsW - 56
  const detailsTop = cursorY

  ctx.font = `700 24px ${sansFont}`
  const campaignLines = wrapCanvasLines(ctx, model.campaignTitle, detailsInnerW, 2)

  let detailsH = 16 + 24 + campaignLines.length * 30 + 6
  if (model.organizerLabel) detailsH += 26
  if (model.planPeriodLabel) detailsH += 26
  detailsH += 10 + 2 + 12 + 24 + 34 // divider + ref code row
  if (model.createdAtText || model.issuedAtText) detailsH += 26
  detailsH += 16

  fillRoundedRect(ctx, detailsX, detailsTop, detailsW, detailsH, 8, CARD_COLORS.surface, CARD_COLORS.border, 2)

  let rowY = detailsTop + 16
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Chiến dịch", detailsInnerX, rowY)
  rowY += 24

  ctx.font = `700 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  for (const line of campaignLines) {
    ctx.fillText(line, detailsInnerX, rowY)
    rowY += 30
  }

  if (model.organizerLabel) {
    rowY += 2
    ctx.font = `500 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const orgLine = wrapCanvasLines(ctx, `Người tổ chức: ${model.organizerLabel}`, detailsInnerW, 1)[0] ?? ""
    ctx.fillText(orgLine, detailsInnerX, rowY)
    rowY += 24
  }

  if (model.planPeriodLabel) {
    rowY += 2
    ctx.font = `500 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const periodLine = wrapCanvasLines(ctx, `Kỳ ủng hộ: ${model.planPeriodLabel}`, detailsInnerW, 1)[0] ?? ""
    ctx.fillText(periodLine, detailsInnerX, rowY)
    rowY += 24
  }

  rowY += 10
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(detailsInnerX, rowY)
  ctx.lineTo(detailsInnerX + detailsInnerW, rowY)
  ctx.stroke()
  rowY += 12

  // Reference code (masked by default)
  ctx.textAlign = "left"
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Mã đối chiếu", detailsInnerX, rowY)

  ctx.textAlign = "right"
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.referenceCodeNote, detailsInnerX + detailsInnerW, rowY)

  ctx.textAlign = "left"
  rowY += 24
  ctx.font = `700 26px ${MONO_FONT}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.referenceCodeDisplay, detailsInnerX, rowY, detailsInnerW)
  rowY += 34

  if (model.createdAtText || model.issuedAtText) {
    const timeParts: string[] = []
    if (model.createdAtText) timeParts.push(`Tạo khoản: ${model.createdAtText}`)
    if (model.issuedAtText) timeParts.push(`Xuất: ${model.issuedAtText}`)
    ctx.font = `500 17px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const timeLine = wrapCanvasLines(ctx, `${timeParts.join(" · ")} (GMT+7)`, detailsInnerW, 1)[0] ?? ""
    ctx.fillText(timeLine, detailsInnerX, rowY)
  }

  cursorY = detailsTop + detailsH + 16

  // Verification QR strip (or text-only notice) sized to keep >= 4px/module on long 80-char slugs.
  const footerReserveH = 140
  const qrAreaH = Math.max(200, size - footerReserveH - cursorY - 16)
  fillRoundedRect(ctx, padX, cursorY, contentW, qrAreaH, 8, CARD_COLORS.bg, CARD_COLORS.border, 2)

  if (model.qr && model.qrTarget) {
    const minRecommendedBox = model.qr.size * 4
    const qrBoxSize = Math.min(Math.max(minRecommendedBox, 212), Math.max(160, qrAreaH - 36))
    const qrX = padX + 24
    const qrY = Math.floor(cursorY + (qrAreaH - qrBoxSize) / 2)
    fillRoundedRect(ctx, qrX - 8, qrY - 8, qrBoxSize + 16, qrBoxSize + 16, 6, "#FFFFFF", CARD_COLORS.border, 2)
    drawQrMatrix(ctx, model.qr, qrX, qrY, qrBoxSize)

    const textX = qrX + qrBoxSize + 36
    const textW = padX + contentW - 24 - textX
    let textY = qrY + Math.max(10, Math.floor((qrBoxSize - 168) / 2))

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(model.qrEyebrow, textX, textY, textW)
    textY += 32

    ctx.font = `700 24px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    const qrTitleLines = wrapCanvasLines(ctx, model.qrCaption, textW, 2)
    for (const line of qrTitleLines) {
      ctx.fillText(line, textX, textY)
      textY += 32
    }

    textY += 4
    ctx.font = `600 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    const shortUrlLines = wrapUrlLines(ctx, model.qrTarget.shortUrl, textW, 2)
    for (const line of shortUrlLines) {
      ctx.fillText(line, textX, textY)
      textY += 24
    }

    textY += 8
    ctx.font = `400 16px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const privLines = wrapCanvasLines(ctx, model.privacyNote, textW, 2)
    for (const line of privLines) {
      ctx.fillText(line, textX, textY)
      textY += 22
    }
  } else {
    ctx.textAlign = "left"
    ctx.textBaseline = "middle"
    ctx.font = `600 20px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const noteLines = wrapCanvasLines(ctx, model.qrUnavailableNote, contentW - 56, 2)
    const startY = cursorY + qrAreaH / 2 - ((noteLines.length - 1) * 28) / 2
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, padX + 28, startY + idx * 28)
    })
  }

  // Disclaimer & footer (#1208 legal/tax neutrality)
  const footerTop = size - footerReserveH
  ctx.setLineDash([8, 6])
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerTop)
  ctx.lineTo(size - padX, footerTop)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `400 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerText = `Lưu ý minh bạch: ${model.disclaimer}`
  const disclaimerLines = wrapCanvasLines(ctx, disclaimerText, contentW, 4)
  let dY = footerTop + 14
  for (const line of disclaimerLines) {
    ctx.fillText(line, padX, dY)
    dY += 21
  }

  ctx.textAlign = "center"
  ctx.textBaseline = "bottom"
  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const footerLine = wrapCanvasLines(ctx, model.footerNote, contentW, 1)[0] ?? model.footerNote
  ctx.fillText(footerLine, size / 2, size - 16)
  ctx.textAlign = "left"

  return true
}
