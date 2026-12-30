/**
 * Pure, client-safe builder for 1-click neutral community comment replies
 * on `/kiem-tra` results (Give v106C, DOS/Give#1448).
 *
 * STRICT INVARIANTS:
 * - Zero `server-only`, `src/server/*`, `node:*`, `@/lib/supabase`, `@/app/*`,
 *   `ai`, or `@ai-sdk/*` imports (`$0` AI Gateway spend).
 * - Strictly objective, polite, non-defamatory 3–4 line Vietnamese copy:
 *   NEVER accuses anyone of fraud or names individuals; never interpolates
 *   arbitrary user/organizer/AI free text into the comment body; never claims
 *   a bank statement exists unless confirmed.
 * - Strict Decree 13 zero-PII enforcement (`detectTextPiiKinds(reply) === []`
 *   and zero `GV…` reference codes), failing closed to a generic safe reply
 *   using canonical `https://give.vn/kiem-tra` if any PII or reference code
 *   could slip in.
 * - Strictly allows only `https://give.vn` or `https://*.give.vn` origin
 *   (canonicalizing `https://www.give.vn` -> `https://give.vn` and rejecting
 *   PII/`GV…`-bearing subdomains) and reuses `sanitizeDeepLinkUrl` for
 *   `?url=...`, falling back cleanly to `https://give.vn/kiem-tra` for raw
 *   text, blocked links, or unsafe URLs.
 */

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { SLUG_PATTERN } from "@/lib/slug"

import {
  CANONICAL_GIVE_ORIGIN,
  classifyLinkTarget,
  decodeUrlPartSafely,
  MAX_LINK_URL_CHARS,
  sanitizeDeepLinkUrl,
  type LinkPlatform,
} from "./link-target"
import type { DonorRiskBreakdown } from "./report-breakdown"
import { classifyTrafficLightVerdict } from "./traffic-light"
import { SCREENING_PILLARS, type ScreeningReport } from "./types"

export const COMMUNITY_REPLY_COPY_LABEL = "Chép nhận xét đăng bình luận"
export const COMMUNITY_REPLY_TOAST_LABEL = "nhận xét đăng bình luận"

const GIVE_HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*give\.vn$/
const GIVE_CAMPAIGN_PATH_RE = /^\/?(?:chien-dich|campaigns)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/|$)/i
const SLUG_LONG_DIGITS_RE = /\d{9,}/
const BARE_LONG_NUMERIC_SEGMENT_RE = /^\d{9,20}$/
const NON_SOCIAL_LONG_DIGIT_RUN_RE = /(?<!\d)\d{9,16}(?!\d)/
const VN_PHONE_OR_CCCD_DIGITS_RE = /^(?:0[35789]\d{8}|84[35789]\d{8}|02\d{8,9}|842\d{8,9}|0\d{11})$/
const GV_DEMO_CODE_RE = /(?<![\p{L}0-9])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/iu
const GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/iu

const SOCIAL_NUMERIC_ID_PLATFORMS: ReadonlySet<LinkPlatform> = new Set([
  "facebook",
  "threads",
  "x",
  "tiktok",
  "youtube",
])

const SOCIAL_NUMERIC_POST_QUERY_KEYS: ReadonlySet<string> = new Set(["story_fbid", "fbid", "id", "p", "post_id", "v"])

export interface CheckerCommunityReplyInput {
  /** Screening report produced by `/kiem-tra`. */
  report: ScreeningReport
  /** Optional 4-block donor breakdown to keep the observable check-point count aligned with the UI. */
  breakdown?: Pick<DonorRiskBreakdown, "scamRedFlags"> | null
  /** Optional checked URL (external post link or Give.vn URL) used for the verifiable `?url=...` link. */
  checkedUrl?: string | null
  /** Optional matched Give.vn campaign slug (from DB campaign lookup). */
  verifiedGiveCampaignSlug?: string | null
  /** True only when the checked item matched a verified public Give.vn campaign record. */
  isVerifiedGiveCampaign?: boolean
  /** True only when the matched Give.vn campaign has confirmed public statement data. */
  hasPublicStatement?: boolean
  /** Optional origin override; strictly restricted to `https://give.vn` or `https://*.give.vn`. */
  origin?: string | null
}

