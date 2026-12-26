/**
 * Pure client-safe types, URL/slug extraction, bank options, and curated
 * Vietnamese FAQs for the Public Community AI & DOSafe Trust Checker
 * (`/kiem-tra-ai`, DOS/Give#555).
 *
 * INVARIANT: Zero imports from `server-only`, `@/server/*`, `@/lib/supabase`,
 * `@/app/actions/*`, or `ai` so Client Components stay completely isolated from
 * server modules (`client-boundary.test.ts`).
 */

import type { ImageScanConfidence, ImageScanSourceKind } from "@/lib/ai-screening/image-scanner-types"
import {
  classifyLinkTarget,
  MAX_LINK_URL_CHARS,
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

/** User-facing risk badge labels tailored for donors & citizens on `/kiem-tra-ai`. */
export const CHECKER_RISK_BADGE_LABELS_VI: Record<RiskLevel, string> = {
  low: "Rủi ro thấp",
  medium: "Cần kiểm chứng thêm",
  high: "Rủi ro cao",
  critical: "Cảnh báo nghiêm trọng",
}

/** Pillar display titles on `/kiem-tra-ai`. */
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
 * Auto-detects the intent of a single-box input on `/kiem-tra-ai`:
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

export const CANONICAL_GIVE_ORIGIN = "https://give.vn"

const DEEP_LINK_RESERVED_INTERNAL_TLDS: ReadonlySet<string> = new Set([
  "localhost",
  "local",
  "internal",
  "arpa",
  "localdomain",
  "invalid",
  "lan",
  "home",
  "corp",
  "intranet",
  "private",
])

const SENSITIVE_URL_QUERY_KEYS: ReadonlySet<string> = new Set([
  "phone",
  "phonenumber",
  "sodienthoai",
  "sdt",
  "tel",
  "mobile",
  "stk",
  "acc",
  "accno",
  "account",
  "accountnumber",
  "accountno",
  "accountname",
  "bankaccount",
  "banknumber",
  "sotaikhoan",
  "taikhoan",
  "cccd",
  "cmnd",
  "idcard",
  "identity",
  "email",
  "mail",
  "token",
  "accesstoken",
  "auth",
  "password",
  "passwd",
  "secret",
  "apikey",
])

const VIETQR_HOSTS: ReadonlySet<string> = new Set(["img.vietqr.io", "vietqr.io", "api.vietqr.io"])
const VIETQR_BANK_PATH_RE = /(?:^|\/)[a-z0-9]+-\d{6,20}(?:-|\.|\/|$)/i

const DEEP_LINK_PHONE_PATH_HOSTS: ReadonlySet<string> = new Set([
  "zalo.me",
  "oa.zalo.me",
  "chat.zalo.me",
  "t.me",
  "telegram.me",
  "telegram.dog",
  "wa.me",
  "api.whatsapp.com",
])

const DEEP_LINK_ISO_OR_YM_DATE_RE =
  /(?:^|[^\d])(?:(?:19|20)\d{2}[-_./](?:0?[1-9]|1[0-2])(?:[-_./](?:0?[1-9]|[12]\d|3[01]))?|(?:0?[1-9]|1[0-2])[-_./](?:19|20)\d{2})(?=$|[^\d])/g

const DEEP_LINK_VN_PHONE_PATTERNS: readonly RegExp[] = [
  // Contiguous 10-digit local mobile (`0903814275`)
  /(?:^|[^\d])0[35789]\d{8}(?!\d)/,
  // Explicit `+84` or `0084` contiguous mobile (`+84912345678`, `0084912345678`)
  /(?:^|[^\d])(?:\+84|0084)[\s._()-]{0,2}[35789]\d{8}(?!\d)/,
  // Realistic grouped local mobile: `(090) 381 4275`, `091-234-5678`, `091.234.5678`, `0912-345-678`, `090 3814 275`
  /(?:^|[^\d])(?:\(0[35789]\d\)|0[35789]\d)[\s._-]\d{3}[\s._-]\d{4}(?!\d)/,
  /(?:^|[^\d])(?:\(0[35789]\d{2}\)|0[35789]\d{2})[\s._-]\d{3}[\s._-]\d{3}(?!\d)/,
  /(?:^|[^\d])(?:\(0[35789]\d\)|0[35789]\d)[\s._-]\d{4}[\s._-]\d{3}(?!\d)/,
  // Realistic grouped international mobile: `+84 912 345 678`, `+84-912-345-678`, `84-912-345-678`, `0084 90 381 4275`
  /(?:^|[^\d])(?:\(?[+]?84\)?|\(?0084\)?)[\s._-](?:[35789]\d{2}[\s._-]\d{3}[\s._-]\d{3}|[35789]\d[\s._-]\d{3}[\s._-]\d{4}|[35789]\d[\s._-]\d{4}[\s._-]\d{3}|[35789]\d{8})(?!\d)/,
]

const DEEP_LINK_CCCD_CONTIGUOUS_RE = /(?:^|[^\d])0\d{11}(?!\d)/
const DEEP_LINK_CCCD_GROUPED_RE = /(?:^|[^\d])0\d{2}[\s._-]\d{3}[\s._-]\d{3}[\s._-]\d{3}(?!\d)/
const DEEP_LINK_CCCD_LABELLED_RE =
  /(?:^|[^a-z0-9])(?:cccd|cmnd|can[\s._-]?cuoc)[\s/:=._-]*\d(?:[\s._-]?\d){8,11}(?!\d)/i
const DEEP_LINK_EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i
const DEEP_LINK_BANK_SEGMENT_RE =
  /(?:^|[^a-z0-9])(?:stk|tai[\s._-]?khoan|so[\s._-]?tai[\s._-]?khoan|account)[\s/:=._-]*\d(?:[\s._-]?\d){5,19}(?!\d)/i

function hasSensitiveHashKeyValue(decodedHash: string): boolean {
  for (const match of decodedHash.matchAll(/(?:^|[&#?!/])([a-zA-Z0-9._-]+)=/g)) {
    const normKey = normalizeQueryKeyForPiiCheck(match[1] ?? "")
    if (SENSITIVE_URL_QUERY_KEYS.has(normKey)) return true
  }
  return false
}

function hasUrlControlCharsOrWhitespace(raw: string): boolean {
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

function decodeUrlPartSafely(raw: string): string {
  let current = raw
  for (let pass = 0; pass < 2; pass += 1) {
    let next: string
    try {
      next = decodeURIComponent(current)
    } catch {
      next = current.replace(/%[0-9A-Fa-f]{2}/g, (hex) => {
        try {
          return decodeURIComponent(hex)
        } catch {
          return hex
        }
      })
    }
    if (next === current) break
    current = next
  }
  return current
}

function foldAsciiLowerForPiiCheck(raw: string): string {
  return raw
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
}

function normalizeQueryKeyForPiiCheck(key: string): string {
  return foldAsciiLowerForPiiCheck(decodeUrlPartSafely(key)).replace(/[^a-z0-9]/g, "")
}

function containsEmbeddedUrlPii(raw: string, options?: { allowBare84Phone?: boolean }): boolean {
  if (!raw) return false
  const decoded = decodeUrlPartSafely(raw)
  const folded = foldAsciiLowerForPiiCheck(decoded)

  if (DEEP_LINK_EMAIL_RE.test(decoded)) return true
  if (DEEP_LINK_BANK_SEGMENT_RE.test(folded)) return true
  if (DEEP_LINK_CCCD_LABELLED_RE.test(folded)) return true
  if (DEEP_LINK_CCCD_CONTIGUOUS_RE.test(decoded) || DEEP_LINK_CCCD_GROUPED_RE.test(decoded)) return true

  // Strip calendar/year tokens (`2026-09-12`, `09-2026`, `03_2026`) before phone checks
  // so valid campaign/news date slugs (`hoc-bong-09-2026-1234`, `2026-09-12-345678`) never false-positive.
  const withoutDates = decoded.replace(DEEP_LINK_ISO_OR_YM_DATE_RE, " ")
  for (const pattern of DEEP_LINK_VN_PHONE_PATTERNS) {
    if (pattern.test(withoutDates)) return true
  }

  // Catch bare messaging phone path segments (e.g. `zalo.me/84903814275`, `zalo.me/091-234-5678`,
  // `t.me/+84912345678`) while avoiding false positives on generic 11-digit numeric post IDs (`posts/84912345678`).
  if (options?.allowBare84Phone) {
    const segments = withoutDates.split("/")
    for (const segment of segments) {
      const compact = segment.replace(/^@+/, "").replace(/[\s._()–—+-]/g, "")
      if (/^(?:0084|84|0)(?:3|5|7|8|9)\d{8}$/.test(compact)) return true
      if (/^0\d{11}$/.test(compact)) return true
    }
  }
  return false
}

/**
 * Validates and sanitizes an incoming `?url=` deep-link parameter for
 * `/kiem-tra-ai` (and outgoing `/kiem-tra?url=...` share links):
 * - Enforces `MAX_LINK_URL_CHARS` (2048 chars).
 * - Rejects non-`http(s)` schemes (`javascript:`, `data:`, `file:`, `ftp:`, etc.),
 *   embedded credentials, non-default ports, IPv4/IPv6/integer IP literals,
 *   single-label hosts, and reserved/internal TLDs (`.localhost`, `.local`,
 *   `.internal`, `.arpa`, etc.).
 * - Normalizes any trailing root dot out of the hostname for parity with server SSRF checks.
 * - Rejects URLs whose hostname or pathname embeds raw Vietnamese phone numbers,
 *   CCCD numbers, emails, or labelled bank accounts (Decree 13 privacy).
 * - Strips PII-bearing query parameters and hash fragments while preserving
 *   clean social post URLs (e.g. Facebook, Threads, X, TikTok, Give.vn).
 */
export function sanitizeDeepLinkUrl(raw: string | string[] | undefined): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw
  if (typeof candidate !== "string") return ""
  const trimmed = candidate.trim()
  if (!trimmed || trimmed.length > MAX_LINK_URL_CHARS) return ""
  if (hasUrlControlCharsOrWhitespace(trimmed)) return ""

  const hasHttpScheme = /^https?:\/\//i.test(trimmed)
  if (!hasHttpScheme) {
    if (EXPLICIT_URI_SCHEME_RE.test(trimmed)) return ""
    if (trimmed.startsWith("/") || !trimmed.includes(".")) return ""
  }

  const normalizedCandidate = hasHttpScheme ? trimmed : `https://${trimmed}`
  if (normalizedCandidate.length > MAX_LINK_URL_CHARS) return ""

  const target = classifyLinkTarget(normalizedCandidate)
  if (!target) return ""

  const labels = target.hostname.split(".")
  const tld = labels[labels.length - 1] ?? ""
  if (target.hostname === "localhost" || DEEP_LINK_RESERVED_INTERNAL_TLDS.has(tld)) {
    return ""
  }

  let parsed: URL
  try {
    parsed = new URL(target.url)
  } catch {
    return ""
  }

  // Match server SSRF syntax validator: reject non-default ports (e.g. :8080, :6379)
  if (parsed.port !== "") return ""

  // Normalize trailing DNS root dot out of hostname so `https://give.vn./chien-dich/...`
  // matches canonical Give/platform classification identically to `validateUrlSyntaxForSsrf`.
  if (parsed.hostname !== target.hostname) {
    parsed.hostname = target.hostname
  }

  const isPhonePathHost = DEEP_LINK_PHONE_PATH_HOSTS.has(target.displayHostname)
  const isVietQrHost = VIETQR_HOSTS.has(target.displayHostname)

  // Reject raw phone/email/CCCD/bank-account embedded in hostname or pathname
  if (
    containsEmbeddedUrlPii(parsed.hostname) ||
    containsEmbeddedUrlPii(parsed.pathname, { allowBare84Phone: isPhonePathHost }) ||
    (isVietQrHost && VIETQR_BANK_PATH_RE.test(decodeUrlPartSafely(parsed.pathname)))
  ) {
    return ""
  }

  // Strip sensitive PII / credential query parameters without disturbing clean post IDs
  const keysToDelete: string[] = []
  for (const [key, value] of parsed.searchParams.entries()) {
    const normKey = normalizeQueryKeyForPiiCheck(key)
    if (
      SENSITIVE_URL_QUERY_KEYS.has(normKey) ||
      containsEmbeddedUrlPii(key) ||
      containsEmbeddedUrlPii(value, { allowBare84Phone: isPhonePathHost })
    ) {
      keysToDelete.push(key)
    }
  }
  if (keysToDelete.length > 0) {
    for (const key of new Set(keysToDelete)) {
      parsed.searchParams.delete(key)
    }
  }

  // Clear hash fragment if it carries PII or sensitive key=value pairs (including `#!`/`#/` SPA hashes)
  if (parsed.hash) {
    const decodedHash = decodeUrlPartSafely(parsed.hash)
    if (
      containsEmbeddedUrlPii(decodedHash, { allowBare84Phone: isPhonePathHost }) ||
      hasSensitiveHashKeyValue(decodedHash)
    ) {
      parsed.hash = ""
    }
  }

  const finalUrl = parsed.toString()
  return finalUrl.length <= MAX_LINK_URL_CHARS ? finalUrl : ""
}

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
 * Generates a clean, Decree-13-safe share link for `/kiem-tra-ai`:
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

export {
  classifyTrafficLightVerdict,
  type TrafficLightTone,
  type TrafficLightVerdict,
} from "@/lib/ai-screening/traffic-light"

export interface AiCheckerFaqItem {
  id: string
  question: string
  answer: string
}

export const AI_CHECKER_FAQS: readonly AiCheckerFaqItem[] = [
  {
    id: "how-ai-checker-works",
    question: "Công cụ kiểm tra độ tin cậy bằng AI trên Give hoạt động như thế nào?",
    answer:
      "Hệ thống kết hợp nhiều bước kiểm tra tự động song song: (1) bộ quy tắc minh bạch Give (định dạng SĐT, số tài khoản, dấu hiệu dụ chuyển khoản ngoài nền tảng, khớp mục tiêu – mốc giải ngân), (2) đối chiếu dữ liệu công khai trên Give.vn, (3) tra cứu tín hiệu cảnh báo từ dữ liệu chống lừa đảo cộng đồng, và (4) tổng hợp phân tích ngữ cảnh theo Nghị định 93/2021/NĐ-CP bằng AI.",
  },
  {
    id: "decree-13-zero-storage",
    question: "Thông tin số điện thoại, tài khoản ngân hàng hoặc bài đăng tôi nhập có bị lưu lại không?",
    answer:
      "Không. Tuân thủ nguyên tắc tối thiểu hóa dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP, Give KHÔNG lưu nội dung bạn tra cứu vào cơ sở dữ liệu hay nhật ký hệ thống. Số điện thoại và số tài khoản luôn được che ẩn (****XXXX) khi hiển thị, được ẩn danh trước khi gửi phân tích AI và chỉ xử lý tạm thời trong bộ nhớ để trả kết quả ngay cho bạn.",
  },
  {
    id: "why-ai-no-auto-ban",
    question: "Kết quả điểm rủi ro cao có đồng nghĩa tài khoản hay chiến dịch đó chắc chắn lừa đảo không?",
    answer:
      "Không. Kết quả sàng lọc tự động chỉ mang tính chất tham khảo hỗ trợ cộng đồng nhận diện sớm các dấu hiệu bất thường hoặc thiếu thông tin minh bạch. Hệ thống không tự động khóa tài khoản hay đưa ra kết luận pháp lý; mọi quyết định ủng hộ hoặc xử lý vi phạm cần có con người đối chiếu trực tiếp sao kê ngân hàng, biên bản phối hợp địa phương và giấy tờ pháp lý.",
  },
  {
    id: "how-to-report-scam",
    question: "Nếu phát hiện dấu hiệu giả mạo hoặc lừa đảo kêu gọi từ thiện, tôi nên báo cáo ở đâu?",
    answer:
      "Nếu chiến dịch nằm trên Give.vn hoặc có dấu hiệu giả mạo thương hiệu Give, bạn hãy gửi phản ánh kèm ảnh chụp màn hình và đường dẫn qua trang Liên hệ (/lien-he#bao-cao-vi-pham) để đội ngũ kiểm duyệt xác minh thủ công. Trường hợp đã chuyển nhầm tiền vào tài khoản nghi lừa đảo ngoài nền tảng, hãy liên hệ ngay ngân hàng phát hành thẻ và cơ quan công an gần nhất để được hỗ trợ kịp thời.",
  },
]
