import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure, client-safe & SSR-safe helpers for `/doanh-nghiep` (Give v112C, DOS/Give#1515):
 * 1. `buildCsrExecutiveBrief`: concise 6-line plain-Vietnamese Zalo / Teams /
 *    Email executive brief for HR, CSR, and Brand teams to forward to
 *    CEO / CFO / Ban CSR in 5 seconds.
 * 2. `buildCsrCorporateWebPageJsonLd`: Schema.org `WebPage` + `Service`
 *    structured data for Give.vn's Corporate 1:1 CSR Matching program.
 *
 * Security, privacy (Decree 13/2023), legal/tax neutrality (#1208), honesty,
 * and zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, or AI
 *   SDK imports; zero network calls; 0 VND Vercel AI Gateway spend.
 * - Strict origin allowlisting via `sanitizeGiveShareOrigin` (canonical
 *   `https://give.vn` or safe non-PII `https://<subdomain>.give.vn`).
 * - Fail-closed Decree 13 zero-PII and zero-`GV…` check on every emitted brief
 *   and JSON-LD text field.
 * - Strict `#1208` legal/tax neutrality: zero `20%` CIT savings, zero
 *   `TT 96/2015`, zero tax-deduction claims; factual note referring accounting
 *   and tax treatment to the company's accountant or tax advisor.
 * - Plain Vietnamese only: zero internal/vendor jargon.
 */

export const CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const CSR_CORPORATE_PATH = "/doanh-nghiep"
export const CSR_PROPOSAL_PATH = "/de-xuat-csr"
export const CSR_EXECUTIVE_BRIEF_COPY_LABEL = "Chép tóm tắt gửi Ban Lãnh đạo / CSR"
export const CSR_EXECUTIVE_BRIEF_TOAST_LABEL = "tóm tắt gửi Ban Lãnh đạo / CSR"
export const CSR_EXECUTIVE_BRIEF_DEFAULT_SCAN_LIMIT = 24

export const CSR_CORPORATE_DEFAULT_TITLE = "Tài trợ đối ứng CSR 1:1 cho Doanh nghiệp"
export const CSR_CORPORATE_DEFAULT_DESCRIPTION =
  "Nhân đôi tác động CSR (2×) với chương trình tài trợ đối ứng 1:1 trên Give.vn. Không giữ tiền trung gian, đối soát sao kê ngân hàng công khai và xuất Hồ sơ minh bạch theo Nghị định 93/2021."

export type CsrExecutiveBriefAmountLike = bigint | number | string

/**
 * Strictly public-aggregate CSR showcase metrics passed from `/doanh-nghiep`
 * only when `showcase !== null && showcase.campaigns.length > 0`.
 * Contains zero campaign titles, sponsor names, or personal identifiers.
 */
export interface CsrExecutiveBriefStats {
  readonly matchedCampaignCount: number
  readonly activeCampaignCount?: number | null
  readonly distinctSponsorCount?: number | null
  readonly totalMatchCapVnd?: CsrExecutiveBriefAmountLike | null
  readonly totalVerifiedMatchedVnd?: CsrExecutiveBriefAmountLike | null
  readonly isTruncated?: boolean
  /** Bounded public scan cap disclosed when `isTruncated === true` (defaults to `24`). */
  readonly scanLimit?: number | null
}

export interface CsrExecutiveBriefInput {
  /** Optional site origin; sanitized strictly to `https://give.vn` or safe `https://*.give.vn`. */
  readonly origin?: string | null
  /**
   * Optional live public CSR showcase aggregates. When `null`, `undefined`, or
   * `matchedCampaignCount <= 0`, emits clean evergreen copy without fabricating
   * `0 ₫` or unavailable metrics.
   */
  readonly stats?: CsrExecutiveBriefStats | null
}

export interface CsrCorporateWebPageJsonLdInput {
  readonly origin?: string | null
  readonly name?: string | null
  readonly description?: string | null
}

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]+/g
const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER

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

function isBriefTextSafe(text: string): boolean {
  return detectTextPiiKinds(text).length === 0 && !containsGvCode(text)
}

function sanitizeJsonLdCopy(value: string | null | undefined, fallback: string): string {
  if (typeof value !== "string") return fallback
  const collapsed = value.replace(INVISIBLE_CHARS_RE, "").replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim()
  if (!collapsed) return fallback
  return isBriefTextSafe(collapsed) ? collapsed : fallback
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a safe non-PII, non-`GV` `https://<subdomain>.give.vn`.
 */
export function sanitizeCsrExecutiveBriefOrigin(origin?: string | null): string {
  return sanitizeGiveShareOrigin(origin)
}

function formatLiveStatsLine(stats: CsrExecutiveBriefStats | null | undefined): string {
  const matchedCampaignCount = parsePositiveIntOrNull(stats?.matchedCampaignCount)
  if (!stats || matchedCampaignCount === null) {
    return "- Quy trình triển khai: Chọn chiến dịch từ thiện đã xác minh, chốt hạn mức đối ứng 1:1 và lịch đối soát sao kê trong 5–7 ngày làm việc; sổ cái công khai chỉ ghi nhận theo giao dịch thực nhận."
  }

  const rawActiveCount = parseNonNegativeIntOrNull(stats.activeCampaignCount)
  const activeCampaignCount = rawActiveCount !== null ? Math.min(matchedCampaignCount, rawActiveCount) : null
  const distinctSponsorCount = parsePositiveIntOrNull(stats.distinctSponsorCount)
  const totalMatchCapVnd = parsePositiveBigIntOrNull(stats.totalMatchCapVnd)
  const totalVerifiedMatchedVnd = parsePositiveBigIntOrNull(stats.totalVerifiedMatchedVnd)
  const isTruncated = stats.isTruncated === true
  const scanLimit = parsePositiveIntOrNull(stats.scanLimit) ?? CSR_EXECUTIVE_BRIEF_DEFAULT_SCAN_LIMIT

  const detailParts: string[] = []
  if (activeCampaignCount !== null && activeCampaignCount > 0) {
    detailParts.push(`${formatGroupedInt(activeCampaignCount)} đang mở`)
  }
  if (distinctSponsorCount !== null) {
    detailParts.push(`${formatGroupedInt(distinctSponsorCount)} doanh nghiệp đồng hành`)
  }
  const detailSuffix = detailParts.length > 0 ? ` (${detailParts.join(", ")})` : ""

  const moneyParts: string[] = []
  if (totalMatchCapVnd !== null) {
    moneyParts.push(`tổng hạn mức cam kết ${formatVndSpace(totalMatchCapVnd)}`)
  }
  if (totalVerifiedMatchedVnd !== null) {
    moneyParts.push(`đã đối soát sao kê ${formatVndSpace(totalVerifiedMatchedVnd)}`)
  }
  const moneySuffix = moneyParts.length > 0 ? `, ${moneyParts.join(", ")}` : ""

  const prefix = isTruncated
    ? `- Sổ cái CSR công khai (${formatGroupedInt(scanLimit)} chiến dịch mới nhất):`
    : "- Sổ cái CSR công khai:"

  return `${prefix} Đang ghi nhận ${formatGroupedInt(matchedCampaignCount)} chiến dịch đối ứng 1:1${detailSuffix}${moneySuffix}.`
}

function assembleBriefLines(safeOrigin: string, stats: CsrExecutiveBriefStats | null | undefined): string {
  const corporateUrl = `${safeOrigin}${CSR_CORPORATE_PATH}`
  const proposalUrl = `${safeOrigin}${CSR_PROPOSAL_PATH}`

  const lines = [
    "Gửi Ban Lãnh đạo / CEO / CFO / Ban CSR: Đề xuất xem xét chương trình tài trợ đối ứng CSR 1:1 minh bạch sao kê trên Give.vn.",
    "- Dòng tiền & chi phí: 0% phí nền tảng trên tiền từ thiện, Give.vn không giữ tiền trung gian; tiền cộng đồng qua VietQR và phần đối ứng của doanh nghiệp chuyển thẳng vào tài khoản ngân hàng riêng của chiến dịch (gói phần mềm hỗ trợ vận hành CSR nếu dùng được tính riêng, tách khỏi tiền từ thiện).",
    "- Đối soát & hồ sơ: Đối soát sao kê ngân hàng công khai từng giao dịch (tách biệt cam kết đối ứng và tiền thực nhận), hỗ trợ xuất bộ chứng từ CSV/PDF và Hồ sơ minh bạch theo Nghị định 93/2021 cho báo cáo ESG và kiểm toán nội bộ.",
    formatLiveStatsLine(stats),
    `- Xem chi tiết & lập bản A4: Tổng quan chương trình (${corporateUrl}) hoặc tạo đề xuất CSR 1:1 khổ A4 trong 2 phút (${proposalUrl}).`,
    "Lưu ý: Bản tóm tắt tham khảo để trao đổi nội bộ, không kèm dữ liệu cá nhân và không phải cam kết pháp lý ràng buộc; việc hạch toán kế toán và nghĩa vụ thuế cần tham vấn bộ phận kế toán hoặc đơn vị tư vấn thuế của doanh nghiệp.",
  ]

  return lines.join("\n")
}

/**
 * Builds a concise 6-line plain-Vietnamese executive brief for HR, CSR, and
 * Brand managers to forward to CEO / CFO / Ban CSR via Zalo, Teams, or Email.
 */
export function buildCsrExecutiveBrief(input: CsrExecutiveBriefInput = {}): string {
  const safeOrigin = sanitizeCsrExecutiveBriefOrigin(input.origin)
  const candidate = assembleBriefLines(safeOrigin, input.stats)
  if (isBriefTextSafe(candidate)) {
    return candidate
  }

  const evergreenWithOrigin = assembleBriefLines(safeOrigin, null)
  if (isBriefTextSafe(evergreenWithOrigin)) {
    return evergreenWithOrigin
  }

  return assembleBriefLines(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN, null)
}

/**
 * Schema.org `WebPage` + `Service` structured data for `/doanh-nghiep`.
 * Locks canonical URLs via `sanitizeGiveShareOrigin`, strips invisible/control
 * characters and fails closed to safe built-in defaults on Decree 13 PII or
 * `GV…` codes, and uses `#1208`-neutral default copy.
 */
export function buildCsrCorporateWebPageJsonLd(input: CsrCorporateWebPageJsonLdInput = {}) {
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const pageUrl = `${safeOrigin}${CSR_CORPORATE_PATH}`
  const safeName = sanitizeJsonLdCopy(input.name, CSR_CORPORATE_DEFAULT_TITLE)
  const safeDescription = sanitizeJsonLdCopy(input.description, CSR_CORPORATE_DEFAULT_DESCRIPTION)

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${pageUrl}#webpage`,
    name: safeName,
    description: safeDescription,
    url: pageUrl,
    inLanguage: "vi",
    image: `${pageUrl}/opengraph-image`,
    isPartOf: {
      "@type": "WebSite",
      name: "Give",
      url: safeOrigin,
    },
    publisher: {
      "@type": "Organization",
      name: "Give",
      url: safeOrigin,
    },
    mainEntity: {
      "@type": "Service",
      "@id": `${pageUrl}#service`,
      name: "Chương trình tài trợ đối ứng CSR 1:1 minh bạch sao kê trên Give.vn",
      serviceType: "Tài trợ đối ứng CSR 1:1 minh bạch sao kê",
      description: safeDescription,
      url: pageUrl,
      provider: {
        "@type": "Organization",
        name: "Give",
        url: safeOrigin,
      },
      areaServed: {
        "@type": "Country",
        name: "Vietnam",
      },
      audience: {
        "@type": "BusinessAudience",
        audienceType: "Doanh nghiệp và bộ phận CSR tại Việt Nam",
      },
    },
  } as const
}