function containsGvCode(text: string): boolean {
  return GV_DEMO_CODE_RE.test(text) || GV_RECEIPT_CODE_RE.test(text)
}

function isSafeSocialNumericPostId(value: string): boolean {
  return BARE_LONG_NUMERIC_SEGMENT_RE.test(value) && !VN_PHONE_OR_CCCD_DIGITS_RE.test(value)
}

function isValidSafeCampaignSlug(slug: string): boolean {
  return (
    slug.length >= 2 &&
    slug.length <= 120 &&
    SLUG_PATTERN.test(slug) &&
    !SLUG_LONG_DIGITS_RE.test(slug) &&
    !containsGvCode(slug)
  )
}

function hasDecodedTargetUrlPii(safeTargetUrl: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(safeTargetUrl)
  } catch {
    return true
  }

  const targetInfo = classifyLinkTarget(safeTargetUrl)
  if (!targetInfo) return true

  const isSocialPlatform = SOCIAL_NUMERIC_ID_PLATFORMS.has(targetInfo.platform)

  // Check decoded hostname
  const decodedHost = decodeUrlPartSafely(parsed.hostname)
  if (detectTextPiiKinds(decodedHost).length > 0 || containsGvCode(decodedHost)) {
    return true
  }

  // Enforce Give campaign slug digit/GV guards even when supplied as a full URL
  if (targetInfo.platform === "give") {
    const campaignMatch = GIVE_CAMPAIGN_PATH_RE.exec(decodeUrlPartSafely(parsed.pathname))
    if (campaignMatch && !isValidSafeCampaignSlug(campaignMatch[1].toLowerCase())) {
      return true
    }
  }

  // Check every decoded path segment before percent-encoding can mask lookbehinds
  for (const rawSegment of parsed.pathname.split("/")) {
    if (!rawSegment) continue
    const decodedSegment = decodeUrlPartSafely(rawSegment)
    if (containsGvCode(decodedSegment)) return true
    if (isSocialPlatform && isSafeSocialNumericPostId(decodedSegment)) {
      continue
    }
    if (!isSocialPlatform && NON_SOCIAL_LONG_DIGIT_RUN_RE.test(decodedSegment)) {
      return true
    }
    if (detectTextPiiKinds(decodedSegment).length > 0) {
      return true
    }
  }

  // Check every decoded query parameter key & value before percent-encoding
  for (const [rawKey, rawValue] of parsed.searchParams.entries()) {
    const decodedKey = decodeUrlPartSafely(rawKey)
    const decodedValue = decodeUrlPartSafely(rawValue)
    if (containsGvCode(decodedKey) || containsGvCode(decodedValue)) return true
    if (detectTextPiiKinds(decodedKey).length > 0) return true
    if (
      isSocialPlatform &&
      SOCIAL_NUMERIC_POST_QUERY_KEYS.has(decodedKey.toLowerCase()) &&
      isSafeSocialNumericPostId(decodedValue)
    ) {
      continue
    }
    if (!isSocialPlatform && NON_SOCIAL_LONG_DIGIT_RUN_RE.test(decodedValue)) {
      return true
    }
    if (detectTextPiiKinds(decodedValue).length > 0) {
      return true
    }
  }

  // Check decoded hash fragment
  if (parsed.hash) {
    const decodedHash = decodeUrlPartSafely(parsed.hash)
    if (
      containsGvCode(decodedHash) ||
      (!isSocialPlatform && NON_SOCIAL_LONG_DIGIT_RUN_RE.test(decodedHash)) ||
      detectTextPiiKinds(decodedHash).length > 0
    ) {
      return true
    }
  }

  return false
}

