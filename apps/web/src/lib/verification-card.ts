import { formatLinkPlatformLabelVi, type LinkPlatform } from "./ai-screening/link-target"
import { classifyTrafficLightVerdict, type TrafficLightTone } from "./ai-screening/traffic-light"
import {
  maskBankAccountForDisplay,
  maskPhoneForDisplay,
  SCREENING_PILLARS,
  type RiskLevel,
  type RiskSignal,
  type ScreeningLinkFetchStatus,
  type ScreeningPillar,
  type ScreeningReport,
  type SignalSeverity,
} from "./ai-screening/types"
import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"

/**
 * Pure browser-local Decree 13 Shareable Verification Card Engine
 * (Give v28 Phase 2 — DOS/Give#616, upgraded for Give v102E — DOS/Give#1386).
 *
 * Strict privacy, security & architecture invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, zero `@/server/*`,
 *   zero `@/lib/supabase`, zero `ai`, zero network calls, zero storage writes.
 * - Non-negotiable Decree 13/2023/NĐ-CP PII masking: every phone number,
 *   bank account number, CCCD, email, and raw URL query/credential is
 *   scrubbed/masked BEFORE entering the card model, SVG markup, Canvas 2D
 *   pixels, or Zalo/Facebook captions.
 * - Plain Vietnamese user-facing copy: zero internal or vendor jargon
 *   (`DOSafe`, `DOS Claw`, `AI Vision`, `BIN`, `NAPAS`, `Tingee`, `4 lớp`).
 * - Strict XML escaping on every dynamic string interpolated into SVG.
 * - Mandatory Give non-custody legal footer + `give.vn/kiem-tra` on every card
 *   and share caption.
 */

// ---------------------------------------------------------------------------
// Constants, Formats & Dark Editorial Palette (DESIGN.md Section 4 Dark)
// ---------------------------------------------------------------------------

export const GIVE_CHECKER_SHORT_URL = "https://give.vn/kiem-tra"
export const GIVE_AI_CHECKER_URL = "https://give.vn/kiem-tra"

export const VERIFICATION_NON_CUSTODY_FOOTER_LINE_1 =
  "Give không giữ tiền · Kết quả kiểm tra chỉ mang tính tham khảo đối chiếu"
export const VERIFICATION_NON_CUSTODY_FOOTER_LINE_2 = "Kiểm tra miễn phí trước khi ủng hộ tại give.vn/kiem-tra"
export const VERIFICATION_NON_CUSTODY_FOOTER =
  "Give không giữ tiền · Kết quả kiểm tra chỉ mang tính tham khảo đối chiếu · give.vn/kiem-tra"

const SVG_SANS_FONT = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

export type VerificationCardFormatId = "square_1x1" | "story_9x16"

export interface VerificationCardFormatSpec {
  readonly id: VerificationCardFormatId
  readonly label: string
  readonly shortLabel: string
  readonly aspectLabel: string
  readonly width: number
  readonly height: number
  readonly recommendedFor: string
}

export const VERIFICATION_CARD_FORMATS: Record<VerificationCardFormatId, VerificationCardFormatSpec> = {
  square_1x1: {
    id: "square_1x1",
    label: "Vuông 1:1 (Facebook / Zalo)",
    shortLabel: "Vuông 1:1",
    aspectLabel: "1:1",
    width: 1080,
    height: 1080,
    recommendedFor: "Chia sẻ bài đăng Facebook, nhóm Zalo, tin nhắn",
  },
  story_9x16: {
    id: "story_9x16",
    label: "Dọc 9:16 (Story / Reels)",
    shortLabel: "Dọc 9:16",
    aspectLabel: "9:16",
    width: 1080,
    height: 1920,
    recommendedFor: "Facebook Story, Zalo Khoảnh khắc, Reels",
  },
}

export const VERIFICATION_CARD_FORMAT_LIST: readonly VerificationCardFormatSpec[] = [
  VERIFICATION_CARD_FORMATS.square_1x1,
  VERIFICATION_CARD_FORMATS.story_9x16,
]

export const VERIFICATION_RISK_LABELS_VI: Record<RiskLevel, string> = {
  low: "Rủi ro thấp",
  medium: "Cần kiểm chứng",
  high: "Rủi ro cao",
  critical: "Cảnh báo nghiêm trọng",
}

/**
 * Neutral verdict label matching `classifyTrafficLightVerdict` for
 * insufficient, unverified, or degraded checks (never emerald green `"Rủi ro thấp"`).
 */
export const VERIFICATION_NEUTRAL_LABEL_VI = "Chưa đủ dữ liệu để kết luận"

const CARD_PILLAR_SHORT_LABELS_VI: Record<ScreeningPillar, string> = {
  phone: "Số điện thoại",
  bank_account: "Tài khoản NH",
  organizer: "Người kêu gọi",
  campaign_content: "Nội dung NĐ 93",
}

/** Dark editorial emerald palette aligned 1:1 with DESIGN.md Section 4 Dark tokens. */
const DARK_PALETTE = {
  bg: "#0F1115",
  surface: "#171A20",
  surfaceRaised: "#1E222A",
  border: "#2A2F38",
  text: "#F2F4F7",
  muted: "#A3AAB8",
  primary: "#34D399",
  primaryFg: "#052E22",
  primarySoft: "#0B2A21",
  accent: "#FB923C",
  accentSoft: "#2A1A0E",
  warning: "#FDB022",
  warningSoft: "#2A1F0A",
  danger: "#F97066",
  dangerSoft: "#2D1412",
} as const

interface RiskVisualTone {
  readonly fg: string
  readonly bg: string
  readonly bar: string
}

function resolveRiskTone(level: RiskLevel): RiskVisualTone {
  switch (level) {
    case "low":
      return { fg: DARK_PALETTE.primary, bg: DARK_PALETTE.primarySoft, bar: DARK_PALETTE.primary }
    case "medium":
      return { fg: DARK_PALETTE.warning, bg: DARK_PALETTE.warningSoft, bar: DARK_PALETTE.warning }
    case "high":
      return { fg: DARK_PALETTE.accent, bg: DARK_PALETTE.accentSoft, bar: DARK_PALETTE.accent }
    case "critical":
      return { fg: DARK_PALETTE.danger, bg: DARK_PALETTE.dangerSoft, bar: DARK_PALETTE.danger }
  }
}

/**
 * Resolves the card's primary visual tone from `classifyTrafficLightVerdict`
 * so insufficient/unverified/degraded (`neutral`) checks always render calm
 * neutral grey and NEVER emerald green.
 */
function resolveCardVerdictTone(verdictTone: TrafficLightTone, riskLevel: RiskLevel): RiskVisualTone {
  switch (verdictTone) {
    case "neutral":
      return { fg: DARK_PALETTE.muted, bg: DARK_PALETTE.surfaceRaised, bar: DARK_PALETTE.muted }
    case "safe":
      return { fg: DARK_PALETTE.primary, bg: DARK_PALETTE.primarySoft, bar: DARK_PALETTE.primary }
    case "warning":
      return { fg: DARK_PALETTE.warning, bg: DARK_PALETTE.warningSoft, bar: DARK_PALETTE.warning }
    case "danger":
      return riskLevel === "critical"
        ? { fg: DARK_PALETTE.danger, bg: DARK_PALETTE.dangerSoft, bar: DARK_PALETTE.danger }
        : { fg: DARK_PALETTE.accent, bg: DARK_PALETTE.accentSoft, bar: DARK_PALETTE.accent }
  }
}

function resolveFindingDotColor(severity: SignalSeverity): string {
  switch (severity) {
    case "pass":
      return DARK_PALETTE.primary
    case "info":
      return DARK_PALETTE.muted
    case "warn":
      return DARK_PALETTE.warning
    case "flag":
      return DARK_PALETTE.danger
  }
}

// ---------------------------------------------------------------------------
// Decree 13 PII Masking & XSS Escaping Helpers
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

function isAlreadyMaskedPhone(raw: string): boolean {
  const compact = raw.replace(/\s+/g, "")
  return /^(?:\d{0,2}\*{3,}\d{2,4})$/.test(compact)
}

function isAlreadyMaskedAccount(raw: string): boolean {
  const compact = raw.replace(/\s+/g, "").toUpperCase()
  return /^\*{3,}[A-Z0-9]{2,4}$/.test(compact)
}

/**
 * Normalizes and masks a phone number in line with Decree 13/2023/NĐ-CP:
 * - Raw Vietnamese phones (e.g. `0912345678`, `+84 912 345 678`) -> `09****678`
 * - Already masked values (e.g. `****8899`, `09****678`) -> preserved cleanly
 * - Shorter or non-standard inputs -> `maskPhoneForDisplay` (`****XXXX`)
 */
export function maskPhoneForCard(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = stripControlChars(raw)
  if (!cleaned) return null
  if (isAlreadyMaskedPhone(cleaned)) return cleaned.replace(/\s+/g, "")

  const digits = cleaned.replace(/\D/g, "")
  if (digits.length === 0) return null

  let local = digits
  if (local.startsWith("84") && local.length >= 10 && local.length <= 12) {
    local = `0${local.slice(2)}`
  }

  if (local.startsWith("0") && local.length >= 9 && local.length <= 11) {
    return `${local.slice(0, 2)}****${local.slice(-3)}`
  }

  return maskPhoneForDisplay(digits)
}

