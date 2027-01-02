/**
 * Pure client-safe types, URL/slug extraction, bank options, and curated
 * Vietnamese FAQs for the Public Community AI & DOSafe Trust Checker
 * (`/kiem-tra`, DOS/Give#555).
 *
 * INVARIANT: Zero imports from `server-only`, `@/server/*`, `@/lib/supabase`,
 * `@/app/actions/*`, or `ai` so Client Components stay completely isolated from
 * server modules (`client-boundary.test.ts`).
 */

import {
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  readLaunchDraftSession,
  sanitizeLaunchDraftTitle,
  writeLaunchDraftSession,
} from "@/app/tao-chien-dich/launch-draft"
import { KIEM_TRA_FAQ_ITEMS, type KiemTraFaqItem } from "@/lib/ai-screening/checker-presets"
import type { ImageScanConfidence, ImageScanSourceKind } from "@/lib/ai-screening/image-scanner-types"
import {
  CANONICAL_GIVE_ORIGIN,
  classifyLinkTarget,
  MAX_LINK_URL_CHARS,
  sanitizeDeepLinkUrl,
  type LinkPlatform,
  type LinkTargetInfo,
} from "@/lib/ai-screening/link-target"
import {
  SCREENING_DISCLAIMER_VI,
  VN_BANK_BIN_TO_DOSAFE_CODE,
  type RiskLevel,
  type ScreeningDemoPreset,
  type ScreeningLinkFetchStatus,
  type ScreeningLinkInspectionSummary,
  type ScreeningPillar,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
import { BANKS } from "@/lib/banks"
import {
  detectTextPiiKinds,
  INVISIBLE_CHARS_RE,
  isLikelyVnIntlPhoneDigits,
  replaceBracketedVnMobiles,
} from "@/lib/pii-guard"

export type PublicAiCheckMode = "scan" | "campaign" | "manual"

export const IMAGE_SCAN_SOURCE_KIND_LABELS_VI: Record<ImageScanSourceKind, string> = {
  fundraising_post: "Bài kêu gọi quyên góp",
  transfer_receipt: "Biên nhận chuyển khoản",
  statement_screenshot: "Ảnh chụp sao kê ngân hàng",
  other: "Ảnh chứng từ / tài liệu khác",
}

export const IMAGE_SCAN_CONFIDENCE_LABELS_VI: Record<ImageScanConfidence, string> = {
  high: "Độ rõ ảnh: Cao",
  medium: "Độ rõ ảnh: Trung bình",
  low: "Độ rõ ảnh: Thấp",
}

export type PublicAiCheckField =
  | "campaignQuery"
  | "phone"
  | "bankBin"
  | "accountNumber"
  | "accountName"
  | "organizerName"
  | "socialUrl"
  | "campaignTitle"
  | "campaignStory"
  | "goalAmountVnd"

export interface PublicAiCheckCampaignSummary {
  slug: string
  title: string
  type: "give" | "back"
  status: string
  organizerName?: string
  organizerVerified?: boolean
  statementFreshness?: string
  /** Optional explicit payment-stop flag from `public_campaigns.payments_stopped_at`. */
  paymentsStopped?: boolean
}

export interface PublicAiCheckResult {
  ok: boolean
  status: "completed" | "demo" | "validation_error" | "not_found" | "rate_limited" | "error" | "ignored"
  message?: string
  fieldErrors?: Partial<Record<PublicAiCheckField, string>>
  retryAfterSeconds?: number
  remaining?: number
  limit?: number
  presetId?: ScreeningDemoPreset["id"]
  campaign?: PublicAiCheckCampaignSummary
  report?: ScreeningReport
  submittedAt: number
}

export type PublicAiCheckAction = (
  prevState: PublicAiCheckResult | null,
  formData: FormData
) => Promise<PublicAiCheckResult>

export interface SupportedBankOption {
  bin: string
  code: string
  shortName: string
  name: string
}

export const SUPPORTED_CHECKER_BANKS: readonly SupportedBankOption[] = BANKS.filter((bank) =>
  Object.hasOwn(VN_BANK_BIN_TO_DOSAFE_CODE, bank.bin)
).map((bank) => ({
  bin: bank.bin,
  code: VN_BANK_BIN_TO_DOSAFE_CODE[bank.bin],
  shortName: bank.shortName,
  name: bank.name,
}))

/** User-facing risk badge labels tailored for donors & citizens on `/kiem-tra`. */
export const CHECKER_RISK_BADGE_LABELS_VI: Record<RiskLevel, string> = {
  low: "Rủi ro thấp",
  medium: "Cần kiểm chứng thêm",
  high: "Rủi ro cao",
  critical: "Cảnh báo nghiêm trọng",
}

/** Pillar display titles on `/kiem-tra`. */
export const CHECKER_PILLAR_TITLES_VI: Record<ScreeningPillar, string> = {
  phone: "Số điện thoại",
  bank_account: "Tài khoản ngân hàng",
  organizer: "Người gây quỹ",
  campaign_content: "Nội dung chiến dịch",
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const GIVE_ALLOWED_HOSTS = new Set(["give.vn", "www.give.vn", "staging.give.vn", "dev.give.vn"])

/**
 * Safely extracts a Give campaign slug from a full Give URL, relative path, or
 * bare slug. Rejects non-Give hostnames so external social links are never
 * mistaken for Give campaign slugs.
 */
export function extractGiveCampaignSlug(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed || trimmed.length > 300) return null

  // Bare slug (e.g. "hoc-bong-vung-cao-2026")
  if (!trimmed.includes("/") && !trimmed.includes(":") && !trimmed.includes("?")) {
    const lower = trimmed.toLowerCase()
    return lower.length >= 2 && lower.length <= 120 && SLUG_PATTERN.test(lower) ? lower : null
  }

  let pathname: string
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      const host = parsed.hostname.toLowerCase()
      if (!GIVE_ALLOWED_HOSTS.has(host) && !host.endsWith(".give.vn")) {
        return null
      }
      pathname = parsed.pathname
    } catch {
      return null
    }
  } else {
    // Allow "give.vn/chien-dich/..." without scheme or "/chien-dich/..."
    const withoutQuery = trimmed.split(/[?#]/)[0] ?? ""
    if (/^(?:www\.)?give\.vn\//i.test(withoutQuery)) {
      pathname = withoutQuery.replace(/^(?:www\.)?give\.vn/i, "")
    } else if (/^\/?(?:chien-dich|campaigns)\//i.test(withoutQuery)) {
      pathname = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`
    } else {
      return null
    }
  }

  const segments = pathname
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean)

  if (segments.length < 2) return null
  const prefix = segments[0].toLowerCase()
  if (prefix !== "chien-dich" && prefix !== "campaigns") return null

  let candidate: string
  try {
    candidate = decodeURIComponent(segments[1]).trim().toLowerCase()
  } catch {
    return null
  }

  if (candidate.length < 2 || candidate.length > 120 || !SLUG_PATTERN.test(candidate)) {
    return null
  }
  return candidate
}

/** Formats a rate-limit cooldown duration in plain Vietnamese. */
export function formatRetryAfterVi(seconds: number): string {
  const safe = Math.max(1, Math.round(seconds))
  if (safe < 60) return `${safe} giây`
  const minutes = Math.ceil(safe / 60)
  return `${minutes} phút`
}

/**
 * Formats an AI screening disclaimer or breakdown display line in plain
 * Vietnamese for public/organizer UI, stripping internal vendor/banking jargon.
 */
export function formatPlainDisplayCopyVi(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? ""
  if (!trimmed) return ""
  return trimmed
    .replace(/dữ liệu đối chiếu DOSafe/gi, "dữ liệu cảnh báo an toàn")
    .replace(/(?<![\p{L}\p{N}_.-])DOSafe(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "hệ thống cảnh báo an toàn")
    .replace(/Ngân hàng NAPAS hợp lệ/gi, "Ngân hàng Việt Nam hợp lệ")
    .replace(/danh sách NAPAS chuẩn/gi, "danh sách ngân hàng Việt Nam chuẩn")
    .replace(/(?<![\p{L}\p{N}_.-])NAPAS(?![\p{L}\p{N}_-]|\.[a-z0-9])/giu, "ngân hàng Việt Nam")
    .replace(/\s*\((?:mã\s+)?BIN\s+\d+\)/gi, "")
    .replace(/Mã BIN ngân hàng/gi, "Mã ngân hàng")
    .replace(/(?<![\p{L}\p{N}_.-])BIN(?![\p{L}\p{N}_-]|\.[a-z0-9])/gu, "mã ngân hàng")
    .replace(
      /((?:sàng lọc|đối chiếu|kiểm tra|thẩm định|phân tích|quy trình|bộ lọc)\s+)4\s*lớp(?!\s*học)/giu,
      "$1nhiều bước"
    )
    .replace(/\s{2,}/g, " ")
    .trim()
}

/**
 * Formats an AI screening disclaimer in plain Vietnamese for public/organizer UI,
 * falling back to `SCREENING_DISCLAIMER_VI` and replacing internal vendor jargon.
 */
export function formatPlainDisclaimerVi(raw: string | undefined): string {
  const text = raw?.trim() || SCREENING_DISCLAIMER_VI
  return formatPlainDisplayCopyVi(text)
}

/* -------------------------------------------------------------------------- */
/* Smart 1-Box Input Auto-Detection (DOS/Give#1034 — UX Wave 2C)              */
/* -------------------------------------------------------------------------- */

export type SmartInputKind = "empty" | "give_campaign" | "url" | "phone" | "bank_account" | "text"

export interface SmartInputDetection {
  kind: SmartInputKind
  raw: string
  /** Normalized Give campaign slug when `kind === "give_campaign"`. */
  campaignSlug?: string
  /** Normalized `https://` or `http://` URL when `kind === "url"`. */
  normalizedUrl?: string
  /** Plain-Vietnamese label for the detected URL platform/site. */
  urlPlatformLabelVi?: string
  /** Classified platform & domain metadata when `kind === "url"` or `"give_campaign"`. */
  linkTarget?: LinkTargetInfo
  /** Normalized 10-digit VN mobile phone (`0XXXXXXXXX`) when `kind === "phone"`. */
  normalizedPhone?: string
  /** Masked phone preview for live echo (e.g. `090***45`). */
  maskedPhoneEcho?: string
  /** Compact bank account digits when `kind === "bank_account"`. */
  accountNumber?: string
  /** Masked account suffix for live echo (e.g. `…1234`). */
  maskedAccountEcho?: string
  /** Resolved 6-digit NAPAS bank BIN (from text or selected bank picker). */
  bankBin?: string
  /** Resolved bank short name (e.g. `ACB`, `Vietcombank`). */
  bankLabel?: string
  /**
   * True ONLY when a bare bank account number is entered (without a bank name
   * inside the text), so the UI reveals the Bank selector exclusively for bare
   * account numbers and never for links, phone numbers, or free text.
   */
  needsBankSelector: boolean
  /** Live Vietnamese echo shown below the smart box (e.g. `Đang kiểm tra: SĐT 090***45`). */
  echoVi: string
  /** Completed Vietnamese echo shown inside the verdict card (e.g. `Đã kiểm tra: SĐT 090***45`). */
  checkedEchoVi: string
}

export interface SmartLinkPillMeta {
  platform: LinkPlatform
  labelVi: string
  tone: "brand" | "info" | "warning" | "danger"
  hintVi?: string
}

export type UnreadableLinkFetchStatus = Extract<
  ScreeningLinkFetchStatus,
  "login_wall" | "blocked" | "timeout" | "error"
>

export interface LinkFallbackNotice {
  fetchStatus: UnreadableLinkFetchStatus
  platformLabelVi: string
  domainDisplay: string
  titleVi: string
  summaryVi: string
}

const GIVE_PATH_PREFIX_RE = /^(?:https?:\/\/)?(?:[\w-]+\.)?give\.vn\/(?:chien-dich|campaigns)\//i
const GIVE_RELATIVE_PATH_RE = /^\/?(?:chien-dich|campaigns)\//i
const EXPLICIT_PHONE_PREFIX_RE = /^(?:sđt|sdt|đt|dt|tel|phone)\s*[:.-]?\s*/i
const EXPLICIT_BANK_PREFIX_RE = /^(?:stk|số\s*tk|so\s*tk|số\s*tài\s*khoản|so\s*tai\s*khoan|tk)\s*[:.-]?\s*/i
const VN_MOBILE_LOCAL_RE = /^0[35789]\d{8}$/
const EXPLICIT_URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i
const BARE_HOST_WITH_PORT_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+:\d{1,5}(?:[/?#]|$)/i
const CURRENCY_OR_NUMERIC_TOKEN_RE = /^\d[\d.,]*(?:đ|₫|vn[dđ])?$/iu

const EXTRA_BANK_ALIASES: Readonly<Record<string, string>> = {
  vietcom: "970436",
  vietcombank: "970436",
  vcb: "970436",
  vietin: "970415",
  vietinbank: "970415",
  ctg: "970415",
  bidv: "970418",
  agri: "970405",
  agribank: "970405",
  techcom: "970407",
  techcombank: "970407",
  tcb: "970407",
  mb: "970422",
  mbbank: "970422",
  mbb: "970422",
  acb: "970416",
  vp: "970432",
  vpbank: "970432",
  tp: "970423",
  tpbank: "970423",
  sacom: "970403",
  sacombank: "970403",
  hd: "970437",
  hdbank: "970437",
  vib: "970441",
  shb: "970443",
  exim: "970431",
  eximbank: "970431",
  msb: "970426",
  ocb: "970448",
  sea: "970440",
  seabank: "970440",
  lp: "970449",
  lpbank: "970449",
  lienviet: "970449",
  bvbank: "970454",
  scb: "970429",
  saigonbank: "970400",
  baca: "970409",
  bacabank: "970409",
  pvcom: "970412",
  pvcombank: "970412",
  ncb: "970419",
  abbank: "970425",
  vieta: "970427",
  vietabank: "970427",
  nama: "970428",
  namabank: "970428",
  pg: "970430",
  pgbank: "970430",
  vietbank: "970433",
  baoviet: "970438",
  baovietbank: "970438",
  coopbank: "970446",
  kienlong: "970452",
  kienlongbank: "970452",
  cbbank: "970444",
  gpbank: "970408",
  vikki: "970406",
  donga: "970406",
  shinhan: "970424",
  shinhanbank: "970424",
  woori: "970457",
  publicbank: "970439",
  hongleong: "970442",
  standardchartered: "970410",
  hsbc: "458761",
  cimb: "422589",
  uob: "970458",
  kbank: "668888",
}

const BANK_LOOKUP_BY_KEY: ReadonlyMap<string, SupportedBankOption> = (() => {
  const map = new Map<string, SupportedBankOption>()
  const byBin = new Map(SUPPORTED_CHECKER_BANKS.map((bank) => [bank.bin, bank]))

  for (const bank of SUPPORTED_CHECKER_BANKS) {
    map.set(bank.code.toLowerCase(), bank)
    map.set(bank.shortName.toLowerCase().replace(/[^a-z0-9]/g, ""), bank)
  }
  for (const [alias, bin] of Object.entries(EXTRA_BANK_ALIASES)) {
    const bank = byBin.get(bin)
    if (bank) map.set(alias, bank)
  }
  return map
})()

function lookupSupportedBankByToken(rawToken: string): SupportedBankOption | null {
  const stripped = rawToken
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .replace(/^(?:ngan\s*hang|nh|stk|so\s*tk|tk)[:.-]*\s+/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")

  if (!stripped || stripped.length < 2) return null
  return BANK_LOOKUP_BY_KEY.get(stripped) ?? null
}

function maskPhoneEchoVi(localPhone: string): string {
  const digits = localPhone.replace(/\D/g, "")
  if (digits.length < 6) return "****"
  return `${digits.slice(0, 3)}***${digits.slice(-2)}`
}

function maskAccountEchoVi(accountNumber: string): string {
  const compact = accountNumber.replace(/[\s.-]/g, "").toUpperCase()
  if (compact.length <= 4) return compact
  return `…${compact.slice(-4)}`
}

function parseVnPhoneCandidate(candidate: string): string | null {
  if (!/^[\d\s().+-]+$/.test(candidate)) return null
  const digits = candidate.replace(/\D/g, "")
  let local: string | null = null
  if (digits.startsWith("84") && digits.length === 11) {
    local = `0${digits.slice(2)}`
  } else if (digits.startsWith("0") && digits.length === 10) {
    local = digits
  }
  return local && VN_MOBILE_LOCAL_RE.test(local) ? local : null
}

function parseUrlEchoFromLinkTarget(linkTarget: LinkTargetInfo): { labelVi: string; showHost: boolean } {
  switch (linkTarget.platform) {
    case "give":
      return { labelVi: "đường dẫn Give.vn", showHost: false }
    case "facebook":
      return { labelVi: "đường dẫn Facebook", showHost: false }
    case "threads":
      return { labelVi: "đường dẫn Threads", showHost: false }
    case "x":
      return { labelVi: "đường dẫn X (Twitter)", showHost: false }
    case "tiktok":
      return { labelVi: "đường dẫn TikTok", showHost: false }
    case "youtube":
      return { labelVi: "đường dẫn YouTube", showHost: false }
    case "telegram":
      return { labelVi: "đường dẫn Telegram", showHost: false }
    case "zalo":
      return { labelVi: "đường dẫn Zalo", showHost: false }
    case "shortener":
      return { labelVi: "link rút gọn", showHost: true }
    case "website":
    default:
      return { labelVi: "đường dẫn bài đăng", showHost: true }
  }
}

/**
 * Maps a classified `LinkTargetInfo` to a semantic platform pill and an
 * optional, calm 1-line Vietnamese hint for the Smart Input Bar 2.0.
 */
export function buildSmartLinkPillMeta(linkTarget: LinkTargetInfo): SmartLinkPillMeta {
  if (linkTarget.isLookalikeDomain && linkTarget.lookalikeBrand) {
    return {
      platform: linkTarget.platform,
      labelVi: linkTarget.platformLabelVi,
      tone: "danger",
      hintVi: `Tên miền có dấu hiệu gần giống ${linkTarget.lookalikeBrand} — hãy kiểm tra kỹ trước khi truy cập hoặc chuyển tiền.`,
    }
  }
  if (linkTarget.isShortener) {
    return {
      platform: linkTarget.platform,
      labelVi: linkTarget.platformLabelVi,
      tone: "warning",
      hintVi:
        "Link rút gọn có thể ẩn địa chỉ đích — hệ thống sẽ kiểm tra độ an toàn liên kết và tên miền chuyển hướng.",
    }
  }
  if (linkTarget.isNonHttps) {
    return {
      platform: linkTarget.platform,
      labelVi: linkTarget.platformLabelVi,
      tone: "warning",
      hintVi: "Liên kết chưa dùng HTTPS bảo mật — nên thận trọng khi mở trang hoặc cung cấp thông tin.",
    }
  }
  if (linkTarget.hasSuspiciousTld && linkTarget.suspiciousTld) {
    return {
      platform: linkTarget.platform,
      labelVi: linkTarget.platformLabelVi,
      tone: "warning",
      hintVi: `Đuôi tên miền .${linkTarget.suspiciousTld} thường bị lợi dụng tạo trang giả mạo — nên đối chiếu thêm trước khi ủng hộ.`,
    }
  }
  if (linkTarget.platform === "give") {
    return {
      platform: "give",
      labelVi: linkTarget.platformLabelVi,
      tone: "brand",
    }
  }
  if (linkTarget.mayRequireLoginWall) {
    return {
      platform: linkTarget.platform,
      labelVi: linkTarget.platformLabelVi,
      tone: "info",
      hintVi: `${linkTarget.platformLabelVi} thường giới hạn đọc bài tự động — nếu nền tảng ẩn chữ, bạn có thể dán thêm nội dung bài đăng ngay bên dưới.`,
    }
  }
  return {
    platform: linkTarget.platform,
    labelVi: linkTarget.platformLabelVi,
    tone: "info",
  }
}

/**
 * Returns an honest plain-Vietnamese fallback notice when a link's text could
 * not be read (`login_wall`, `blocked`, `timeout`, or `error`).
 *
 * - `blocked` indicates Give refused to open the URL (or redirect target) due
 *   to an invalid/non-public address — NEVER claims the link passed a safety
 *   lookup and advises not opening it.
 * - `login_wall` / `timeout` / `error` claim a completed alert lookup ONLY when
 *   `linkAlertLookupCompleted` is explicitly true (verified for the link entity
 *   itself, not merely a phone/bank check in the same request).
 */
export function getLinkFallbackNotice(
  linkInspection: ScreeningLinkInspectionSummary | null | undefined,
  options?: { linkAlertLookupCompleted?: boolean }
): LinkFallbackNotice | null {
  if (!linkInspection) return null
  const { fetchStatus } = linkInspection
  if (
    fetchStatus !== "login_wall" &&
    fetchStatus !== "blocked" &&
    fetchStatus !== "timeout" &&
    fetchStatus !== "error"
  ) {
    return null
  }

  const platformLabelVi = linkInspection.platformLabelVi?.trim() || "Trang nguồn"
  const domainDisplay = (linkInspection.finalDomain || linkInspection.domain || linkInspection.urlMasked || "").trim()
  const domainSuffix = domainDisplay ? ` (${domainDisplay})` : ""

  if (fetchStatus === "blocked") {
    return {
      fetchStatus,
      platformLabelVi,
      domainDisplay,
      titleVi: "Hệ thống đã chặn mở đường dẫn do địa chỉ đích không hợp lệ hoặc nội bộ",
      summaryVi: `Hệ thống từ chối truy cập đường dẫn${domainSuffix} vì địa chỉ gốc hoặc trang chuyển hướng trỏ tới địa chỉ không công khai hoặc không hợp lệ. Bạn không nên bấm mở liên kết này; nếu vẫn cần kiểm chứng bài kêu gọi, hãy dán trực tiếp văn bản bài đăng bên dưới.`,
    }
  }

  const linkCheckLeadVi = options?.linkAlertLookupCompleted
    ? `Hệ thống đã kiểm tra độ an toàn tên miền và đối chiếu cảnh báo cho đường dẫn${domainSuffix}`
    : `Hệ thống đã kiểm tra cấu trúc tên miền của đường dẫn${domainSuffix} (chưa hoàn tất đối chiếu cảnh báo riêng cho liên kết này)`

  switch (fetchStatus) {
    case "login_wall":
      return {
        fetchStatus,
        platformLabelVi,
        domainDisplay,
        titleVi: `${platformLabelVi} ẩn nội dung bài đăng với máy chủ tự động`,
        summaryVi: `${linkCheckLeadVi}, nhưng ${platformLabelVi} yêu cầu đăng nhập nên chưa đọc được văn bản bài viết. Hãy dán nội dung bài đăng để AI và quy tắc tự động phân tích trọn vẹn 100% (hoặc tải ảnh biên nhận chuyển khoản nếu bạn muốn kiểm tra dấu hiệu chỉnh sửa ảnh).`,
      }
    case "timeout":
      return {
        fetchStatus,
        platformLabelVi,
        domainDisplay,
        titleVi: `Trang nguồn (${platformLabelVi}) phản hồi quá chậm`,
        summaryVi: `${linkCheckLeadVi}, nhưng chưa kịp tải văn bản bài viết trong thời gian chờ. Bạn có thể dán trực tiếp nội dung bài đăng để phân tích trọn vẹn ngay (hoặc tải ảnh biên nhận để kiểm tra dấu hiệu chỉnh sửa ảnh).`,
      }
    case "error":
      return {
        fetchStatus,
        platformLabelVi,
        domainDisplay,
        titleVi: `Chưa thể tải tự động nội dung từ ${platformLabelVi}`,
        summaryVi: `${linkCheckLeadVi}, nhưng không đọc được văn bản từ đường dẫn này. Hãy dán nội dung bài đăng để hoàn tất phân tích đầy đủ 100% (hoặc tải ảnh biên nhận để kiểm tra dấu hiệu chỉnh sửa ảnh).`,
      }
  }
}

/**
 * Auto-detects the intent of a single-box input on `/kiem-tra`:
 * - Give.vn campaign link (`/chien-dich/...`)
 * - External social/web URL (Facebook, Threads, X, TikTok, YouTube, Telegram, Zalo, shorteners, web)
 * - Vietnamese mobile phone number (`03/05/07/08/09` or `+84`)
 * - Bank account number (bare 6–20 digits OR `<bank> <digits>` / `<digits> <bank>`)
 * - Free-text fundraising post / callout
 *
 * Reveals the Bank selector (`needsBankSelector: true`) ONLY when a bare bank
 * account number without a bank name is detected.
 */
export function detectSmartCheckerInput(rawInput: string, selectedBankBin?: string): SmartInputDetection {
  const trimmed = rawInput.trim()
  if (!trimmed) {
    return {
      kind: "empty",
      raw: "",
      needsBankSelector: false,
      echoVi: "",
      checkedEchoVi: "",
    }
  }

  // 1. Give.vn campaign URL or canonical path
  if (!/\s/.test(trimmed) && (GIVE_PATH_PREFIX_RE.test(trimmed) || GIVE_RELATIVE_PATH_RE.test(trimmed))) {
    const slug = extractGiveCampaignSlug(trimmed)
    if (slug) {
      const candidateGiveUrl = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : GIVE_RELATIVE_PATH_RE.test(trimmed)
          ? `https://give.vn${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`
          : `https://${trimmed}`
      const giveLinkTarget = classifyLinkTarget(candidateGiveUrl) ?? undefined
      return {
        kind: "give_campaign",
        raw: trimmed,
        campaignSlug: slug,
        linkTarget: giveLinkTarget,
        needsBankSelector: false,
        echoVi: `Đang kiểm tra: chiến dịch Give.vn (${slug})`,
        checkedEchoVi: `Đã kiểm tra: chiến dịch Give.vn (${slug})`,
      }
    }
  }

  // 2. External URL (single token without whitespace, within MAX_LINK_URL_CHARS cap)
  if (!/\s/.test(trimmed) && trimmed.length <= MAX_LINK_URL_CHARS) {
    const hasHttpScheme = /^https?:\/\//i.test(trimmed)
    const isBareHostWithPort = BARE_HOST_WITH_PORT_RE.test(trimmed)
    const isSchemeLessHostCandidate =
      !hasHttpScheme &&
      (isBareHostWithPort || !EXPLICIT_URI_SCHEME_RE.test(trimmed)) &&
      !trimmed.startsWith("/") &&
      trimmed.includes(".") &&
      !/^[\d\s.+()-]+$/.test(trimmed) &&
      !CURRENCY_OR_NUMERIC_TOKEN_RE.test(trimmed)

    if (hasHttpScheme || isSchemeLessHostCandidate) {
      const candidateUrl = hasHttpScheme ? trimmed : `https://${trimmed}`
      const linkTarget = classifyLinkTarget(candidateUrl)
      if (linkTarget && linkTarget.url.length <= MAX_LINK_URL_CHARS) {
        const { labelVi, showHost } = parseUrlEchoFromLinkTarget(linkTarget)
        const suffix = showHost ? ` (${linkTarget.displayHostname})` : ""
        return {
          kind: "url",
          raw: trimmed,
          normalizedUrl: linkTarget.url,
          urlPlatformLabelVi: labelVi,
          linkTarget,
          needsBankSelector: false,
          echoVi: `Đang kiểm tra: ${labelVi}${suffix}`,
          checkedEchoVi: `Đã kiểm tra: ${labelVi}${suffix}`,
        }
      }
    }
  }

  // 3. Explicit "STK ..." bank account prefix (handled before phone so "STK 0912345678" stays a bank account)
  const hasExplicitBankPrefix = EXPLICIT_BANK_PREFIX_RE.test(trimmed)
  if (hasExplicitBankPrefix) {
    const withoutPrefix = trimmed.replace(EXPLICIT_BANK_PREFIX_RE, "").trim()
    if (/^[\d\s.-]+$/.test(withoutPrefix)) {
      const compact = withoutPrefix.replace(/[\s.-]/g, "")
      if (/^\d{6,20}$/.test(compact)) {
        const selectedBank = selectedBankBin
          ? SUPPORTED_CHECKER_BANKS.find((bank) => bank.bin === selectedBankBin)
          : undefined
        const masked = maskAccountEchoVi(compact)
        return {
          kind: "bank_account",
          raw: trimmed,
          accountNumber: compact,
          maskedAccountEcho: masked,
          bankBin: selectedBank?.bin,
          bankLabel: selectedBank?.shortName,
          needsBankSelector: true,
          echoVi: selectedBank
            ? `Đang kiểm tra: số tài khoản ${selectedBank.shortName} ${masked}`
            : `Đang kiểm tra: số tài khoản ${masked} (chọn ngân hàng bên dưới để đối chiếu chính xác hơn)`,
          checkedEchoVi: selectedBank
            ? `Đã kiểm tra: số tài khoản ${selectedBank.shortName} ${masked}`
            : `Đã kiểm tra định dạng: số tài khoản ${masked} (chưa chọn ngân hàng)`,
        }
      }
    }
  }

  // 4. Vietnamese mobile phone number (bare or prefixed with "SĐT:")
  const phoneCandidate = trimmed.replace(EXPLICIT_PHONE_PREFIX_RE, "").trim()
  const normalizedPhone = parseVnPhoneCandidate(phoneCandidate)
  if (normalizedPhone) {
    const masked = maskPhoneEchoVi(normalizedPhone)
    return {
      kind: "phone",
      raw: trimmed,
      normalizedPhone,
      maskedPhoneEcho: masked,
      needsBankSelector: false,
      echoVi: `Đang kiểm tra: SĐT ${masked}`,
      checkedEchoVi: `Đã kiểm tra: SĐT ${masked}`,
    }
  }

  // 5. Bare bank account number (6–20 digits with optional spaces/dashes/dots)
  if (/^[\d\s.-]+$/.test(trimmed)) {
    const compact = trimmed.replace(/[\s.-]/g, "")
    if (/^\d{6,20}$/.test(compact)) {
      const selectedBank = selectedBankBin
        ? SUPPORTED_CHECKER_BANKS.find((bank) => bank.bin === selectedBankBin)
        : undefined
      const masked = maskAccountEchoVi(compact)
      return {
        kind: "bank_account",
        raw: trimmed,
        accountNumber: compact,
        maskedAccountEcho: masked,
        bankBin: selectedBank?.bin,
        bankLabel: selectedBank?.shortName,
        needsBankSelector: true,
        echoVi: selectedBank
          ? `Đang kiểm tra: số tài khoản ${selectedBank.shortName} ${masked}`
          : `Đang kiểm tra: số tài khoản ${masked} (chọn ngân hàng bên dưới để đối chiếu chính xác hơn)`,
        checkedEchoVi: selectedBank
          ? `Đã kiểm tra: số tài khoản ${selectedBank.shortName} ${masked}`
          : `Đã kiểm tra định dạng: số tài khoản ${masked} (chưa chọn ngân hàng)`,
      }
    }
  }

  // 6. Bank name/code + account number on a single line (e.g. "ACB 12345678", "19034567890123 TCB")
  if (!trimmed.includes("\n")) {
    const leadingBankMatch = /^([a-zA-ZÀ-ỹ\s.:-]{2,32}?)\s*[:-]?\s*(\d[\d\s.-]{5,24})$/.exec(trimmed)
    const trailingBankMatch = /^(\d[\d\s.-]{5,24})\s*[:-]?\s*([a-zA-ZÀ-ỹ\s.:-]{2,32})$/.exec(trimmed)
    const pair = leadingBankMatch
      ? { bankRaw: leadingBankMatch[1], numRaw: leadingBankMatch[2] }
      : trailingBankMatch
        ? { bankRaw: trailingBankMatch[2], numRaw: trailingBankMatch[1] }
        : null

    if (pair) {
      const compact = pair.numRaw.replace(/[\s.-]/g, "")
      const matchedBank = lookupSupportedBankByToken(pair.bankRaw)
      if (matchedBank && /^\d{6,20}$/.test(compact)) {
        const masked = maskAccountEchoVi(compact)
        return {
          kind: "bank_account",
          raw: trimmed,
          accountNumber: compact,
          maskedAccountEcho: masked,
          bankBin: matchedBank.bin,
          bankLabel: matchedBank.shortName,
          needsBankSelector: false,
          echoVi: `Đang kiểm tra: số tài khoản ${matchedBank.shortName} ${masked}`,
          checkedEchoVi: `Đã kiểm tra: số tài khoản ${matchedBank.shortName} ${masked}`,
        }
      }
    }
  }

  // 7. Free-text campaign callout / fundraising post
  return {
    kind: "text",
    raw: trimmed,
    needsBankSelector: false,
    echoVi: "Đang kiểm tra: nội dung bài kêu gọi",
    checkedEchoVi: "Đã kiểm tra: nội dung bài kêu gọi",
  }
}

/* -------------------------------------------------------------------------- */
/* SSRF-Safe Deep-Link Sanitizer & Clean `/kiem-tra?url=...` Share Links      */
/* (Give v102A, DOS/Give#1382)                                                */
/* -------------------------------------------------------------------------- */

export { CANONICAL_GIVE_ORIGIN, sanitizeDeepLinkUrl }

function normalizeShareBaseOrigin(baseOrigin: string | undefined): string {
  const trimmed = baseOrigin?.trim()
  if (!trimmed) return CANONICAL_GIVE_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return CANONICAL_GIVE_ORIGIN
    }
    return parsed.origin
  } catch {
    return CANONICAL_GIVE_ORIGIN
  }
}

/**
 * Generates a clean, Decree-13-safe share link for `/kiem-tra`:
 * - Give.vn campaign checks -> `https://give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2F<slug>`
 * - Safe external link checks -> `https://give.vn/kiem-tra?url=<encoded-safe-url>`
 * - Phone-only, bank-account-only, free-text, or PII-in-URL checks -> clean
 *   fallback `https://give.vn/kiem-tra` (NEVER embeds raw phones, bank
 *   accounts, emails, or CCCDs in query strings).
 */
export function buildCheckerShareLink(rawInput: string, baseOrigin = CANONICAL_GIVE_ORIGIN): string {
  const origin = normalizeShareBaseOrigin(baseOrigin)
  const fallback = `${origin}/kiem-tra`
  const detected = detectSmartCheckerInput(rawInput)

  if (detected.kind === "give_campaign" && detected.campaignSlug) {
    const canonicalCampaignUrl = `${CANONICAL_GIVE_ORIGIN}/chien-dich/${detected.campaignSlug}`
    const safeCampaignUrl = sanitizeDeepLinkUrl(canonicalCampaignUrl)
    if (safeCampaignUrl) {
      return `${fallback}?url=${encodeURIComponent(safeCampaignUrl)}`
    }
    return fallback
  }

  if (detected.kind === "url" && detected.normalizedUrl) {
    const safeUrl = sanitizeDeepLinkUrl(detected.normalizedUrl)
    if (safeUrl) {
      return `${fallback}?url=${encodeURIComponent(safeUrl)}`
    }
  }

  return fallback
}

/**
 * Returns `true` only when `rawInput` can produce a targeted `/kiem-tra?url=...`
 * share link (i.e. a Give.vn campaign or safe external URL with zero path PII).
 */
export function hasShareableCheckerTarget(rawInput: string): boolean {
  return buildCheckerShareLink(rawInput).includes("?url=")
}

/* -------------------------------------------------------------------------- */
/* Accessible Traffic-Light Verdict Classifier (DOS/Give#1034 — UX Wave 2C)   */
/* -------------------------------------------------------------------------- */

import type { TrafficLightTone } from "@/lib/ai-screening/traffic-light"

export {
  classifyTrafficLightVerdict,
  type TrafficLightTone,
  type TrafficLightVerdict,
} from "@/lib/ai-screening/traffic-light"

/* -------------------------------------------------------------------------- */
/* 1-Tap Decree-13-Safe Handoff to `/tao-chien-dich` (Give v137C, #1797)      */
/* -------------------------------------------------------------------------- */

export const TAO_CHIEN_DICH_HANDOFF_BASE_HREF = "/tao-chien-dich"

export interface TaoChienDichHandoffInput {
  verdictTone: TrafficLightTone
  riskLevel?: RiskLevel
  /** Ignored for URL generation (CWE-598 / `DOS/Give#819`); pass to `stageTaoChienDichHandoffDraft` on click. */
  title?: string | null
  /** True when the check hit a severe warning outside `riskLevel` (e.g. forgery `REJECT`). */
  isFlaggedOrRejected?: boolean
}

const HANDOFF_KNOWN_TLDS =
  "vn|com|net|org|info|io|me|co|ly|xyz|top|vip|app|page|site|online|edu|gov|biz|club|shop|store|link|click|to|be|gl|gg|tv|cc|dev|ai|us|uk|jp|kr|sg|th|id|my|icu|buzz|live|pro|fun|cloud|tech|finance|bank|gle|watch|ee|so|gd|at"
const HANDOFF_URL_SCHEME_RE = /(?:https?|ftp|mailto|javascript|data|vbscript):[^\s<>"{}|\\^`[\]]*/gi
const HANDOFF_WWW_URL_RE = /(^|[\s([{"':;,.!?/])www\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+[^\s)\]}"']*/gi
const HANDOFF_BARE_DOMAIN_RE = new RegExp(
  `(^|[\\s([{"':;,.!?/])([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\\.(?:${HANDOFF_KNOWN_TLDS})(?:[/?#:][^\\s)\\]}"']*)?)(?=$|[\\s,.;:!?()[\\]{}"'])`,
  "gi"
)
const HANDOFF_EMAIL_TOKEN_RE = /[^\s<>"'()[\]{}]*@[^\s<>"'()[\]{}]*/g
const HANDOFF_GV_CODE_TOKEN_RE =
  /(^|[^\p{L}0-9])(GV-DEMO-[A-Z0-9-]+|GV-[A-Z0-9-]+|GV(?=[A-Z0-9]*\d)[A-Z0-9]{3,16}|GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7})(?=$|[^\p{L}0-9])/giu
const HANDOFF_PROTECT_VND_AMOUNT_RE =
  /(^|[^\p{L}0-9.,/\-\u2010-\u2015\u2212])([1-9]\d{0,2}(?:[.,]\d{3})+(?:[ \t]*(?:vn[dđ]|đồng|dong|₫|đ)))(?=$|[^\p{L}0-9])/giu
const HANDOFF_PROTECT_DATE_DMY_RE =
  /(^|[^\p{L}0-9./-])(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])\3((?:19|20)\d{2})(?=$|[^\p{L}0-9./-])/gu
const HANDOFF_PROTECT_DATE_YMD_RE =
  /(^|[^\p{L}0-9./-])((?:19|20)\d{2})([./-])(0?[1-9]|1[0-2])\3(0?[1-9]|[12]\d|3[01])(?=$|[^\p{L}0-9./-])/gu
const HANDOFF_PROTECT_YEAR_RANGE_RE =
  /(^|[^\p{L}0-9./-])((?:19|20)\d{2})([ \t]*[-\u2010-\u2015\u2212][ \t]*)((?:19|20)\d{2})(?=$|[^\p{L}0-9./-])/gu
const HANDOFF_PII_PREFIX_GUARD_RE =
  /(?:sđt|sdt|đtdđ|dtdd|đt|dt|stk|số\s*tk|so\s*tk|số\s*tài\s*khoản|so\s*tai\s*khoan|tài\s*khoản|tai\s*khoan|cccd|cmnd|căn\s*cước|hotline|zalo|tel|phone|acc)\s*[:#.-]*\s*$/iu
const HANDOFF_NON_CURRENCY_DONG_AFTER_RE =
  /^\s+(?:hành|bào|lòng|chí|cảm|đội|nghiệp|thuận|hương|môn|sự|tâm|tình)(?=$|[^\p{L}0-9])/iu
const HANDOFF_LABELED_PHONE_RE =
  /(^|[\s([{"':;,.!?-])(?:sđt|sdt|đtdđ|dtdd|đt|dt|hotline|zalo|tel|phone|liên\s*hệ|lh)\s*[:#.-]?\s*\+?\d[\d\s()./_[\]-]{6,22}\d(?=$|[\s)\]}"':;,.!?-])/giu
const HANDOFF_LABELED_BANK_RE =
  /(^|[\s([{"':;,.!?-])(?:stk|số\s*tk|so\s*tk|số\s*tài\s*khoản|so\s*tai\s*khoan|tài\s*khoản|tai\s*khoan|acc)\s*[:#.-]?\s*\d[\d\s./_[\]-]{4,24}\d(?=$|[\s)\]}"':;,.!?-])/giu
const HANDOFF_LABELED_CCCD_RE =
  /(^|[\s([{"':;,.!?-])(?:cccd|cmnd|căn\s*cước(?:\s+công\s+dân)?)\s*(?:số\s*)?[:#.-]?\s*\d[\d\s./_[\]-]{6,18}\d(?=$|[\s)\]}"':;,.!?-])/giu
const HANDOFF_INLINE_VN_PHONE_RE = /(^|[^\p{L}0-9*])(\+?84|0)(?:[\s./_()[\],:|·•-]{0,3}\d){8,10}(?=$|[^\p{L}0-9])/gu
const HANDOFF_GROUPED_DIGITS_RE = /(^|[^\p{L}0-9*])(\d{2,6}(?:[\s./_()[\],:|·•-]{1,3}\d{2,6}){1,4})(?=$|[^\p{L}0-9])/gu
// Separator-agnostic fail-closed digit cluster check (safe amounts/dates/year-ranges are already placeholders).
const HANDOFF_DIGIT_CLUSTER_RE = /\d(?:[^\p{L}\d]*\d)+/gu
const HANDOFF_LONG_DIGIT_RUN_RE = /(^|[^\p{L}0-9])\d{6,20}(?=$|[^\p{L}0-9])/gu
const HANDOFF_ORPHAN_LABEL_RE =
  /(^|[\s([{"':;,.!?-])(?:(?:sđt|sdt|đtdđ|dtdd|stk|số\s*tk|so\s*tk|số\s*tài\s*khoản|so\s*tai\s*khoan|cccd|cmnd)(?:\s*[:#.-]*)|(?:email|link|url|website|web|hotline|zalo|liên\s*hệ|lh)\s*[:#.-]+)(?=$|[\s)\]}"':;,.!?-])/giu
const HANDOFF_EMPTY_BRACKETS_RE = /\(\s*\)|\[\s*\]|\{\s*\}/g
const HANDOFF_REPEATED_SEP_RE = /(?:\s*[-·•|/\\,;:]\s*){2,}/g
const HANDOFF_EDGE_PUNCT_RE = /^[\s\-·•|/\\,;:._!?]+|[\s\-·•|/\\,;:._]+$/g

function hasDangerousSchemeOrDomain(text: string): boolean {
  if (text.includes("@") || text.includes("://")) return true
  if (new RegExp(HANDOFF_URL_SCHEME_RE.source, "i").test(text)) return true
  if (new RegExp(HANDOFF_WWW_URL_RE.source, "i").test(text)) return true
  if (new RegExp(HANDOFF_BARE_DOMAIN_RE.source, "i").test(text)) return true
  return false
}

function hasRemainingGvCode(text: string): boolean {
  return new RegExp(HANDOFF_GV_CODE_TOKEN_RE.source, "iu").test(text)
}

function stripLoneSurrogates(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[i] + text[i + 1]
        i += 1
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // skip lone low surrogate
    } else {
      out += text[i]
    }
  }
  return out
}

function safeTruncateAtCodeUnitBound(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const sliced = text.slice(0, maxChars)
  const lastCode = sliced.charCodeAt(sliced.length - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    return sliced.slice(0, -1)
  }
  return sliced
}

function isValidCalendarDateParts(day: number, month: number, year: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function protectHandoffSafeNumericSpans(input: string): {
  protectedText: string
  restore: (text: string) => string
} {
  const placeholders = new Map<string, string>()
  let counter = 0
  const store = (value: string): string => {
    const token = `GPHX${counter}X`
    counter += 1
    placeholders.set(token, value)
    return token
  }

  let text = input

  // 1. Valid formatted VND amounts (including 1B+ VND with space before currency),
  //    excluding VN international `84...` phone numbers and "đồng hành/bào/..." phrases.
  const vndSource = text
  text = vndSource.replace(
    new RegExp(HANDOFF_PROTECT_VND_AMOUNT_RE.source, "giu"),
    (match, lead: string, amount: string, offset: number) => {
      const beforeStart = Math.max(0, offset + lead.length - 32)
      const before = vndSource.slice(beforeStart, offset + lead.length)
      if (HANDOFF_PII_PREFIX_GUARD_RE.test(before)) return match
      const after = vndSource.slice(offset + match.length)
      if (/đồng$/iu.test(amount.trim()) && HANDOFF_NON_CURRENCY_DONG_AFTER_RE.test(after)) {
        return match
      }
      const digits = amount.replace(/\D/g, "")
      // Reject VN international `84...` phone numbers masquerading as VND amounts,
      // and strip the full token cleanly so no trailing `.678đ` fragment survives.
      if (isLikelyVnIntlPhoneDigits(digits)) return `${lead} `
      return `${lead}${store(amount)}`
    }
  )

  // 2. Valid DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY calendar dates
  const dmySource = text
  text = dmySource.replace(
    new RegExp(HANDOFF_PROTECT_DATE_DMY_RE.source, "gu"),
    (match, lead: string, dStr: string, _sep: string, mStr: string, yStr: string, offset: number) => {
      const beforeStart = Math.max(0, offset + lead.length - 32)
      if (HANDOFF_PII_PREFIX_GUARD_RE.test(dmySource.slice(beforeStart, offset + lead.length))) return match
      if (!isValidCalendarDateParts(Number(dStr), Number(mStr), Number(yStr))) return match
      return `${lead}${store(match.slice(lead.length))}`
    }
  )

  // 3. Valid YYYY-MM-DD / YYYY/MM/DD calendar dates
  const ymdSource = text
  text = ymdSource.replace(
    new RegExp(HANDOFF_PROTECT_DATE_YMD_RE.source, "gu"),
    (match, lead: string, yStr: string, _sep: string, mStr: string, dStr: string, offset: number) => {
      const beforeStart = Math.max(0, offset + lead.length - 32)
      if (HANDOFF_PII_PREFIX_GUARD_RE.test(ymdSource.slice(beforeStart, offset + lead.length))) return match
      if (!isValidCalendarDateParts(Number(dStr), Number(mStr), Number(yStr))) return match
      return `${lead}${store(match.slice(lead.length))}`
    }
  )

  // 4. Chronological year ranges (e.g. `2026-2027`, `2025–2026`)
  const yrSource = text
  text = yrSource.replace(
    new RegExp(HANDOFF_PROTECT_YEAR_RANGE_RE.source, "gu"),
    (match, lead: string, y1Str: string, _sep: string, y2Str: string, offset: number) => {
      const beforeStart = Math.max(0, offset + lead.length - 32)
      if (HANDOFF_PII_PREFIX_GUARD_RE.test(yrSource.slice(beforeStart, offset + lead.length))) return match
      if (Number(y1Str) >= Number(y2Str)) return match
      return `${lead}${store(match.slice(lead.length))}`
    }
  )

  const restore = (value: string): string => {
    let out = value
    for (const [token, original] of placeholders) {
      out = out.replaceAll(token, original)
    }
    return out
  }

  return { protectedText: text, restore }
}

function hasSuspiciousDigitCluster(text: string): boolean {
  const re = new RegExp(HANDOFF_DIGIT_CLUSTER_RE.source, "gu")
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const digits = match[0].replace(/\D/g, "")
    if (digits.length >= 8) {
      return true
    }
  }
  return false
}

function normalizeHandoffWhitespace(raw: string): string {
  let out = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    out += code <= 0x1f || code === 0x7f ? " " : raw[i]
  }
  return out.replace(/\s+/g, " ").trim()
}

/**
 * Strictly scrubs a candidate campaign title before staging it into same-tab
 * `sessionStorage` via `stageTaoChienDichHandoffDraft` (Decree 13 zero-PII,
 * CWE-598 / `DOS/Give#819`, Give v137C, `DOS/Give#1797`).
 *
 * Only explicitly submitted campaign titles are passed here (never organizer names,
 * live Give campaign titles, demo labels, or transfer receipts).
 *
 * Strips URLs, bare domains, emails, `GV...` reference codes, Vietnamese phone numbers
 * (including spaced/slashed/underscored/parenthesized forms), CCCD/CMND, bank account numbers
 * (STK), standalone >=6-digit runs, and control/invisible characters while preserving valid
 * formatted VND amounts (including 1B+ VND), calendar dates, and chronological year ranges.
 * Fail-closed: if the scrubbed result is empty, has no letters, contains any >=8-digit joined
 * cluster, or triggers `detectTextPiiKinds` / URL / `@` / `GV...` / `>=6`-digit checks,
 * returns `""`.
 *
 * Uses zero regex lookbehinds so Safari `< 16.4` parses cleanly.
 */
export function scrubTaoChienDichHandoffTitle(raw: string | null | undefined): string {
  if (!raw) return ""
  let text = stripLoneSurrogates(raw.replace(INVISIBLE_CHARS_RE, "")).normalize("NFKC")
  text = safeTruncateAtCodeUnitBound(text, 2000)
  text = normalizeHandoffWhitespace(text)
  if (!text) return ""

  // 1. Strip explicit URLs, dangerous schemes, www hosts (preserving lead punct), bare domains, and emails
  text = text.replace(new RegExp(HANDOFF_URL_SCHEME_RE.source, "gi"), " ")
  text = text.replace(new RegExp(HANDOFF_WWW_URL_RE.source, "gi"), (_m, lead: string) => `${lead} `)
  text = text.replace(new RegExp(HANDOFF_BARE_DOMAIN_RE.source, "gi"), (_m, lead: string) => `${lead} `)
  text = text.replace(HANDOFF_EMAIL_TOKEN_RE, " ")

  // 2. Strip GV... reference codes (including slash / curly-quote boundaries)
  text = text.replace(new RegExp(HANDOFF_GV_CODE_TOKEN_RE.source, "giu"), (_m, lead: string) => `${lead} `)

  // 3. Protect valid VND currency amounts, calendar dates, and chronological year ranges
  //    (never protecting VN `84...` phone numbers or "đồng hành/bào/..." phrases).
  const { protectedText, restore } = protectHandoffSafeNumericSpans(text)
  text = protectedText

  // 4. Strip labeled contact/bank/ID phrases and bracketed VN mobile phones
  text = text.replace(new RegExp(HANDOFF_LABELED_PHONE_RE.source, "giu"), (_m, lead: string) => `${lead} `)
  text = text.replace(new RegExp(HANDOFF_LABELED_BANK_RE.source, "giu"), (_m, lead: string) => `${lead} `)
  text = text.replace(new RegExp(HANDOFF_LABELED_CCCD_RE.source, "giu"), (_m, lead: string) => `${lead} `)
  text = replaceBracketedVnMobiles(text, " ")

  // 5. Strip inline VN phones & grouped 8-20 digit accounts/CCCD (preserving short ordinary numbers like 10/2026, 10-12, 10.000)
  text = text.replace(new RegExp(HANDOFF_INLINE_VN_PHONE_RE.source, "gu"), (_m, lead: string) => `${lead} `)
  text = text.replace(new RegExp(HANDOFF_GROUPED_DIGITS_RE.source, "gu"), (match, lead: string, body: string) => {
    const digits = body.replace(/\D/g, "")
    if (digits.length < 8 || digits.length > 20) return match
    return `${lead} `
  })

  // 6. Fail-closed BEFORE standalone >=6-digit strip so emoji-/dash-/star-obfuscated PII
  //    is rejected wholesale instead of having its prefix leaked after partial stripping.
  if (hasSuspiciousDigitCluster(text)) return ""
  if (detectTextPiiKinds(restore(text)).length > 0) return ""

  // 7. Strip remaining standalone >=6-digit runs (short bank accounts, IDs, ungrouped phones)
  text = text.replace(new RegExp(HANDOFF_LONG_DIGIT_RUN_RE.source, "gu"), (_m, lead: string) => `${lead} `)

  // 8. Restore safe amounts, dates, and year ranges
  text = restore(text)

  // 9. Tidy empty brackets, orphaned PII labels (never bare prose words like "website"), and dangling punctuation
  let previous = ""
  while (previous !== text) {
    previous = text
    text = text.replace(HANDOFF_EMPTY_BRACKETS_RE, " ")
    text = text.replace(new RegExp(HANDOFF_ORPHAN_LABEL_RE.source, "giu"), (_m, lead: string) => `${lead} `)
  }
  text = text.replace(/\s+/g, " ").trim()
  text = text.replace(HANDOFF_REPEATED_SEP_RE, " - ")
  text = text.replace(HANDOFF_EDGE_PUNCT_RE, "").trim()

  // 10. Enforce `parseLaunchDraftSearchParams` length & control-char rules cleanly
  text = sanitizeLaunchDraftTitle(safeTruncateAtCodeUnitBound(text, MAX_LAUNCH_DRAFT_TITLE_LENGTH))
  text = text.replace(HANDOFF_EDGE_PUNCT_RE, "").trim()

  // 11. Final fail-closed verification gate
  if (!text || !/\p{L}/u.test(text)) return ""
  if (hasDangerousSchemeOrDomain(text)) return ""
  if (hasRemainingGvCode(text)) return ""
  if (/\d{6,}/.test(text)) return ""
  if (detectTextPiiKinds(text).length > 0) return ""

  return text
}

/**
 * Builds the 1-tap `/tao-chien-dich` handoff URL for `/kiem-tra` screening results
 * (`Give v137C`, `DOS/Give#1797`, CWE-598 / `DOS/Give#819`).
 *
 * - Returns `null` for high-risk, critical, flagged (`danger`), or rejected-forgery
 *   verdicts so Give never encourages cloning a flagged post.
 * - Always returns bare `"/tao-chien-dich"` (no `?title=` and no `?kind=charity`) so
 *   free-form text never enters URLs, browser history, `Referer`, or server logs, and
 *   an existing `creative` draft in `sessionStorage` is never flipped.
 */
export function buildTaoChienDichHandoffHref(input: TaoChienDichHandoffInput): string | null {
  if (
    input.verdictTone === "danger" ||
    input.riskLevel === "high" ||
    input.riskLevel === "critical" ||
    input.isFlaggedOrRejected === true
  ) {
    return null
  }

  return TAO_CHIEN_DICH_HANDOFF_BASE_HREF
}

/**
 * Stages a strictly scrubbed charity campaign title into same-tab `sessionStorage`
 * on CTA click (`Give v137C`, `DOS/Give#1797`, CWE-598 / `DOS/Give#819`).
 *
 * - Never writes free-form text into URLs.
 * - Never overwrites an existing in-progress draft (`charity` or `creative`).
 * - Degrades cleanly to `false` when `sessionStorage` is unavailable or throws.
 */
export function stageTaoChienDichHandoffDraft(title: string | null | undefined): boolean {
  const scrubbedTitle = scrubTaoChienDichHandoffTitle(title)
  if (!scrubbedTitle) return false
  try {
    if (readLaunchDraftSession() !== null) return false
    return writeLaunchDraftSession({
      kind: "charity",
      title: scrubbedTitle,
      goalVnd: null,
    })
  } catch {
    return false
  }
}

export type AiCheckerFaqItem = KiemTraFaqItem

export const AI_CHECKER_FAQS: readonly AiCheckerFaqItem[] = KIEM_TRA_FAQ_ITEMS