/**
 * Sanitizes an origin strictly to `https://give.vn` or `https://*.give.vn`.
 * Canonicalizes `https://www.give.vn` (and trailing root dot) to `https://give.vn`.
 * Rejects non-HTTPS, port-bearing, credential-bearing, `*.vercel.app`, localhost,
 * numeric (`>= 9`-digit) or PII/`GV…`-bearing subdomains, or third-party hosts by
 * falling back to `https://give.vn`.
 */
export function sanitizeCommunityReplyOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return CANONICAL_GIVE_ORIGIN
  const trimmed = origin.trim()
  if (!trimmed) return CANONICAL_GIVE_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:") return CANONICAL_GIVE_ORIGIN
    if (parsed.port !== "" || parsed.username !== "" || parsed.password !== "") return CANONICAL_GIVE_ORIGIN
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "")
    if (!GIVE_HOSTNAME_RE.test(host)) return CANONICAL_GIVE_ORIGIN
    if (SLUG_LONG_DIGITS_RE.test(host) || detectTextPiiKinds(host).length > 0 || containsGvCode(host)) {
      return CANONICAL_GIVE_ORIGIN
    }
    if (host === "www.give.vn") return CANONICAL_GIVE_ORIGIN
    return `https://${host}`
  } catch {
    return CANONICAL_GIVE_ORIGIN
  }
}

/**
 * Builds the verifiable `/kiem-tra` share URL embedded at the end of a
 * community comment reply:
 * - Strictly restricts origin to `https://give.vn` or `https://*.give.vn`.
 * - Reuses `sanitizeDeepLinkUrl` to strip PII/credential query params and reject
 *   unsafe schemes, internal hosts, or embedded path PII.
 * - Rejects invalid/9+-digit campaign slugs immediately (never falling through
 *   to `checkedUrl`), rejects decoded path/query/hash PII and `GV…` codes even
 *   when percent-encoded, and verifies `detectTextPiiKinds(shareUrl) === []`.
 * - Falls back cleanly to `<safeOrigin>/kiem-tra` for raw text, phone/bank-only
 *   checks, blocked links, or unsafe URLs.
 */
export function buildCommunityReplyShareUrl(
  input: Pick<CheckerCommunityReplyInput, "report" | "checkedUrl" | "verifiedGiveCampaignSlug" | "origin">
): string {
  const safeOrigin = sanitizeCommunityReplyOrigin(input.origin)
  const fallback = `${safeOrigin}/kiem-tra`

  if (input.report.linkInspection?.fetchStatus === "blocked") {
    return fallback
  }

  let candidateTarget = ""

  if (typeof input.verifiedGiveCampaignSlug === "string" && input.verifiedGiveCampaignSlug.trim() !== "") {
    const slug = input.verifiedGiveCampaignSlug.trim().toLowerCase()
    if (!isValidSafeCampaignSlug(slug)) {
      return fallback
    }
    candidateTarget = `${CANONICAL_GIVE_ORIGIN}/chien-dich/${slug}`
  } else if (typeof input.checkedUrl === "string") {
    const trimmed = input.checkedUrl.trim()
    if (trimmed) {
      const relativeGiveMatch = /^\/?(?:chien-dich|campaigns)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/i.exec(trimmed)
      if (relativeGiveMatch) {
        const slug = relativeGiveMatch[1].toLowerCase()
        if (!isValidSafeCampaignSlug(slug)) {
          return fallback
        }
        candidateTarget = `${CANONICAL_GIVE_ORIGIN}/chien-dich/${slug}`
      } else {
        candidateTarget = trimmed
      }
    }
  }

  if (!candidateTarget) {
    return fallback
  }

  const safeTarget = sanitizeDeepLinkUrl(candidateTarget)
  if (!safeTarget) {
    return fallback
  }

  const decodedTarget = decodeUrlPartSafely(safeTarget)
  if (containsGvCode(safeTarget) || containsGvCode(decodedTarget) || hasDecodedTargetUrlPii(safeTarget)) {
    return fallback
  }

  const shareUrl = `${fallback}?url=${encodeURIComponent(safeTarget)}`
  if (shareUrl.length > MAX_LINK_URL_CHARS) {
    return fallback
  }

  if (detectTextPiiKinds(shareUrl).length > 0 || containsGvCode(shareUrl)) {
    return fallback
  }

  return shareUrl
}