/**
 * Masks a bank account number in line with Decree 13/2023/NĐ-CP (`****XXXX`).
 * Keeps only the last 4 characters so raw bank account numbers never leak.
 */
export function maskBankAccountForCard(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = stripControlChars(raw)
  if (!cleaned) return null
  if (isAlreadyMaskedAccount(cleaned)) return cleaned.replace(/\s+/g, "").toUpperCase()

  const compact = cleaned.replace(/[\s.-]/g, "").toUpperCase()
  if (compact.length < 4) return null
  return maskBankAccountForDisplay(compact)
}

function isVietnamesePhoneDigits(digits: string): boolean {
  if (/^0[35789]\d{8}$/.test(digits)) return true
  if (/^84[35789]\d{8}$/.test(digits)) return true
  if (/^02\d{8,9}$/.test(digits)) return true
  if (/^842\d{8,9}$/.test(digits)) return true
  return false
}

const CURRENCY_SUFFIX_REGEX = /^\s*(?:vn[dđ]|đồng|dong|₫|đ)(?![A-Za-z\u00C0-\u1EF9])/i

function scrubInlinePiiPatterns(raw: string): string {
  let text = raw

  // 1. Mask email addresses (keep first char + domain)
  text = text.replace(/\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "$1***@$2")

  // 2. Mask explicit +84 / 84 / 0 Vietnamese phones (contiguous or separated by space/dot/dash)
  text = text.replace(
    /(?<![A-Za-z0-9*])(?:\+?84|0)(?:[\s.-]?\d){8,10}(?![A-Za-z0-9])/g,
    (match, offset: number, full: string) => {
      const trailing = full.slice(offset + match.length)
      if (CURRENCY_SUFFIX_REGEX.test(trailing)) return match
      const digits = match.replace(/\D/g, "")
      if (isVietnamesePhoneDigits(digits)) {
        return maskPhoneForCard(digits) ?? "****"
      }
      if (digits.length >= 8 && digits.length <= 19) {
        return maskBankAccountForDisplay(digits)
      }
      return match
    }
  )

  // 3. Mask contiguous 8–19 digit sequences (bank accounts, CCCD/CMND) unless followed by currency unit
  text = text.replace(/(?<![A-Za-z0-9*])\d{8,19}(?![A-Za-z0-9])/g, (match, offset: number, full: string) => {
    const trailing = full.slice(offset + match.length)
    if (CURRENCY_SUFFIX_REGEX.test(trailing)) return match
    if (isVietnamesePhoneDigits(match)) {
      return maskPhoneForCard(match) ?? "****"
    }
    return maskBankAccountForDisplay(match)
  })

  // 4. Mask space/dash-grouped 8–19 digit bank accounts / CCCD (e.g. "1903 4567 8901 23", "1903-4567-8901")
  text = text.replace(
    /(?<![A-Za-z0-9*])\d{3,6}(?:[\s-]\d{3,6}){1,4}(?![A-Za-z0-9])/g,
    (match, offset: number, full: string) => {
      const trailing = full.slice(offset + match.length)
      if (CURRENCY_SUFFIX_REGEX.test(trailing)) return match
      const digits = match.replace(/\D/g, "")
      if (digits.length < 8 || digits.length > 19) return match
      if (isVietnamesePhoneDigits(digits)) {
        return maskPhoneForCard(digits) ?? "****"
      }
      return maskBankAccountForDisplay(digits)
    }
  )

  return text
}

function scrubUrlInFreeText(rawUrl: string, compactForCard: boolean): string {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "[liên kết]"

    const rawHost = parsed.hostname.toLowerCase()
    if (!rawHost) return "[liên kết]"
    const displayHost = compactForCard ? rawHost.replace(/^www\./, "") : rawHost
    const scrubbedHost = scrubInlinePiiPatterns(displayHost)

    let decodedPath = parsed.pathname
    try {
      decodedPath = decodeURIComponent(parsed.pathname)
    } catch {
      // Keep raw pathname when percent-encoding is malformed
    }
    const cleanPath = stripControlChars(decodedPath)
    const scrubbedPath = scrubInlinePiiPatterns(cleanPath)

    const hasSensitiveParts =
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.search !== "" ||
      parsed.hash !== "" ||
      scrubbedHost !== displayHost ||
      scrubbedPath !== decodedPath ||
      cleanPath !== decodedPath

    if (!compactForCard && !hasSensitiveParts) {
      return rawUrl
    }

    if (!scrubbedPath || scrubbedPath === "/") {
      return compactForCard ? scrubbedHost : `${parsed.protocol}//${scrubbedHost}`
    }

    const pathChars = Array.from(scrubbedPath)
    const finalPath = compactForCard && pathChars.length > 28 ? `${pathChars.slice(0, 28).join("")}…` : scrubbedPath
    return compactForCard ? `${scrubbedHost}${finalPath}` : `${parsed.protocol}//${scrubbedHost}${finalPath}`
  } catch {
    return "[liên kết]"
  }
}

/**
 * Scrubs raw Vietnamese phone numbers, 8–19 digit bank account numbers / CCCDs,
 * email addresses, and sensitive URL credentials/query strings/embedded PII from
 * arbitrary free text so zero raw PII can ever leak into card SVGs, Canvas PNGs,
 * or share captions. Clean, PII-free `https://` URLs without credentials or query
 * parameters are preserved intact so callers checking `scrubPiiInText(s) === s`
 * continue to accept clean URLs.
 */
