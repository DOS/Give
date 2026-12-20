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
  SCREENING_PILLARS,
  VN_BANK_BIN_TO_DOSAFE_CODE,
  type RiskLevel,
  type RiskSignal,
  type ScreeningDemoPreset,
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

const GIVE_PATH_PREFIX_RE = /^(?:https?:\/\/)?(?:[\w-]+\.)?give\.vn\/(?:chien-dich|campaigns)\//i
const GIVE_RELATIVE_PATH_RE = /^\/?(?:chien-dich|campaigns)\//i
const EXPLICIT_PHONE_PREFIX_RE = /^(?:sđt|sdt|đt|dt|tel|phone)\s*[:.-]?\s*/i
const EXPLICIT_BANK_PREFIX_RE = /^(?:stk|số\s*tk|so\s*tk|số\s*tài\s*khoản|so\s*tai\s*khoan|tk)\s*[:.-]?\s*/i
const VN_MOBILE_LOCAL_RE = /^0[35789]\d{8}$/
const BARE_URL_HOST_RE = /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,12}(?:[/:?#][^\s]*)?$/i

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

function parseUrlPlatformLabelVi(hostname: string): { labelVi: string; showHost: boolean } {
  const host = hostname.toLowerCase().replace(/^www\./, "")
  if (host === "facebook.com" || host === "fb.com" || host === "m.facebook.com" || host === "fb.watch") {
    return { labelVi: "đường dẫn Facebook", showHost: false }
  }
  if (host === "t.me" || host === "telegram.me" || host === "telegram.dog") {
    return { labelVi: "đường dẫn Telegram", showHost: false }
  }
  if (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    return { labelVi: "đường dẫn TikTok", showHost: false }
  }
  if (host === "zalo.me") {
    return { labelVi: "đường dẫn Zalo", showHost: false }
  }
  return { labelVi: "đường dẫn bài đăng", showHost: true }
}

/**
 * Auto-detects the intent of a single-box input on `/kiem-tra-ai`:
 * - Give.vn campaign link (`/chien-dich/...`)
 * - External social/web URL (Facebook, Telegram, TikTok, Zalo, web)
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
      return {
        kind: "give_campaign",
        raw: trimmed,
        campaignSlug: slug,
        needsBankSelector: false,
        echoVi: `Đang kiểm tra: chiến dịch Give.vn (${slug})`,
        checkedEchoVi: `Đã kiểm tra: chiến dịch Give.vn (${slug})`,
      }
    }
  }

  // 2. External URL (single token without whitespace, within socialUrl 400-char cap)
  if (!/\s/.test(trimmed) && (/^https?:\/\//i.test(trimmed) || BARE_URL_HOST_RE.test(trimmed))) {
    try {
      const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
      const parsed = new URL(withProtocol)
      const normalizedUrl = parsed.toString()
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "")
      if (
        (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        /\.[a-z]{2,12}$/i.test(host) &&
        normalizedUrl.length <= 400
      ) {
        const { labelVi, showHost } = parseUrlPlatformLabelVi(host)
        const suffix = showHost ? ` (${host})` : ""
        return {
          kind: "url",
          raw: trimmed,
          normalizedUrl,
          urlPlatformLabelVi: labelVi,
          needsBankSelector: false,
          echoVi: `Đang kiểm tra: ${labelVi}${suffix}`,
          checkedEchoVi: `Đã kiểm tra: ${labelVi}${suffix}`,
        }
      }
    } catch {
      // Fall through to other detectors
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
/* Accessible Traffic-Light Verdict Classifier (DOS/Give#1034 — UX Wave 2C)   */
/* -------------------------------------------------------------------------- */

export type TrafficLightTone = "safe" | "warning" | "danger" | "neutral"

export interface TrafficLightVerdict {
  tone: TrafficLightTone
  badgeTone: "brand" | "warning" | "danger" | "neutral"
  badgeLabelVi: string
  headlineVi: string
  guidanceVi: string
  reasonsVi: string[]
}

/**
 * Strictly platform/DB-verified signals that can justify a green ("safe") verdict.
 * Self-reported inputs (such as user-typed `accountName === organizerName` emitting
 * `bank-holder-name-match`) are intentionally excluded so unverified users or scammers
 * can never forge a green verdict without genuine platform verification.
 */
const POSITIVE_VERIFIED_SIGNAL_IDS = new Set([
  "organizer-verified",
  "bank-db-verified-dedicated",
  "organizer-statement-fresh",
])

const PLAIN_SIGNAL_TITLES_VI: Readonly<Record<string, string>> = {
  "phone-dosafe-flagged": "Số điện thoại này đang có cảnh báo lừa đảo từ cộng đồng.",
  "dosafe-phone-flagged": "Số điện thoại này đang có cảnh báo lừa đảo từ cộng đồng.",
  "phone-dosafe-elevated": "Số điện thoại này có tín hiệu bất thường cần kiểm chứng kỹ.",
  "phone-dosafe-clean": "Chưa ghi nhận báo cáo lừa đảo nào với số điện thoại này.",
  "phone-invalid-vn-format": "Số điện thoại không đúng định dạng di động Việt Nam.",
  "phone-fake-pattern": "Số điện thoại có dãy số lặp hoặc mẫu giả lập bất thường.",
  "phone-valid-vn-carrier": "Định dạng số điện thoại di động Việt Nam hợp lệ.",
  "phone-db-duplicate-organizers": "Số điện thoại xuất hiện trên nhiều người kêu gọi khác nhau.",
  "phone-db-rejected-organizer": "Số điện thoại gắn với hồ sơ từng bị từ chối xác minh.",
  "phone-db-halted-campaign": "Số điện thoại liên quan tới chiến dịch từng bị tạm dừng.",
  "bank-dosafe-flagged": "Tài khoản ngân hàng này đang có cảnh báo rủi ro lừa đảo.",
  "bank-dosafe-elevated": "Tài khoản ngân hàng này có tín hiệu rủi ro cần thận trọng.",
  "bank-dosafe-clean": "Chưa ghi nhận báo cáo gian lận nào với tài khoản ngân hàng này.",
  "bank-invalid-account-number": "Độ dài hoặc định dạng số tài khoản ngân hàng không hợp lệ.",
  "bank-holder-name-match": "Tên chủ tài khoản khớp với tên người hoặc tổ chức kêu gọi.",
  "bank-holder-name-mismatch": "Tên chủ tài khoản khác với tên người hoặc tổ chức kêu gọi.",
  "bank-name-mismatch": "Tên chủ tài khoản khác với tên người hoặc tổ chức kêu gọi.",
  "bank-db-prior-rejected-disabled": "Tài khoản từng bị từ chối xác minh hoặc bị khóa trước đó.",
  "bank-db-decree93-active-reuse": "Tài khoản đang dùng chung cho chiến dịch khác (rủi ro trộn dòng tiền).",
  "bank-db-multiple-owners": "Cùng số tài khoản được nhiều người kêu gọi khác nhau đăng ký.",
  "bank-db-verified-dedicated": "Tài khoản nhận tiền đã qua xác minh và tách riêng cho chiến dịch.",
  "organizer-verified": "Người hoặc tổ chức kêu gọi đã xác minh danh tính công khai.",
  "organizer-pending-verification": "Hồ sơ người kêu gọi đang chờ hoàn tất xác minh danh tính.",
  "organizer-unverified": "Người kêu gọi chưa xác minh danh tính công khai.",
  "organizer-rejected": "Hồ sơ người kêu gọi từng bị từ chối xác minh danh tính.",
  "organizer-statement-fresh": "Sao kê ngân hàng của chiến dịch được cập nhật gần đây.",
  "organizer-statement-stale": "Sao kê ngân hàng đã lâu chưa được cập nhật mới.",
  "organizer-db-halted-campaigns": "Người kêu gọi từng có chiến dịch bị tạm dừng.",
  "organizer-db-actioned-reports": "Người kêu gọi từng có báo cáo vi phạm từ cộng đồng.",
  "organizer-db-open-reports": "Đang có báo cáo từ cộng đồng chờ người kêu gọi giải trình.",
  "content-offplatform": "Bài đăng kêu gọi chuyển thẳng vào ví hoặc tài khoản cá nhân ngoài sao kê.",
}

/**
 * Strips internal technical/regulatory jargon (`DOSafe`, `Give DB`, `Nghị định 93`,
 * `4 lớp`) from summary bullet copy so citizens immediately understand the verdict.
 */
function humanizeSummaryReasonVi(raw: string): string {
  const cleaned = raw
    .replace(/\bDOSafe\b/gi, "hệ thống cảnh báo cộng đồng")
    .replace(/\bGive DB\b/gi, "hồ sơ công khai trên Give")
    .replace(/Cơ sở dữ liệu Give/gi, "hồ sơ công khai trên Give")
    .replace(/(?:Nghị định|NĐ)\s*93(?:\/2021(?:\/NĐ-CP)?)?/gi, "quy chuẩn minh bạch thiện nguyện")
    .replace(/4 lớp/gi, "các tiêu chí kiểm tra")
    .replace(/\s{2,}/g, " ")
    .trim()

  if (!cleaned) return ""
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

function collectUniqueSignals(report: ScreeningReport): RiskSignal[] {
  const seen = new Set<string>()
  const out: RiskSignal[] = []
  const candidates = [...SCREENING_PILLARS.flatMap((key) => report.pillars[key].signals), ...report.signals]
  for (const signal of candidates) {
    if (seen.has(signal.id)) continue
    seen.add(signal.id)
    out.push(signal)
  }
  return out
}

function signalPriorityForTone(signal: RiskSignal, tone: TrafficLightTone): number {
  if (tone === "danger" || tone === "warning") {
    switch (signal.severity) {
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
  if (tone === "safe") {
    switch (signal.severity) {
      case "pass":
        return POSITIVE_VERIFIED_SIGNAL_IDS.has(signal.id) ? 0 : 1
      case "info":
        return 2
      case "warn":
        return 3
      case "flag":
        return 4
    }
  }
  // neutral
  switch (signal.severity) {
    case "warn":
      return 0
    case "info":
      return 1
    case "pass":
      return 2
    case "flag":
      return 3
  }
}

/**
 * Classifies a `ScreeningReport` into an accessible 4-state Traffic-Light
 * Verdict (`safe` / `warning` / `danger` / `neutral`) with top 3 plain-Vietnamese
 * reasons free of internal jargon.
 *
 * CRITICAL SAFETY RULE:
 * Insufficient, skipped, degraded, or unverified data (e.g. a single unknown
 * phone/account/organization with no positive identity verification) MUST
 * classify as `"neutral"` (`"Chưa đủ dữ liệu để kết luận"`) — NEVER `"safe"`
 * (green). A false green on an unknown scammer is unacceptable.
 */
export function classifyTrafficLightVerdict(report: ScreeningReport): TrafficLightVerdict {
  const allSignals = collectUniqueSignals(report)
  const checkedPillarsCount = SCREENING_PILLARS.filter((key) => report.pillars[key].checked).length
  const hasFlag =
    allSignals.some((signal) => signal.severity === "flag") ||
    report.dosafe.verdicts.some(
      (verdict) =>
        verdict.flagged || verdict.riskScore >= 75 || verdict.riskLevel === "high" || verdict.riskLevel === "critical"
    )
  const hasWarn =
    allSignals.some((signal) => signal.severity === "warn") ||
    report.dosafe.verdicts.some(
      (verdict) => verdict.riskScore >= 40 || verdict.clusterLinked || verdict.riskLevel === "medium"
    )

  const dosafeDegraded =
    report.dosafe.status === "unavailable" ||
    report.dosafe.status === "rate_limited" ||
    report.dosafe.status === "partial"

  const hasPositiveVerification = allSignals.some(
    (signal) => signal.severity === "pass" && POSITIVE_VERIFIED_SIGNAL_IDS.has(signal.id)
  )

  let tone: TrafficLightTone
  let badgeTone: TrafficLightVerdict["badgeTone"]
  let badgeLabelVi: string
  let headlineVi: string
  let guidanceVi: string

  if (report.riskLevel === "critical" || report.riskLevel === "high" || hasFlag) {
    tone = "danger"
    badgeTone = "danger"
    badgeLabelVi = report.riskLevel === "critical" ? "Cảnh báo nghiêm trọng" : "Rủi ro cao"
    headlineVi =
      report.riskLevel === "critical"
        ? "Cảnh báo rủi ro cao — nên dừng chuyển tiền"
        : "Có dấu hiệu rủi ro cao — cần thận trọng"
    guidanceVi = "Phát hiện tín hiệu bất thường rõ rệt. Hãy dừng lại xác minh trực tiếp nguồn kêu gọi trước khi ủng hộ."
  } else if (report.riskLevel === "medium" || hasWarn) {
    tone = "warning"
    badgeTone = "warning"
    badgeLabelVi = "Cần kiểm chứng thêm"
    headlineVi = "Cần kiểm chứng thêm trước khi chuyển tiền"
    guidanceVi =
      "Có một số điểm chưa rõ ràng hoặc thiếu thông tin công khai. Hãy hỏi thêm sao kê và thông tin xác thực."
  } else if (!dosafeDegraded && checkedPillarsCount >= 2 && hasPositiveVerification) {
    tone = "safe"
    badgeTone = "brand"
    badgeLabelVi = "Tín hiệu minh bạch tốt"
    headlineVi = "Tín hiệu minh bạch tốt"
    guidanceVi =
      "Thông tin kiểm tra cho thấy danh tính và minh bạch ổn định. Bạn vẫn nên đối chiếu đúng tên chủ tài khoản khi chuyển tiền."
  } else {
    tone = "neutral"
    badgeTone = "neutral"
    badgeLabelVi = "Chưa đủ dữ liệu"
    headlineVi = "Chưa đủ dữ liệu để kết luận"
    guidanceVi = dosafeDegraded
      ? "Một phần nguồn đối chiếu cảnh báo tạm thời chưa phản hồi. Chưa thể kết luận an toàn — hãy tự xác minh kỹ trước khi chuyển tiền."
      : "Chưa ghi nhận cảnh báo bất thường, nhưng chưa đủ dữ liệu xác minh để khẳng định an toàn. Hãy đối chiếu thêm sao kê và danh tính người kêu gọi."
  }

  const orderedSignals = [...allSignals].sort((a, b) => signalPriorityForTone(a, tone) - signalPriorityForTone(b, tone))

  const reasonsVi: string[] = []
  const seenReasonText = new Set<string>()
  const pushReason = (text: string) => {
    const cleaned = humanizeSummaryReasonVi(text)
    if (!cleaned || seenReasonText.has(cleaned) || reasonsVi.length >= 3) return
    seenReasonText.add(cleaned)
    reasonsVi.push(cleaned)
  }

  if (tone === "neutral") {
    if (dosafeDegraded) {
      pushReason("Nguồn đối chiếu cảnh báo cộng đồng tạm thời chưa phản hồi đầy đủ.")
    }
    if (checkedPillarsCount < 2) {
      pushReason("Mới chỉ có ít thông tin đầu vào nên chưa thể xác minh toàn diện danh tính và tài khoản.")
    } else if (!hasPositiveVerification) {
      pushReason("Chưa có xác minh danh tính hoặc sao kê đối chiếu công khai cho thông tin này.")
    }
    for (const signal of orderedSignals) {
      if (reasonsVi.length >= 3) break
      const mapped = PLAIN_SIGNAL_TITLES_VI[signal.id] ?? signal.titleVi
      pushReason(mapped)
    }
    pushReason("Chưa thấy báo cáo lừa đảo không đồng nghĩa chắc chắn an toàn — hãy kiểm tra thêm sao kê công khai.")
  } else {
    for (const signal of orderedSignals) {
      if (reasonsVi.length >= 3) break
      const mapped = PLAIN_SIGNAL_TITLES_VI[signal.id] ?? signal.titleVi
      pushReason(mapped)
    }
    if (reasonsVi.length === 0) {
      if (tone === "danger") {
        pushReason("Ghi nhận tín hiệu cảnh báo rủi ro cao cần xác minh kỹ trước khi chuyển tiền.")
      } else if (tone === "warning") {
        pushReason("Một số thông tin công khai còn thiếu hoặc cần làm rõ thêm với người kêu gọi.")
      } else {
        pushReason("Chưa ghi nhận dấu hiệu bất thường trên các thông tin đã đối chiếu.")
      }
    }
  }

  return {
    tone,
    badgeTone,
    badgeLabelVi,
    headlineVi,
    guidanceVi,
    reasonsVi: reasonsVi.slice(0, 3),
  }
}

export interface AiCheckerFaqItem {
  id: string
  question: string
  answer: string
}

export const AI_CHECKER_FAQS: readonly AiCheckerFaqItem[] = [
  {
    id: "how-dosafe-ai-works",
    question: "Công cụ kiểm tra độ tin cậy AI & DOSafe trên Give hoạt động như thế nào?",
    answer:
      "Hệ thống kết hợp 4 lớp kiểm tra song song: (1) bộ quy tắc minh bạch Give (định dạng SĐT, số tài khoản, dấu hiệu dụ chuyển khoản ngoài nền tảng, khớp mục tiêu – mốc giải ngân), (2) đối chiếu dữ liệu công khai trên Give.vn, (3) tra cứu tín hiệu cảnh báo từ hệ sinh thái chống lừa đảo DOSafe, và (4) tổng hợp phân tích ngữ cảnh theo Nghị định 93/2021/NĐ-CP bằng AI.",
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