function isIncompleteLinkSource(report: ScreeningReport): boolean {
  const link = report.linkInspection
  if (!link) return false
  if (
    link.fetchStatus === "login_wall" ||
    link.fetchStatus === "blocked" ||
    link.fetchStatus === "timeout" ||
    link.fetchStatus === "error"
  ) {
    return true
  }
  return link.truncated === true && (link.fetchStatus === "fetched" || link.fetchStatus === "oembed")
}

function hasPassingSignal(report: ScreeningReport, signalId: string): boolean {
  const candidates = [
    ...SCREENING_PILLARS.flatMap((key) => report.pillars?.[key]?.signals ?? []),
    ...(report.signals ?? []),
  ]
  return candidates.some((signal) => signal.id === signalId && signal.severity === "pass")
}

function countObservableCheckPoints(
  report: ScreeningReport,
  breakdown?: Pick<DonorRiskBreakdown, "scamRedFlags"> | null
): number {
  if (breakdown && Array.isArray(breakdown.scamRedFlags)) {
    return breakdown.scamRedFlags.length
  }

  const seenIds = new Set<string>()
  let count = 0
  let hasDosafeAlertSignal = false
  let hasAiAlertSignal = false

  const candidates = [
    ...SCREENING_PILLARS.flatMap((key) => report.pillars?.[key]?.signals ?? []),
    ...(report.signals ?? []),
  ]
  for (const signal of candidates) {
    if (signal.severity !== "flag" && signal.severity !== "warn") continue
    const dedupeKey = `${signal.id}:${signal.titleVi}`
    if (seenIds.has(dedupeKey)) continue
    seenIds.add(dedupeKey)
    count += 1
    if (signal.source === "dosafe") hasDosafeAlertSignal = true
    if (signal.source === "ai") hasAiAlertSignal = true
  }

  if (!hasDosafeAlertSignal) {
    for (const verdict of report.dosafe?.verdicts ?? []) {
      if (
        verdict.flagged ||
        verdict.clusterLinked ||
        verdict.riskScore >= 40 ||
        verdict.riskLevel === "medium" ||
        verdict.riskLevel === "high" ||
        verdict.riskLevel === "critical"
      ) {
        count += 1
      }
    }
  }

  if (!hasAiAlertSignal && Array.isArray(report.ai?.scamIndicatorsVi)) {
    for (const indicator of report.ai.scamIndicatorsVi) {
      if (typeof indicator === "string" && indicator.trim().length > 0) count += 1
    }
  }

  if (count === 0 && Array.isArray(report.ai?.decree93Gaps)) {
    for (const gap of report.ai.decree93Gaps) {
      if (typeof gap === "string" && gap.trim().length > 0) count += 1
    }
  }

  return count
}