export function scrubPiiInText(raw: string | null | undefined, maxLength = 320): string {
  if (!raw) return ""
  let text = stripControlChars(raw)
  if (!text) return ""

  // 0. Scrub URL credentials, query parameters, fragments, and embedded URL PII
  text = text.replace(/https?:\/\/[^\s<>"')\]}]+/gi, (rawUrl) => scrubUrlInFreeText(rawUrl, false))
  text = scrubInlinePiiPatterns(text)

  const chars = Array.from(text)
  if (chars.length <= maxLength) return text
  return `${chars
    .slice(0, Math.max(1, maxLength - 1))
    .join("")
    .trimEnd()}…`
}

/**
 * Strips internal vendor/fintech/engineering jargon (`DOSafe`, `DOS Claw`,
 * `AI Vision`, `NAPAS`, `BIN`, `Tingee`, `4 lớp`, `AER`, `bốn mắt`, `gemini-*`,
 * `Give DB`) so every card bullet and share caption reads in plain Vietnamese.
 */
export function stripCardVendorJargonVi(raw: string | null | undefined): string {
  if (!raw) return ""
  const cleaned = raw
    .replace(/dữ liệu đối chiếu DOSafe/gi, "dữ liệu cảnh báo cộng đồng")
    .replace(/cảnh báo cộng đồng trên DOSafe/gi, "cảnh báo từ cộng đồng")
    .replace(/(?:trên|từ|của|qua|bởi)\s+DOSafe\b/gi, "từ hệ thống cảnh báo cộng đồng")
    .replace(/(?<![\p{L}\p{N}_.-])DOSafe(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "hệ thống cảnh báo cộng đồng")
    .replace(/\bDOS\s*Claw\b/gi, "trợ lý kiểm tra tự động")
    .replace(/\bAI\s*Vision\b/gi, "quét ảnh tự động")
    .replace(/Ngân hàng NAPAS hợp lệ/gi, "Ngân hàng Việt Nam hợp lệ")
    .replace(/danh sách NAPAS chuẩn/gi, "danh sách ngân hàng Việt Nam chuẩn")
    .replace(/(?<![\p{L}\p{N}_.-])NAPAS(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "ngân hàng Việt Nam")
    .replace(/\s*\((?:mã\s+)?BIN(?:\s+\d+)?\)/gi, "")
    .replace(/Mã BIN ngân hàng/gi, "Mã ngân hàng")
    .replace(/(?<![\p{L}\p{N}_.-])BIN(?![\p{L}\p{N}_-]|\.[a-z0-9])/gu, "mã ngân hàng")
    .replace(/(?<![\p{L}\p{N}_.-])Tingee(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "cổng đối soát ngân hàng")
    .replace(
      /((?:sàng lọc|đối chiếu|kiểm tra|thẩm định|phân tích|quy trình|bộ lọc|rà soát)\s+)4\s*lớp(?!\s*học)/giu,
      "$1nhiều bước"
    )
    .replace(/\b4\s*lớp(?!\s*học)/giu, "nhiều tiêu chí")
    .replace(/(?<![\p{L}\p{N}_.-])AER(?![\p{L}\p{N}_-]|\.[a-z0-9])/gu, "bằng chứng giải ngân")
    .replace(/bốn\s*mắt/giu, "kiểm duyệt độc lập")
    .replace(/\bgemini-[a-z0-9.-]+/gi, "AI kiểm tra tự động")
    .replace(/\bGive\s*DB\b/gi, "hồ sơ công khai trên Give")
    .replace(/Cơ sở dữ liệu Give/gi, "hồ sơ công khai trên Give")
    .replace(/\s{2,}/g, " ")
    .trim()

  return cleaned
}

function sanitizeCardText(raw: string | null | undefined, maxLength = 320): string {
  if (!raw) return ""
  const normalized = stripControlChars(raw)
  if (!normalized) return ""
  // Compact & scrub URLs (surrogate-safe, stripping credentials/query/control chars) before inline PII pass
  const compactUrls = normalized.replace(/https?:\/\/[^\s<>"')\]}]+/gi, (rawUrl) => scrubUrlInFreeText(rawUrl, true))
  const piiScrubbed = scrubPiiInText(compactUrls, Math.max(maxLength * 2, 480))
  if (!piiScrubbed) return ""
  const startsUpper = /^\p{Lu}/u.test(piiScrubbed)
  let plain = stripCardVendorJargonVi(piiScrubbed)
  if (startsUpper && plain.length > 0 && /^\p{Ll}/u.test(plain)) {
    const first = Array.from(plain)[0]!
    plain = first.toLocaleUpperCase("vi-VN") + plain.slice(first.length)
  }
  const chars = Array.from(plain)
  if (chars.length <= maxLength) return plain
  return `${chars
    .slice(0, Math.max(1, maxLength - 1))
    .join("")
    .trimEnd()}…`
}

function normalizeSingleDomainForCard(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = stripControlChars(raw)
  if (!cleaned) return null
  if (/^(?:javascript|data|vbscript|file):/i.test(cleaned)) return null

  let hostCandidate = cleaned
  try {
    const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`
    const parsed = new URL(withScheme)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    hostCandidate = parsed.hostname
  } catch {
    hostCandidate = cleaned.replace(/^https?:\/\//i, "").split(/[/?#\\]/)[0] ?? ""
    const atIdx = hostCandidate.lastIndexOf("@")
    if (atIdx !== -1) hostCandidate = hostCandidate.slice(atIdx + 1)
    hostCandidate = hostCandidate.replace(/:\d+$/, "")
  }

  let normalized = hostCandidate.trim().toLowerCase().replace(/\.+$/, "")
  if (normalized.startsWith("www.") && normalized.slice(4).includes(".")) {
    normalized = normalized.slice(4)
  }
  normalized = normalized.replace(/[<>"'\s]/g, "")
  if (!normalized || !normalized.includes(".")) return null

  const scrubbed = scrubPiiInText(normalized, 48)
  return scrubbed || null
}

/**
 * Extracts a clean, Decree-13 masked domain string from `report.linkInspection`
 * with zero raw query params, fragments, credentials, phones, or bank accounts.
 */
export function maskDomainForCard(
  domain: string | null | undefined,
  finalDomain?: string | null,
  urlMasked?: string | null,
  isShortener = false
): string | null {
  const originHost = normalizeSingleDomainForCard(domain)
  const finalHost = normalizeSingleDomainForCard(finalDomain)
  if (isShortener && originHost && finalHost && originHost !== finalHost) {
    const combined = `${originHost} → ${finalHost}`
    return Array.from(combined).length <= 42 ? combined : finalHost
  }
  return finalHost ?? originHost ?? normalizeSingleDomainForCard(urlMasked)
}

function sanitizeCaptionLine(raw: string): string {
  return sanitizeCardText(raw, 400).replace(/[<>]/g, "")
}

// ---------------------------------------------------------------------------
// Card Model Types & Builder
// ---------------------------------------------------------------------------

export interface VerificationCardInput {
  report: ScreeningReport
  subjectLabel?: string | null
  phoneRawOrMasked?: string | null
  accountRawOrMasked?: string | null
  bankName?: string | null
  sourceLabel?: string | null
  checkedAtIso?: string | null
  isDemo?: boolean
}

export interface VerificationCardFinding {
  readonly severity: SignalSeverity
  readonly text: string
}

export interface VerificationCardPillarStat {
  readonly pillar: ScreeningPillar
  readonly label: string
  readonly score: number
  readonly checked: boolean
  readonly level: RiskLevel
}

export interface VerificationCardLinkContext {
  readonly platform: LinkPlatform
  readonly platformLabelVi: string
  readonly maskedDomain: string | null
  readonly fetchStatus: ScreeningLinkFetchStatus
  readonly truncated?: boolean
  readonly isShortener: boolean
  readonly isHttps: boolean
}

export interface VerificationCardModel {
  readonly score: number
  readonly riskLevel: RiskLevel
  readonly verdictTone: TrafficLightTone
  readonly riskBadgeLabel: string
  readonly trustLabel: string
  readonly summary: string
  readonly subjectLabel: string
  readonly maskedPhone: string | null
  readonly maskedAccount: string | null
  readonly bankName: string | null
  readonly sourceLabel: string
  readonly checkedAtDisplay: string
  readonly dosafeStatusText: string
  readonly linkContext: VerificationCardLinkContext | null
  readonly completenessScore: number | null
  readonly findings: readonly VerificationCardFinding[]
  readonly pillars: readonly VerificationCardPillarStat[]
  readonly isDemo: boolean
  readonly footerLine1: string
  readonly footerLine2: string
  readonly footerText: string
}

function formatCheckedAtVi(iso: string | null | undefined): string {
  const candidate = iso ? new Date(iso) : new Date()
  if (Number.isNaN(candidate.getTime())) {
    return "Vừa kiểm tra"
  }
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(candidate)
  } catch {
    const dd = String(candidate.getUTCDate()).padStart(2, "0")
    const mm = String(candidate.getUTCMonth() + 1).padStart(2, "0")
    const yyyy = candidate.getUTCFullYear()
    return `${dd}/${mm}/${yyyy}`
  }
}

function summarizeCommunityAlertStatus(report: ScreeningReport): string {
  const flaggedCount = report.dosafe.verdicts.filter((v) => v.flagged || v.riskScore >= 75).length
  switch (report.dosafe.status) {
    case "ok":
      return flaggedCount > 0
        ? `Cảnh báo cộng đồng: Phát hiện ${flaggedCount} tín hiệu trùng khớp`
        : "Đối chiếu cộng đồng: Đã kiểm tra · Chưa ghi nhận cảnh báo"
    case "partial":
      return flaggedCount > 0
        ? `Cảnh báo cộng đồng: Phát hiện ${flaggedCount} tín hiệu (đối chiếu một phần)`
        : "Đối chiếu cộng đồng: Mới đối chiếu một phần"
    case "rate_limited":
      return "Đối chiếu cộng đồng: Tạm giới hạn lưu lượng"
    case "unavailable":
      return "Đối chiếu cộng đồng: Tạm gián đoạn kết nối"
    case "skipped":
      return "Chế độ kiểm tra quy tắc tự động trên Give"
  }
}

function severityRank(severity: SignalSeverity, verdictTone: TrafficLightTone): number {
  if (verdictTone === "safe") {
    switch (severity) {
      case "pass":
        return 0
      case "info":
        return 1
      case "warn":
        return 2
      case "flag":
        return 3
    }
  }
  switch (severity) {
    case "flag":
      return 0
    case "warn":
      return 1
    case "info":
      return 2
    case "pass":
      return 3
  }
}

function buildLinkUnreadableFinding(linkContext: VerificationCardLinkContext | null): VerificationCardFinding | null {
  if (!linkContext) return null
  switch (linkContext.fetchStatus) {
    case "blocked":
      return {
        severity: "warn",
        text: "Hệ thống đã chặn mở đường dẫn do địa chỉ đích không hợp lệ hoặc nội bộ — không nên bấm mở.",
      }
    case "login_wall":
      return {
        severity: "info",
        text: `${linkContext.platformLabelVi} yêu cầu đăng nhập nên chưa đọc tự động được nội dung bài viết — cần đối chiếu thêm.`,
      }
    case "timeout":
      return {
        severity: "info",
        text: `Trang nguồn ${linkContext.platformLabelVi} phản hồi chậm nên chưa tải kịp nội dung bài viết.`,
      }
    case "error":
      return {
        severity: "info",
        text: `Chưa tải tự động được nội dung bài viết từ ${linkContext.platformLabelVi} — hãy tự kiểm tra thêm văn bản.`,
      }
    default:
      if (linkContext.truncated) {
        return {
          severity: "info",
          text: "Trang đích dài hơn giới hạn đọc nhanh — Give mới đọc phần đầu trang, nội dung phía dưới có thể chưa được quét hết.",
        }
      }
      return null
  }
}

function extractTopFindings(
  report: ScreeningReport,
  verdictTone: TrafficLightTone,
  linkContext: VerificationCardLinkContext | null,
  neutralFallback?: string
): VerificationCardFinding[] {
  const allSignals: RiskSignal[] = []
  const seenIds = new Set<string>()

  const pushSignal = (signal: RiskSignal) => {
    const key = `${signal.id}:${signal.titleVi}`
    if (seenIds.has(key)) return
    seenIds.add(key)
    allSignals.push(signal)
  }

  for (const pillarKey of SCREENING_PILLARS) {
    for (const signal of report.pillars[pillarKey]?.signals ?? []) {
      pushSignal(signal)
    }
  }
  for (const signal of report.signals ?? []) {
    pushSignal(signal)
  }

  allSignals.sort((a, b) => severityRank(a.severity, verdictTone) - severityRank(b.severity, verdictTone))

  const findings: VerificationCardFinding[] = []
  const seenTexts = new Set<string>()

  const addFinding = (severity: SignalSeverity, rawText: string) => {
    if (findings.length >= 4) return
    const scrubbed = sanitizeCardText(rawText, 130)
    if (!scrubbed) return
    const dedupe = scrubbed.toLowerCase()
    if (seenTexts.has(dedupe)) return
    seenTexts.add(dedupe)
    findings.push({ severity, text: scrubbed })
  }

  // 1. Prioritize flagged community alert verdicts first
  for (const verdict of report.dosafe.verdicts) {
    if (verdict.flagged || verdict.riskScore >= 75) {
      const entityMasked = sanitizeCardText(verdict.entityIdMasked, 32)
      const detail = verdict.summary ? `: ${verdict.summary}` : " xuất hiện trong dữ liệu cảnh báo cộng đồng."
      addFinding("flag", `Cảnh báo cộng đồng ghi nhận ${entityMasked} (${verdict.riskScore}/100)${detail}`)
    }
  }

  // 2. Surface unreadable link status clearly (SSRF-blocked, login-wall, timeout, error)
  const linkNotice = buildLinkUnreadableFinding(linkContext)
  if (linkNotice) {
    addFinding(linkNotice.severity, linkNotice.text)
  }

  // 3. Always surface v101 AI scam indicators early so warning/danger findings are never dropped
  for (const indicator of report.ai.scamIndicatorsVi ?? []) {
    if (!indicator.trim()) continue
    addFinding(verdictTone === "danger" ? "flag" : "warn", indicator)
  }

  // 4. Next, top sorted signals across the pillars
  const suppressPassSignals = verdictTone === "neutral" || linkContext?.fetchStatus === "blocked"
  for (const signal of allSignals) {
    // Never show reassuring pass bullets on neutral insufficient/unreadable or SSRF-blocked cards
    if (suppressPassSignals && signal.severity === "pass") continue
    const combined = signal.titleVi ? signal.titleVi : signal.detailVi
    addFinding(signal.severity, combined)
  }

  // 5. Next, Decree 93 gaps from AI synthesis
  for (const gap of report.ai.decree93Gaps ?? []) {
    addFinding("warn", `Thiếu thông tin minh bạch: ${gap}`)
  }

  // 6. Next, v101 completeness missing facts when slots remain
  for (const missing of report.completeness?.missingFactsVi ?? []) {
    addFinding("info", missing)
  }

  // 7. Fallback if report had no explicit signal items
  if (findings.length === 0) {
    if (verdictTone === "neutral") {
      addFinding(
        "info",
        neutralFallback || "Chưa đủ dữ liệu xác minh để khẳng định an toàn — hãy đối chiếu thêm sao kê công khai."
      )
    } else if (verdictTone === "safe") {
      addFinding(
        "pass",
        report.ai.accuracyAssessmentVi ||
          report.summaryVi ||
          "Thông tin kiểm tra cho thấy tín hiệu minh bạch ổn định — vẫn nên đối chiếu tên chủ tài khoản trước khi chuyển."
      )
    } else {
      addFinding(
        "warn",
        report.ai.accuracyAssessmentVi ||
          report.summaryVi ||
          "Đã hoàn tất rà soát các tín hiệu minh bạch và cảnh báo an toàn trên Give.vn."
      )
    }
  }

  return findings
}

function resolveDefaultPhoneFromReport(report: ScreeningReport): string | null {
  const phoneVerdict = report.dosafe.verdicts.find((v) => v.entityType === "phone")
  return phoneVerdict ? maskPhoneForCard(phoneVerdict.entityIdMasked) : null
}

function resolveDefaultAccountFromReport(report: ScreeningReport): string | null {
  const bankVerdict = report.dosafe.verdicts.find((v) => v.entityType === "bank_account")
  if (!bankVerdict) return null
  const rawPart = bankVerdict.entityIdMasked.includes(":")
    ? bankVerdict.entityIdMasked.split(":").pop()
    : bankVerdict.entityIdMasked
  return maskBankAccountForCard(rawPart)
}

function buildLinkContextFromReport(report: ScreeningReport): VerificationCardLinkContext | null {
  const link = report.linkInspection
  if (!link) return null
  const rawLabel = link.platformLabelVi?.trim()
  const platformLabelVi = sanitizeCardText(rawLabel || formatLinkPlatformLabelVi(link.platform), 32) || "Trang web"
  const maskedDomain = maskDomainForCard(link.domain, link.finalDomain, link.urlMasked, Boolean(link.isShortener))
  return {
    platform: link.platform,
    platformLabelVi,
    maskedDomain,
    fetchStatus: link.fetchStatus,
    ...(link.truncated ? { truncated: true } : {}),
    isShortener: Boolean(link.isShortener),
    isHttps: Boolean(link.isHttps),
  }
}

/**
 * Builds a strictly Decree 13 PII-masked verification card model from a
 * `ScreeningReport` and optional masked/raw entity metadata.
 */
export function buildVerificationCardModel(input: VerificationCardInput): VerificationCardModel {
  const { report } = input
  const verdict = classifyTrafficLightVerdict(report)
  const linkContext = buildLinkContextFromReport(report)
  const completenessScore =
    report.completeness && Number.isFinite(report.completeness.score)
      ? Math.max(0, Math.min(100, Math.round(report.completeness.score)))
      : null

  const linkFetchStatus = linkContext?.fetchStatus
  const isLinkBlocked = linkFetchStatus === "blocked"
  const isLinkUnreadable =
    linkFetchStatus === "login_wall" ||
    linkFetchStatus === "blocked" ||
    linkFetchStatus === "timeout" ||
    linkFetchStatus === "error"
  const isLinkTruncated =
    Boolean(linkContext?.truncated) && (linkFetchStatus === "fetched" || linkFetchStatus === "oembed")
  const isSeverelyIncomplete = completenessScore !== null && completenessScore < 40
  const hasScamIndicators = (report.ai.scamIndicatorsVi ?? []).some((item) => item.trim().length > 0)

  // Zero-false-green invariant: never classify blocked, scam-flagged, unreadable, truncated, or severely incomplete reports as green "safe"
  let verdictTone: TrafficLightTone = verdict.tone
  if (isLinkBlocked && (verdictTone === "safe" || verdictTone === "neutral")) {
    verdictTone = "warning"
  } else if (verdictTone === "safe" && hasScamIndicators) {
    verdictTone = "warning"
  } else if (verdictTone === "safe" && (isLinkUnreadable || isLinkTruncated || isSeverelyIncomplete)) {
    verdictTone = "neutral"
  }

  const score = Number.isFinite(report.overallScore) ? Math.max(0, Math.min(100, Math.round(report.overallScore))) : 0
  const riskLevel = report.riskLevel
  const riskBadgeLabel =
    verdictTone === "neutral"
      ? VERIFICATION_NEUTRAL_LABEL_VI
      : verdictTone === "safe"
        ? VERIFICATION_RISK_LABELS_VI.low
        : verdictTone === "warning"
          ? VERIFICATION_RISK_LABELS_VI.medium
          : riskLevel === "critical"
            ? VERIFICATION_RISK_LABELS_VI.critical
            : VERIFICATION_RISK_LABELS_VI.high

  const { dosafeDegraded } = verdict
  const downgradedToNeutral = verdictTone === "neutral" && verdict.tone !== "neutral"
  const downgradedToWarning = verdictTone === "warning" && verdict.tone !== "warning"

  const maskedPhone = maskPhoneForCard(input.phoneRawOrMasked) ?? resolveDefaultPhoneFromReport(report)
  const maskedAccount = maskBankAccountForCard(input.accountRawOrMasked) ?? resolveDefaultAccountFromReport(report)
  const bankName = input.bankName ? sanitizeCardText(input.bankName, 48) || null : null

  const rawSubject = input.subjectLabel ? sanitizeCardText(input.subjectLabel, 110) : ""
  const linkPageTitle = report.linkInspection?.pageTitle ? sanitizeCardText(report.linkInspection.pageTitle, 110) : ""
  const fallbackSubject = maskedAccount
    ? `Tài khoản ${maskedAccount}${bankName ? ` · ${bankName}` : ""}`
    : maskedPhone
      ? `Số điện thoại ${maskedPhone}`
      : linkPageTitle
        ? linkPageTitle
        : linkContext
          ? `Liên kết ${linkContext.platformLabelVi}${linkContext.maskedDomain ? ` (${linkContext.maskedDomain})` : ""}`
          : "Kết quả kiểm tra độ tin cậy thiện nguyện"

  const subjectLabel = rawSubject || fallbackSubject
  const defaultSourceLabel = linkContext
    ? `Kiểm tra liên kết ${linkContext.platformLabelVi}`
    : "Kiểm tra trực tiếp trên Give.vn"
  const sourceLabel = input.sourceLabel
    ? sanitizeCardText(input.sourceLabel, 60) || defaultSourceLabel
    : defaultSourceLabel

  const trustLabel =
    verdictTone === "neutral"
      ? dosafeDegraded
        ? "Nguồn đối chiếu tạm gián đoạn — chưa thể kết luận"
        : isLinkUnreadable
          ? "Chưa đọc được nội dung bài đăng — cần kiểm chứng thêm"
          : isLinkTruncated
            ? "Mới đọc phần đầu trang — cần kiểm chứng thêm"
            : "Chưa đủ căn cứ xác minh — cần kiểm tra thêm"
      : downgradedToWarning
        ? isLinkBlocked
          ? "Đường dẫn bị chặn truy cập — cần kiểm chứng trước khi ủng hộ"
          : "Phát hiện dấu hiệu cần thận trọng — nên xác minh thêm"
        : sanitizeCardText(report.trustLabelVi || riskBadgeLabel, 120)

  const neutralGuidance = downgradedToNeutral
    ? isLinkUnreadable
      ? "Chưa đọc được đầy đủ nội dung bài đăng từ đường dẫn — cần đối chiếu thêm sao kê và danh tính trước khi ủng hộ."
      : isLinkTruncated
        ? "Trang nguồn dài hơn giới hạn đọc nhanh nên Give mới đọc phần đầu trang — hãy đối chiếu thêm thông tin nằm sâu hơn trước khi ủng hộ."
        : "Thông tin cung cấp còn thiếu nhiều mục quan trọng — chưa đủ căn cứ để khẳng định an toàn."
    : verdict.guidanceVi

  const summary =
    verdictTone === "neutral"
      ? sanitizeCardText(neutralGuidance, 220)
      : downgradedToWarning
        ? isLinkBlocked
          ? "Hệ thống đã chặn mở đường dẫn do địa chỉ đích không hợp lệ hoặc nội bộ. Không nên bấm mở hoặc chuyển tiền khi chưa xác minh."
          : "Hệ thống ghi nhận dấu hiệu cần thận trọng trong nội dung bài kêu gọi. Hãy xác minh trực tiếp trước khi chuyển tiền."
        : sanitizeCardText(report.summaryVi || trustLabel, 220)

  const checkedAtDisplay = formatCheckedAtVi(input.checkedAtIso ?? report.checkedAt)
  const dosafeStatusText = summarizeCommunityAlertStatus(report)
  const neutralFallback = downgradedToNeutral ? neutralGuidance : (verdict.reasonsVi[0] ?? verdict.guidanceVi)
  const findings = extractTopFindings(report, verdictTone, linkContext, neutralFallback)

  const pillars: VerificationCardPillarStat[] = SCREENING_PILLARS.map((pillarKey) => {
    const p = report.pillars[pillarKey]
    return {
      pillar: pillarKey,
      label: CARD_PILLAR_SHORT_LABELS_VI[pillarKey],
      score: p && Number.isFinite(p.score) ? Math.max(0, Math.min(100, Math.round(p.score))) : 0,
      checked: Boolean(p?.checked),
      level: p?.level ?? "low",
    }
  })

  return {
    score,
    riskLevel,
    verdictTone,
    riskBadgeLabel,
    trustLabel,
    summary,
    subjectLabel,
    maskedPhone,
    maskedAccount,
    bankName,
    sourceLabel,
    checkedAtDisplay,
    dosafeStatusText,
    linkContext,
    completenessScore,
    findings,
    pillars,
    isDemo: Boolean(input.isDemo),
    footerLine1: VERIFICATION_NON_CUSTODY_FOOTER_LINE_1,
    footerLine2: VERIFICATION_NON_CUSTODY_FOOTER_LINE_2,
    footerText: VERIFICATION_NON_CUSTODY_FOOTER,
  }
}

// ---------------------------------------------------------------------------
// Text Wrapping for Vector SVG
// ---------------------------------------------------------------------------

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
      const chars = Array.from(word)
      lines.push(`${chars.slice(0, Math.max(1, maxCharsPerLine - 1)).join("")}…`)
      current = ""
    }

    if (lines.length === maxLines) {
      const last = lines[maxLines - 1]!
      if (!last.endsWith("…")) {
        const chars = Array.from(last)
        lines[maxLines - 1] = `${chars
          .slice(0, Math.max(1, maxCharsPerLine - 1))
          .join("")
          .trimEnd()}…`
      }
      return lines
    }
  }

  if (current) {
    if (lines.length < maxLines) {
      const chars = Array.from(current)
      lines.push(
        chars.length <= maxCharsPerLine
          ? current
          : `${chars
              .slice(0, Math.max(1, maxCharsPerLine - 1))
              .join("")
              .trimEnd()}…`
      )
    } else {
      const last = lines[maxLines - 1]!
      const chars = Array.from(last.replace(/…$/, ""))
      lines[maxLines - 1] = `${chars
        .slice(0, Math.max(1, maxCharsPerLine - 1))
        .join("")
        .trimEnd()}…`
    }
  }

  return lines
}

function buildEntitySummaryItems(model: VerificationCardModel): string[] {
  const items: string[] = []
  if (model.maskedPhone) {
    items.push(`SĐT: ${model.maskedPhone}`)
  }
  if (model.maskedAccount) {
    items.push(`STK: ${model.maskedAccount}${model.bankName ? ` (${model.bankName})` : ""}`)
  } else if (model.bankName) {
    items.push(`Ngân hàng: ${model.bankName}`)
  }
  if (items.length === 0) {
    items.push(model.sourceLabel)
  }
  return items
}

interface CardMetaPill {
  readonly text: string
  readonly fg: string
  readonly bg: string
}

function buildV101ContextPills(model: VerificationCardModel): CardMetaPill[] {
  const pills: CardMetaPill[] = []

  if (model.linkContext) {
    const rawPill = model.linkContext.maskedDomain
      ? `${model.linkContext.platformLabelVi} · ${model.linkContext.maskedDomain}`
      : model.linkContext.platformLabelVi
    const text = Array.from(rawPill).length > 42 ? `${Array.from(rawPill).slice(0, 41).join("")}…` : rawPill

    const isBlockedOrRiskyLink =
      model.linkContext.fetchStatus === "blocked" || model.linkContext.isShortener || !model.linkContext.isHttps
    const pillColors =
      model.linkContext.fetchStatus === "blocked"
        ? { fg: DARK_PALETTE.danger, bg: DARK_PALETTE.dangerSoft }
        : isBlockedOrRiskyLink
          ? { fg: DARK_PALETTE.warning, bg: DARK_PALETTE.warningSoft }
          : model.linkContext.platform === "give" && model.verdictTone === "safe"
            ? { fg: DARK_PALETTE.primary, bg: DARK_PALETTE.primarySoft }
            : { fg: DARK_PALETTE.text, bg: DARK_PALETTE.surfaceRaised }

    pills.push({ text, ...pillColors })
  }

  if (model.completenessScore !== null) {
    const text = `Đủ thông tin: ${model.completenessScore}%`
    const pillColors =
      model.verdictTone === "neutral"
        ? { fg: DARK_PALETTE.muted, bg: DARK_PALETTE.surfaceRaised }
        : model.completenessScore < 50
          ? { fg: DARK_PALETTE.warning, bg: DARK_PALETTE.warningSoft }
          : model.verdictTone === "safe" && model.completenessScore >= 70
            ? { fg: DARK_PALETTE.primary, bg: DARK_PALETTE.primarySoft }
            : { fg: DARK_PALETTE.text, bg: DARK_PALETTE.surfaceRaised }

    pills.push({ text, ...pillColors })
  }

  return pills
}

// ---------------------------------------------------------------------------
// Self-Contained Vector SVG Renderer
// ---------------------------------------------------------------------------

/**
 * Generates a crisp, self-contained, XSS-safe vector SVG verification card
 * (`1080×1080` square or `1080×1920` story) with zero external network assets.
 */
export function renderVerificationCardSvg(
  model: VerificationCardModel,
  format: VerificationCardFormatId = "square_1x1"
): string {
  const spec = VERIFICATION_CARD_FORMATS[format] ?? VERIFICATION_CARD_FORMATS.square_1x1
  const isStory = spec.id === "story_9x16"
  const tone = resolveCardVerdictTone(model.verdictTone, model.riskLevel)
  const padX = 64
  const contentW = spec.width - padX * 2

  const subjectLines = wrapSvgLines(model.subjectLabel, isStory ? 38 : 44, isStory ? 2 : 1)
  const trustLines = wrapSvgLines(model.trustLabel, isStory ? 25 : 27, 2)
  const entityLine = buildEntitySummaryItems(model).join("  ·  ")
  const entityLines = wrapSvgLines(entityLine, isStory ? 54 : 58, 1)
  const contextPills = buildV101ContextPills(model)
  const hasContextPills = contextPills.length > 0

  const maxFindings = isStory ? 4 : 3
  const visibleFindings = model.findings.slice(0, maxFindings)

  const contextDescParts: string[] = []
  if (model.linkContext) {
    contextDescParts.push(
      model.linkContext.maskedDomain
        ? `${model.linkContext.platformLabelVi} (${model.linkContext.maskedDomain})`
        : model.linkContext.platformLabelVi
    )
  }
  if (model.completenessScore !== null) {
    contextDescParts.push(`Đủ thông tin ${model.completenessScore}%`)
  }
  const contextDescSuffix = contextDescParts.length > 0 ? ` ${contextDescParts.join(" · ")}.` : ""

  const ariaLabel = `Thẻ kết quả kiểm tra an toàn Give.vn: ${model.riskBadgeLabel}, chỉ số rủi ro ${model.score}/100`
  const descText = `${model.subjectLabel}. ${model.riskBadgeLabel} (${model.score}/100).${contextDescSuffix} ${entityLine}. ${model.footerText}`

  const parts: string[] = []
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${spec.width} ${spec.height}" width="${spec.width}" height="${spec.height}" role="img" aria-label="${escapeSvgXml(ariaLabel)}">`
  )
  parts.push(`<title>${escapeSvgXml(`Give.vn · ${model.riskBadgeLabel} (${model.score}/100)`)}</title>`)
  parts.push(`<desc>${escapeSvgXml(descText)}</desc>`)

  // Canvas Background & Top Risk Accent Bar
  parts.push(`<rect x="0" y="0" width="${spec.width}" height="${spec.height}" fill="${DARK_PALETTE.bg}" />`)
  parts.push(`<rect x="0" y="0" width="${spec.width}" height="14" fill="${tone.bar}" />`)

  // Brand Header Row
  const headerY = isStory ? 60 : 38
  parts.push(`<rect x="${padX}" y="${headerY}" width="44" height="44" rx="6" fill="${DARK_PALETTE.primary}" />`)
  parts.push(
    `<text x="${padX + 22}" y="${headerY + 31}" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="26" font-weight="700" fill="${DARK_PALETTE.primaryFg}">G</text>`
  )
  parts.push(
    `<text x="${padX + 58}" y="${headerY + 29}" font-family='${SVG_SANS_FONT}' font-size="24" font-weight="700" fill="${DARK_PALETTE.text}">Give.vn · Kiểm tra an toàn thiện nguyện</text>`
  )

  const privacyBadgeText = model.isDemo ? "HỒ SƠ GIẢ LẬP · NĐ 13" : "ẨN DANH NĐ 13"
  const privacyBadgeW = model.isDemo ? 260 : 196
  const privacyBadgeX = spec.width - padX - privacyBadgeW
  parts.push(
    `<rect x="${privacyBadgeX}" y="${headerY + 4}" width="${privacyBadgeW}" height="36" rx="6" fill="${DARK_PALETTE.primarySoft}" />`
  )
  parts.push(
    `<text x="${privacyBadgeX + privacyBadgeW / 2}" y="${headerY + 28}" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="16" font-weight="700" fill="${DARK_PALETTE.primary}">${escapeSvgXml(privacyBadgeText)}</text>`
  )

  // Main Verdict & Trust Score Card
  const verdictY = isStory ? 142 : 102
  const verdictH = isStory ? 344 : 260
  parts.push(
    `<rect x="${padX}" y="${verdictY}" width="${contentW}" height="${verdictH}" rx="8" fill="${DARK_PALETTE.surface}" stroke="${DARK_PALETTE.border}" stroke-width="2" />`
  )

  const vPadX = padX + 36
  const vInnerW = contentW - 72
  const badgeW = Math.min(480, Math.max(210, Array.from(model.riskBadgeLabel).length * 14 + 48))
  parts.push(`<rect x="${vPadX}" y="${verdictY + 28}" width="${badgeW}" height="44" rx="6" fill="${tone.bg}" />`)
  parts.push(
    `<text x="${vPadX + 22}" y="${verdictY + 57}" font-family='${SVG_SANS_FONT}' font-size="21" font-weight="700" fill="${tone.fg}">${escapeSvgXml(model.riskBadgeLabel)}</text>`
  )

  // Trust headline left
  trustLines.forEach((line, idx) => {
    parts.push(
      `<text x="${vPadX}" y="${verdictY + (isStory ? 124 : 110) + idx * (isStory ? 44 : 36)}" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 34 : 29}" font-weight="700" fill="${DARK_PALETTE.text}">${escapeSvgXml(line)}</text>`
    )
  })

  // Meta timestamp & source left
  const metaY = verdictY + (isStory ? 236 : 190)
  parts.push(
    `<text x="${vPadX}" y="${metaY}" font-family='${SVG_SANS_FONT}' font-size="19" font-weight="500" fill="${DARK_PALETTE.muted}">${escapeSvgXml(`${model.sourceLabel} · ${model.checkedAtDisplay}`)}</text>`
  )

  // Big Score top-right
  const scoreRightX = vPadX + vInnerW
  parts.push(
    `<text x="${scoreRightX}" y="${verdictY + 50}" text-anchor="end" font-family='${SVG_SANS_FONT}' font-size="20" font-weight="600" fill="${DARK_PALETTE.muted}">Chỉ số rủi ro</text>`
  )
  parts.push(
    `<text x="${scoreRightX}" y="${verdictY + (isStory ? 142 : 124)}" text-anchor="end" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 84 : 72}" font-weight="700" font-variant-numeric="tabular-nums" fill="${tone.fg}">${escapeSvgXml(`${model.score}/100`)}</text>`
  )

  // Score Progress Bar
  const barY = verdictY + verdictH - (isStory ? 54 : 40)
  const barH = 16
  parts.push(
    `<rect x="${vPadX}" y="${barY}" width="${vInnerW}" height="${barH}" rx="6" fill="${DARK_PALETTE.border}" />`
  )
  const fillW = Math.round((vInnerW * model.score) / 100)
  if (fillW > 0) {
    parts.push(
      `<rect x="${vPadX}" y="${barY}" width="${Math.max(16, fillW)}" height="${barH}" rx="6" fill="${tone.bar}" />`
    )
  }

  // Subject Summary Card (Decree 13 Masked + v101 Platform/Domain & Completeness Pills)
  const subjectY = verdictY + verdictH + (isStory ? 28 : 18)
  const subjectH = isStory ? (hasContextPills ? 276 : 228) : hasContextPills ? 204 : 166
  parts.push(
    `<rect x="${padX}" y="${subjectY}" width="${contentW}" height="${subjectH}" rx="8" fill="${DARK_PALETTE.surface}" stroke="${DARK_PALETTE.border}" stroke-width="2" />`
  )
  parts.push(
    `<text x="${vPadX}" y="${subjectY + 36}" font-family='${SVG_SANS_FONT}' font-size="17" font-weight="700" fill="${DARK_PALETTE.primary}">ĐỐI TƯỢNG ĐỐI CHIẾU (ĐÃ CHE THEO NGHỊ ĐỊNH 13)</text>`
  )

  let pillCursorX = vPadX
  const pillY = subjectY + (isStory ? 52 : 48)
  const pillH = isStory ? 38 : 34
  if (hasContextPills) {
    for (const pill of contextPills) {
      const estW = Math.min(
        vInnerW - (pillCursorX - vPadX),
        Math.max(160, Math.round(Array.from(pill.text).length * 10.6 + 34))
      )
      if (estW < 120) break
      parts.push(`<rect x="${pillCursorX}" y="${pillY}" width="${estW}" height="${pillH}" rx="6" fill="${pill.bg}" />`)
      parts.push(
        `<text x="${pillCursorX + 16}" y="${pillY + (isStory ? 25 : 23)}" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 18 : 17}" font-weight="600" fill="${pill.fg}">${escapeSvgXml(pill.text)}</text>`
      )
      pillCursorX += estW + 14
    }
  }

  const subjectTextStartY = hasContextPills ? subjectY + (isStory ? 128 : 118) : subjectY + (isStory ? 80 : 76)
  subjectLines.forEach((line, idx) => {
    parts.push(
      `<text x="${vPadX}" y="${subjectTextStartY + idx * 38}" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 30 : 26}" font-weight="700" fill="${DARK_PALETTE.text}">${escapeSvgXml(line)}</text>`
    )
  })

  const entityY = hasContextPills ? subjectY + (isStory ? 210 : 154) : subjectY + (isStory ? 162 : 114)
  parts.push(
    `<text x="${vPadX}" y="${entityY}" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 22 : 21}" font-weight="600" font-variant-numeric="tabular-nums" fill="${DARK_PALETTE.text}">${escapeSvgXml(entityLines[0] ?? "")}</text>`
  )
  parts.push(
    `<text x="${vPadX}" y="${entityY + (isStory ? 36 : 30)}" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 19 : 18}" font-weight="500" fill="${DARK_PALETTE.muted}">${escapeSvgXml(model.dosafeStatusText)}</text>`
  )

  // Story 9:16 4-Pillar Mini Scorecard
  let findingsY = subjectY + subjectH + (isStory ? 28 : 18)
  if (isStory) {
    const pillarsH = 178
    parts.push(
      `<rect x="${padX}" y="${findingsY}" width="${contentW}" height="${pillarsH}" rx="8" fill="${DARK_PALETTE.surface}" stroke="${DARK_PALETTE.border}" stroke-width="2" />`
    )
    parts.push(
      `<text x="${vPadX}" y="${findingsY + 38}" font-family='${SVG_SANS_FONT}' font-size="17" font-weight="700" fill="${DARK_PALETTE.primary}">MỨC RỦI RO THEO TỪNG TIÊU CHÍ</text>`
    )
    const gap = 16
    const tileW = Math.floor((vInnerW - gap * 3) / 4)
    const tileY = findingsY + 58
    model.pillars.forEach((p, idx) => {
      const tx = vPadX + idx * (tileW + gap)
      const pTone = resolveRiskTone(p.level)
      const pillarScoreColor =
        !p.checked || (model.verdictTone !== "safe" && p.level === "low") ? DARK_PALETTE.muted : pTone.fg
      parts.push(
        `<rect x="${tx}" y="${tileY}" width="${tileW}" height="94" rx="6" fill="${DARK_PALETTE.surfaceRaised}" />`
      )
      parts.push(
        `<text x="${tx + 16}" y="${tileY + 32}" font-family='${SVG_SANS_FONT}' font-size="17" font-weight="500" fill="${DARK_PALETTE.muted}">${escapeSvgXml(p.label)}</text>`
      )
      parts.push(
        `<text x="${tx + 16}" y="${tileY + 72}" font-family='${SVG_SANS_FONT}' font-size="28" font-weight="700" font-variant-numeric="tabular-nums" fill="${pillarScoreColor}">${escapeSvgXml(p.checked ? `${p.score}/100` : "—")}</text>`
      )
    })
    findingsY += pillarsH + 28
  }

  // Findings Panel
  const footerH = isStory ? 136 : 104
  const footerY = spec.height - footerH
  const findingsH = footerY - findingsY - (isStory ? 28 : 18)

  parts.push(
    `<rect x="${padX}" y="${findingsY}" width="${contentW}" height="${findingsH}" rx="8" fill="${DARK_PALETTE.surface}" stroke="${DARK_PALETTE.border}" stroke-width="2" />`
  )
  parts.push(
    `<text x="${vPadX}" y="${findingsY + 38}" font-family='${SVG_SANS_FONT}' font-size="17" font-weight="700" fill="${DARK_PALETTE.primary}">TÓM TẮT TÍN HIỆU NỔI BẬT</text>`
  )

  let fy = findingsY + (isStory ? 82 : 70)
  const findingLineStep = isStory ? 34 : 28
  const findingGap = isStory ? 24 : 14
  const findingMaxLines = isStory ? 3 : 2
  const findingMaxChars = isStory ? 52 : 56

  for (const finding of visibleFindings) {
    if (fy + findingLineStep > findingsY + findingsH - 18) break
    const lines = wrapSvgLines(finding.text, findingMaxChars, findingMaxLines)
    const dotColor = resolveFindingDotColor(finding.severity)
    parts.push(`<circle cx="${vPadX + 8}" cy="${fy - 7}" r="6" fill="${dotColor}" />`)
    lines.forEach((line, idx) => {
      parts.push(
        `<text x="${vPadX + 28}" y="${fy + idx * findingLineStep}" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 24 : 21}" font-weight="500" fill="${DARK_PALETTE.text}">${escapeSvgXml(line)}</text>`
      )
    })
    fy += lines.length * findingLineStep + findingGap
  }

  // Mandatory Non-Custody Legal Footer
  parts.push(
    `<line x1="${padX}" y1="${footerY}" x2="${spec.width - padX}" y2="${footerY}" stroke="${DARK_PALETTE.border}" stroke-width="2" />`
  )
  parts.push(
    `<text x="${spec.width / 2}" y="${footerY + (isStory ? 50 : 38)}" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 20 : 18}" font-weight="600" fill="${DARK_PALETTE.text}">${escapeSvgXml(model.footerLine1)}</text>`
  )
  parts.push(
    `<text x="${spec.width / 2}" y="${footerY + (isStory ? 88 : 72)}" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="${isStory ? 19 : 18}" font-weight="600" fill="${DARK_PALETTE.primary}">${escapeSvgXml(model.footerLine2)}</text>`
  )

  parts.push("</svg>")
  return parts.join("\n")
}

// ---------------------------------------------------------------------------
// Canvas 2D PNG Renderer (1080px, Zero Network Fetches)
// ---------------------------------------------------------------------------

function fillRoundedRectCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2
): void {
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

/**
 * Draws the Decree 13 verification card onto an `HTMLCanvasElement` at crisp
 * 1080px export resolution (`1080×1080` or `1080×1920`).
 */
export function renderVerificationCardToCanvas(
  canvas: HTMLCanvasElement,
  model: VerificationCardModel,
  format: VerificationCardFormatId = "square_1x1"
): void {
  const spec = VERIFICATION_CARD_FORMATS[format] ?? VERIFICATION_CARD_FORMATS.square_1x1
  canvas.width = spec.width
  canvas.height = spec.height
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const sansFont = resolveCanvasSansFont()
  const isStory = spec.id === "story_9x16"
  const tone = resolveCardVerdictTone(model.verdictTone, model.riskLevel)
  const padX = 64
  const contentW = spec.width - padX * 2
  const vPadX = padX + 36
  const vInnerW = contentW - 72
  const contextPills = buildV101ContextPills(model)
  const hasContextPills = contextPills.length > 0

  // Background + Top Risk Bar
  ctx.fillStyle = DARK_PALETTE.bg
  ctx.fillRect(0, 0, spec.width, spec.height)
  ctx.fillStyle = tone.bar
  ctx.fillRect(0, 0, spec.width, 14)

  // Brand Header
  const headerY = isStory ? 60 : 38
  fillRoundedRectCanvas(ctx, padX, headerY, 44, 44, 6, DARK_PALETTE.primary)
  ctx.fillStyle = DARK_PALETTE.primaryFg
  ctx.font = `700 26px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", padX + 22, headerY + 23)

  ctx.textAlign = "left"
  ctx.fillStyle = DARK_PALETTE.text
  ctx.font = `700 24px ${sansFont}`
  ctx.fillText("Give.vn · Kiểm tra an toàn thiện nguyện", padX + 58, headerY + 23)

  const privacyBadgeText = model.isDemo ? "HỒ SƠ GIẢ LẬP · NĐ 13" : "ẨN DANH NĐ 13"
  ctx.font = `700 16px ${sansFont}`
  const privacyBadgeW = Math.ceil(ctx.measureText(privacyBadgeText).width + 32)
  const privacyBadgeX = spec.width - padX - privacyBadgeW
  fillRoundedRectCanvas(ctx, privacyBadgeX, headerY + 4, privacyBadgeW, 36, 6, DARK_PALETTE.primarySoft)
  ctx.textAlign = "center"
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText(privacyBadgeText, privacyBadgeX + privacyBadgeW / 2, headerY + 23)

  // Verdict Card
  const verdictY = isStory ? 142 : 102
  const verdictH = isStory ? 344 : 260
  fillRoundedRectCanvas(ctx, padX, verdictY, contentW, verdictH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)

  ctx.textAlign = "left"
  ctx.font = `700 21px ${sansFont}`
  const riskBadgeW = Math.min(500, Math.ceil(ctx.measureText(model.riskBadgeLabel).width + 44))
  fillRoundedRectCanvas(ctx, vPadX, verdictY + 28, riskBadgeW, 44, 6, tone.bg)
  ctx.fillStyle = tone.fg
  ctx.textBaseline = "middle"
  ctx.fillText(model.riskBadgeLabel, vPadX + 22, verdictY + 51)

  // Score Right
  const scoreRightX = vPadX + vInnerW
  ctx.textAlign = "right"
  ctx.textBaseline = "top"
  ctx.font = `600 20px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.muted
  ctx.fillText("Chỉ số rủi ro", scoreRightX, verdictY + 30)

  ctx.font = `700 ${isStory ? 84 : 72}px ${sansFont}`
  ctx.fillStyle = tone.fg
  ctx.fillText(`${model.score}/100`, scoreRightX, verdictY + (isStory ? 66 : 58))

  // Trust Headline Left
  ctx.textAlign = "left"
  ctx.font = `700 ${isStory ? 34 : 29}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  const trustLines = wrapCanvasLines(ctx, model.trustLabel, vInnerW - (isStory ? 340 : 290), 2)
  trustLines.forEach((line, idx) => {
    ctx.fillText(line, vPadX, verdictY + (isStory ? 96 : 86) + idx * (isStory ? 44 : 36))
  })

  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.muted
  const metaText = wrapCanvasLines(ctx, `${model.sourceLabel} · ${model.checkedAtDisplay}`, vInnerW, 1)[0] ?? ""
  ctx.fillText(metaText, vPadX, verdictY + (isStory ? 216 : 172))

  // Score Progress Bar
  const barY = verdictY + verdictH - (isStory ? 54 : 40)
  const barH = 16
  fillRoundedRectCanvas(ctx, vPadX, barY, vInnerW, barH, 6, DARK_PALETTE.border)
  const fillW = Math.round((vInnerW * model.score) / 100)
  if (fillW > 0) {
    fillRoundedRectCanvas(ctx, vPadX, barY, Math.max(16, fillW), barH, 6, tone.bar)
  }

  // Subject Summary Card
  const subjectY = verdictY + verdictH + (isStory ? 28 : 18)
  const subjectH = isStory ? (hasContextPills ? 276 : 228) : hasContextPills ? 204 : 166
  fillRoundedRectCanvas(ctx, padX, subjectY, contentW, subjectH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)

  ctx.font = `700 17px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText("ĐỐI TƯỢNG ĐỐI CHIẾU (ĐÃ CHE THEO NGHỊ ĐỊNH 13)", vPadX, subjectY + 20)

  if (hasContextPills) {
    let pillCursorX = vPadX
    const pillY = subjectY + (isStory ? 52 : 48)
    const pillH = isStory ? 38 : 34
    ctx.font = `600 ${isStory ? 18 : 17}px ${sansFont}`
    for (const pill of contextPills) {
      const remaining = vInnerW - (pillCursorX - vPadX)
      if (remaining < 120) break
      const measuredW = Math.ceil(ctx.measureText(pill.text).width + 32)
      const pillW = Math.min(remaining, Math.max(140, measuredW))
      fillRoundedRectCanvas(ctx, pillCursorX, pillY, pillW, pillH, 6, pill.bg)
      ctx.fillStyle = pill.fg
      ctx.textBaseline = "middle"
      const fittedPillText = wrapCanvasLines(ctx, pill.text, pillW - 24, 1)[0] ?? pill.text
      ctx.fillText(fittedPillText, pillCursorX + 16, pillY + pillH / 2 + 1)
      pillCursorX += pillW + 14
    }
    ctx.textBaseline = "top"
  }

  ctx.font = `700 ${isStory ? 30 : 26}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  const subjectLines = wrapCanvasLines(ctx, model.subjectLabel, vInnerW, isStory ? 2 : 1)
  const subjectTextTopY = hasContextPills ? subjectY + (isStory ? 102 : 94) : subjectY + (isStory ? 54 : 52)
  subjectLines.forEach((line, idx) => {
    ctx.fillText(line, vPadX, subjectTextTopY + idx * 38)
  })

  const entityLine = buildEntitySummaryItems(model).join("  ·  ")
  ctx.font = `600 ${isStory ? 22 : 21}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  const wrappedEntity = wrapCanvasLines(ctx, entityLine, vInnerW, 1)[0] ?? ""
  const entityY = hasContextPills ? subjectY + (isStory ? 188 : 134) : subjectY + (isStory ? 140 : 94)
  ctx.fillText(wrappedEntity, vPadX, entityY)

  ctx.font = `500 ${isStory ? 19 : 18}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.muted
  const wrappedStatus = wrapCanvasLines(ctx, model.dosafeStatusText, vInnerW, 1)[0] ?? ""
  ctx.fillText(wrappedStatus, vPadX, entityY + (isStory ? 36 : 30))

  // Story 9:16 4-Pillar Mini Scorecard
  let findingsY = subjectY + subjectH + (isStory ? 28 : 18)
  if (isStory) {
    const pillarsH = 178
    fillRoundedRectCanvas(ctx, padX, findingsY, contentW, pillarsH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)
    ctx.font = `700 17px ${sansFont}`
    ctx.fillStyle = DARK_PALETTE.primary
    ctx.fillText("MỨC RỦI RO THEO TỪNG TIÊU CHÍ", vPadX, findingsY + 22)

    const gap = 16
    const tileW = Math.floor((vInnerW - gap * 3) / 4)
    const tileY = findingsY + 58
    model.pillars.forEach((p, idx) => {
      const tx = vPadX + idx * (tileW + gap)
      const pTone = resolveRiskTone(p.level)
      const pillarScoreColor =
        !p.checked || (model.verdictTone !== "safe" && p.level === "low") ? DARK_PALETTE.muted : pTone.fg
      fillRoundedRectCanvas(ctx, tx, tileY, tileW, 94, 6, DARK_PALETTE.surfaceRaised)
      ctx.font = `500 17px ${sansFont}`
      ctx.fillStyle = DARK_PALETTE.muted
      ctx.fillText(p.label, tx + 16, tileY + 16)
      ctx.font = `700 28px ${sansFont}`
      ctx.fillStyle = pillarScoreColor
      ctx.fillText(p.checked ? `${p.score}/100` : "—", tx + 16, tileY + 48)
    })
    findingsY += pillarsH + 28
  }

  // Findings Panel
  const footerH = isStory ? 136 : 104
  const footerY = spec.height - footerH
  const findingsH = footerY - findingsY - (isStory ? 28 : 18)
  fillRoundedRectCanvas(ctx, padX, findingsY, contentW, findingsH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)

  ctx.font = `700 17px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText("TÓM TẮT TÍN HIỆU NỔI BẬT", vPadX, findingsY + 22)

  let fy = findingsY + (isStory ? 64 : 54)
  const lineStep = isStory ? 34 : 28
  const findingGap = isStory ? 24 : 14
  const maxLines = isStory ? 3 : 2
  const maxFindings = isStory ? 4 : 3

  ctx.font = `500 ${isStory ? 24 : 21}px ${sansFont}`
  for (const finding of model.findings.slice(0, maxFindings)) {
    if (fy + lineStep > findingsY + findingsH - 18) break
    const lines = wrapCanvasLines(ctx, finding.text, vInnerW - 28, maxLines)
    ctx.beginPath()
    ctx.arc(vPadX + 8, fy + (isStory ? 14 : 12), 6, 0, Math.PI * 2)
    ctx.fillStyle = resolveFindingDotColor(finding.severity)
    ctx.fill()

    ctx.fillStyle = DARK_PALETTE.text
    lines.forEach((line, idx) => {
      ctx.fillText(line, vPadX + 28, fy + idx * lineStep)
    })
    fy += lines.length * lineStep + findingGap
  }

  // Mandatory Non-Custody Legal Footer
  ctx.strokeStyle = DARK_PALETTE.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerY)
  ctx.lineTo(spec.width - padX, footerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 ${isStory ? 20 : 18}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  ctx.fillText(model.footerLine1, spec.width / 2, footerY + (isStory ? 32 : 22))

  ctx.font = `600 ${isStory ? 19 : 18}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText(model.footerLine2, spec.width / 2, footerY + (isStory ? 68 : 54))
  ctx.textAlign = "left"
}

/**
 * Renders the verification card onto an offscreen 1080px HTML5 Canvas and
 * resolves to a PNG `Blob` purely inside the browser.
 */
export async function renderVerificationCardPngBlob(
  model: VerificationCardModel,
  format: VerificationCardFormatId = "square_1x1"
): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Canvas PNG rendering requires a browser DOM.")
  }

  if ("fonts" in document && document.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {
      // Fall back to system sans-serif if FontFaceSet rejects.
    }
  }

  const canvas = document.createElement("canvas")
  renderVerificationCardToCanvas(canvas, model, format)

  return new Promise<Blob>((resolve, reject) => {
    if (typeof canvas.toBlob !== "function") {
      reject(new Error("Trình duyệt không hỗ trợ xuất ảnh PNG từ Canvas."))
      return
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Không thể tạo tệp ảnh PNG. Vui lòng thử lại."))
        return
      }
      resolve(blob)
    }, "image/png")
  })
}

// ---------------------------------------------------------------------------
// Decree 13 Masked Zalo & Facebook Share Caption Builder
// ---------------------------------------------------------------------------

export interface VerificationShareCaptions {
  readonly zalo: string
  readonly facebook: string
}

/**
 * Builds crisp, Decree 13 PII-masked plain-Vietnamese share captions for Zalo
 * and Facebook, including v101 platform/masked-domain context, completeness %,
 * `https://give.vn/kiem-tra`, and Give's mandatory non-custody disclaimer.
 */
export function buildVerificationShareCaptions(model: VerificationCardModel): VerificationShareCaptions {
  const subject = sanitizeCaptionLine(model.subjectLabel)
  const riskLine = `${model.riskBadgeLabel} · Chỉ số rủi ro: ${model.score}/100`
  const completenessSuffix =
    model.completenessScore !== null ? ` · Độ đầy đủ thông tin: ${model.completenessScore}%` : ""
  const trustLine = sanitizeCaptionLine(model.trustLabel)
  const statusLine = sanitizeCaptionLine(model.dosafeStatusText)
  const linkLine = model.linkContext
    ? model.linkContext.maskedDomain
      ? `${sanitizeCaptionLine(model.linkContext.platformLabelVi)} (${sanitizeCaptionLine(model.linkContext.maskedDomain)})`
      : sanitizeCaptionLine(model.linkContext.platformLabelVi)
    : null

  const entityParts: string[] = []
  if (model.maskedPhone) entityParts.push(`SĐT: ${model.maskedPhone}`)
  if (model.maskedAccount) {
    entityParts.push(`STK: ${model.maskedAccount}${model.bankName ? ` (${sanitizeCaptionLine(model.bankName)})` : ""}`)
  }

  const topBullets = model.findings.slice(0, 3).map((item) => `• ${sanitizeCaptionLine(item.text)}`)
  const demoNotice = model.isDemo ? "[HỒ SƠ MẪU GIẢ LẬP — MINH HỌA]\n" : ""

  const zaloLines = [
    `${demoNotice}[Give.vn · Kiểm tra an toàn thiện nguyện]`,
    ...(linkLine ? [`Nguồn kiểm tra: ${linkLine}`] : []),
    `Đối tượng: ${subject}`,
    ...(entityParts.length > 0 ? [entityParts.join(" | ")] : []),
    `Kết quả: ${riskLine}${completenessSuffix}`,
    trustLine,
    statusLine,
    ...topBullets.slice(0, 2),
    `Lưu ý: ${VERIFICATION_NON_CUSTODY_FOOTER}`,
    `Tự kiểm tra miễn phí trước khi ủng hộ: ${GIVE_CHECKER_SHORT_URL}`,
  ]

  const facebookLines = [
    ...(model.isDemo ? ["[HỒ SƠ MẪU GIẢ LẬP — MINH HỌA]", ""] : []),
    `KẾT QUẢ KIỂM TRA AN TOÀN THIỆN NGUYỆN (GIVE.VN)`,
    ...(linkLine ? [`Nền tảng & tên miền đã kiểm tra: ${linkLine}`] : []),
    `Đối tượng đối chiếu: ${subject}`,
    ...(entityParts.length > 0 ? [`Thông tin định danh (đã che theo Nghị định 13): ${entityParts.join(" · ")}`] : []),
    `Mức độ đánh giá: ${riskLine} — ${trustLine}`,
    ...(model.completenessScore !== null ? [`Độ đầy đủ thông tin: ${model.completenessScore}%`] : []),
    `Trạng thái đối chiếu: ${statusLine}`,
    "",
    "Tín hiệu nổi bật:",
    ...topBullets,
    "",
    `Lưu ý minh bạch: ${VERIFICATION_NON_CUSTODY_FOOTER}`,
    `Kiểm tra nhanh link bài đăng, SĐT, tài khoản ngân hàng & ảnh bài kêu gọi miễn phí tại: ${GIVE_CHECKER_SHORT_URL}`,
  ]

  return {
    zalo: zaloLines.join("\n"),
    facebook: facebookLines.join("\n"),
  }
}