function normalizeReportForClassifier(report: ScreeningReport): ScreeningReport {
  const defaultPillar = (pillar: (typeof SCREENING_PILLARS)[number]) => ({
    pillar,
    labelVi: "",
    score: 0,
    level: "low" as const,
    checked: false,
    signals: [],
  })
  const hasValidDosafeVerdicts = Array.isArray(report.dosafe?.verdicts)
  return {
    ...report,
    pillars: {
      phone: report.pillars?.phone
        ? {
            ...report.pillars.phone,
            signals: Array.isArray(report.pillars.phone.signals) ? report.pillars.phone.signals : [],
          }
        : defaultPillar("phone"),
      bank_account: report.pillars?.bank_account
        ? {
            ...report.pillars.bank_account,
            signals: Array.isArray(report.pillars.bank_account.signals) ? report.pillars.bank_account.signals : [],
          }
        : defaultPillar("bank_account"),
      organizer: report.pillars?.organizer
        ? {
            ...report.pillars.organizer,
            signals: Array.isArray(report.pillars.organizer.signals) ? report.pillars.organizer.signals : [],
          }
        : defaultPillar("organizer"),
      campaign_content: report.pillars?.campaign_content
        ? {
            ...report.pillars.campaign_content,
            signals: Array.isArray(report.pillars.campaign_content.signals)
              ? report.pillars.campaign_content.signals
              : [],
          }
        : defaultPillar("campaign_content"),
    },
    signals: Array.isArray(report.signals) ? report.signals : [],
    dosafe: {
      // Fail closed when `dosafe.verdicts` is missing/corrupted so a degraded
      // payload can never classify as a green `"safe"` verdict.
      status: hasValidDosafeVerdicts ? (report.dosafe?.status ?? "unavailable") : "unavailable",
      verdicts: hasValidDosafeVerdicts ? report.dosafe.verdicts : [],
    },
    ai: report.ai ?? { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
  }
}

function buildGenericSafeCommunityReply(): string {
  return [
    "Mình vừa chạy kiểm tra nhanh trên Give.vn để tham khảo các dấu hiệu công khai trước khi chuyển khoản.",
    "Kết quả chỉ mang tính tham khảo, không kết luận về cá nhân hay tổ chức. Mọi người nên tự đối chiếu sao kê minh bạch.",
    `Mọi người có thể tự kiểm chứng tại: ${CANONICAL_GIVE_ORIGIN}/kiem-tra`,
  ].join("\n")
}

/**
 * Generates a polite, short (3 lines), strictly neutral & non-defamatory
 * Vietnamese comment reply ready to paste into Facebook, Threads, or Zalo
 * discussions, with a verifiable `https://give.vn/kiem-tra` link and a hard
 * Decree 13 zero-PII fail-closed post-condition.
 */
export function buildCheckerCommunityReply(input: CheckerCommunityReplyInput): string {
  const safeReport = normalizeReportForClassifier(input.report)
  const shareUrl = buildCommunityReplyShareUrl({ ...input, report: safeReport })
  const verdict = classifyTrafficLightVerdict(safeReport)
  const incompleteSource = isIncompleteLinkSource(safeReport)
  const pointsCount = countObservableCheckPoints(safeReport, input.breakdown)
  const hasConfirmedStatement =
    Boolean(input.hasPublicStatement) || hasPassingSignal(safeReport, "organizer-statement-fresh")

  let reply: string

  if (input.isVerifiedGiveCampaign && verdict.tone === "safe" && !incompleteSource && pointsCount === 0) {
    reply = hasConfirmedStatement
      ? [
          "Mình vừa đối chiếu nhanh trên Give.vn: chiến dịch này đã có hồ sơ công khai và sao kê minh bạch trên nền tảng.",
          "Trước khi ủng hộ, mọi người vẫn nên kiểm tra lại đúng tên tài khoản nhận tiền và tiến độ sao kê mới nhất.",
          `Mọi người có thể tự kiểm chứng trực tiếp tại: ${shareUrl}`,
        ].join("\n")
      : [
          "Mình vừa đối chiếu nhanh trên Give.vn: chiến dịch này có hồ sơ công khai của đơn vị đã xác minh trên nền tảng.",
          "Trước khi ủng hộ, mọi người vẫn nên kiểm tra lại đúng tên tài khoản nhận tiền và theo dõi cập nhật sao kê công khai.",
          `Mọi người có thể tự kiểm chứng trực tiếp tại: ${shareUrl}`,
        ].join("\n")
  } else if (incompleteSource) {
    if (pointsCount > 0 || verdict.tone === "danger" || verdict.tone === "warning") {
      const countPhrase = pointsCount > 0 ? `có ${pointsCount} điểm cần lưu ý` : "có một số điểm cần xác minh thêm"
      reply = [
        `Mình vừa chạy kiểm tra nhanh bài viết này trên Give.vn: hệ thống chưa đọc hết nội dung gốc và ghi nhận ${countPhrase} trước khi chuyển khoản.`,
        "Kết quả chỉ mang tính tham khảo từ dữ liệu công khai, không kết luận về cá nhân hay tổ chức đăng bài.",
        `Mọi người nên xem kỹ sao kê công khai và tự kiểm chứng tại: ${shareUrl}`,
      ].join("\n")
    } else if (safeReport.linkInspection?.fetchStatus === "blocked") {
      reply = [
        "Mình vừa chạy kiểm tra nhanh trên Give.vn: hệ thống tự động chưa thể truy cập nội dung từ đường dẫn này.",
        "Vì chưa đủ dữ liệu công khai, đây chỉ là bước đối chiếu tham khảo và chưa thể kết luận về độ tin cậy.",
        `Mọi người nên tự xem kỹ thông tin xác thực, sao kê minh bạch và kiểm chứng tại: ${shareUrl}`,
      ].join("\n")
    } else {
      reply = [
        "Mình vừa chạy kiểm tra nhanh bài viết này trên Give.vn: hệ thống tự động chưa đọc hết được nội dung gốc (do giới hạn hiển thị hoặc yêu cầu đăng nhập).",
        "Vì chưa đủ dữ liệu công khai, đây chỉ là bước đối chiếu tham khảo và chưa thể kết luận về độ tin cậy.",
        `Mọi người nên tự xem kỹ thông tin xác thực, sao kê minh bạch và kiểm chứng tại: ${shareUrl}`,
      ].join("\n")
    }
  } else if (verdict.tone === "danger" || verdict.tone === "warning" || pointsCount > 0) {
    const countPhrase = pointsCount > 0 ? `có ${pointsCount} điểm cần lưu ý` : "có một số điểm cần lưu ý"
    reply = [
      `Mình vừa chạy kiểm tra nhanh bài viết này trên Give.vn: đã đối chiếu các dấu hiệu công khai, ${countPhrase} trước khi chuyển khoản.`,
      "Kết quả chỉ mang tính tham khảo từ dữ liệu công khai, không kết luận về cá nhân hay tổ chức đăng bài.",
      `Mọi người nên đối chiếu thêm sao kê minh bạch và tự kiểm chứng tại: ${shareUrl}`,
    ].join("\n")
  } else if (verdict.tone === "safe") {
    reply = [
      "Mình vừa chạy kiểm tra nhanh trên Give.vn: các dấu hiệu công khai hiện chưa ghi nhận điểm bất thường.",
      "Kết quả chỉ mang tính tham khảo. Trước khi chuyển khoản, mọi người vẫn nên đối chiếu đúng tên tài khoản và sao kê công khai.",
      `Mọi người có thể tự kiểm chứng lại tại: ${shareUrl}`,
    ].join("\n")
  } else if (verdict.dosafeDegraded) {
    reply = [
      "Mình vừa chạy kiểm tra nhanh trên Give.vn: một phần nguồn đối chiếu cảnh báo tạm thời chưa phản hồi nên chưa thể kết luận.",
      "Kết quả hiện chỉ mang tính tham khảo. Mọi người nên tự xác minh kỹ sao kê minh bạch và thông tin người kêu gọi trước khi chuyển khoản.",
      `Mọi người có thể tự kiểm chứng tại: ${shareUrl}`,
    ].join("\n")
  } else {
    reply = [
      "Mình vừa chạy kiểm tra nhanh trên Give.vn: hiện chưa ghi nhận cảnh báo bất thường, nhưng vẫn còn ít dữ liệu công khai để đối chiếu đầy đủ.",
      "Kết quả chỉ mang tính tham khảo. Mọi người nên hỏi thêm sao kê minh bạch và xác minh thông tin người kêu gọi trước khi chuyển khoản.",
      `Mọi người có thể tự kiểm chứng tại: ${shareUrl}`,
    ].join("\n")
  }

  if (detectTextPiiKinds(reply).length > 0 || containsGvCode(reply)) {
    return buildGenericSafeCommunityReply()
  }

  return reply
}
