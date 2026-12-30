/**
 * Pure, client-safe builder for 1-click neutral community comment replies
 * on `/kiem-tra` results (Give v106C, DOS/Give#1448).
 *
 * STRICT INVARIANTS:
 * - Zero `server-only`, `src/server/*`, `node:*`, `@/lib/supabase`, `@/app/*`,
 *   `ai`, or `@ai-sdk/*` imports (`$0` AI Gateway spend).
 * - Strictly objective, polite, non-defamatory 3–4 line Vietnamese copy:
 *   NEVER accuses anyone of fraud or names individuals; never interpolates
 *   arbitrary user/organizer/AI free text into the comment body.
 * - Strict Decree 13 zero-PII enforcement (`detectTextPiiKinds(reply) === []`
 *   and zero `GV…` reference codes), failing closed to a generic safe reply
 *   if any PII or reference code could slip into the link.
 * - Strictly allows only `https://give.vn` or `https://*.give.vn` origin
 *   (canonicalizing `https://www.give.vn` -> `https://give.vn`) and reuses
 *   `sanitizeDeepLinkUrl` for `?url=...`, falling back cleanly to
 *   `https://give.vn/kiem-tra` for raw text, blocked links, or unsafe URLs.
 */

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { SLUG_PATTERN } from "@/lib/slug"

import { CANONICAL_GIVE_ORIGIN, MAX_LINK_URL_CHARS, sanitizeDeepLinkUrl } from "./link-target"
import type { DonorRiskBreakdown } from "./report-breakdown"
import { classifyTrafficLightVerdict } from "./traffic-light"
import { SCREENING_PILLARS, type ScreeningReport } from "./types"

export const COMMUNITY_REPLY_COPY_LABEL = "Chép nhận xét đăng bình luận"
export const COMMUNITY_REPLY_TOAST_LABEL = "nhận xét đăng bình luận"

const GIVE_HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*give\.vn$/
const GIVE_RELATIVE_CAMPAIGN_PATH_RE = /^\/?(?:chien-dich|campaigns)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/i
const SLUG_LONG_DIGITS_RE = /\d{9,}/
const GV_DEMO_CODE_RE = /(?<![\p{L}0-9-])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/iu
const GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/iu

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
  /** Optional origin override; strictly restricted to `https://give.vn` or `https://*.give.vn`. */
  origin?: string | null
}

function decodeOnceSafely(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function containsGvCode(text: string): boolean {
  return GV_DEMO_CODE_RE.test(text) || GV_RECEIPT_CODE_RE.test(text)
}

/**
 * Sanitizes an origin strictly to `https://give.vn` or `https://*.give.vn`.
 * Canonicalizes `https://www.give.vn` (and trailing root dot) to `https://give.vn`.
 * Rejects non-HTTPS, port-bearing, credential-bearing, `*.vercel.app`, localhost,
 * or third-party hosts by falling back to `https://give.vn`.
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
 * - Rejects URLs carrying `GV…` reference codes or triggering `detectTextPiiKinds`.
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

  if (typeof input.verifiedGiveCampaignSlug === "string") {
    const slug = input.verifiedGiveCampaignSlug.trim().toLowerCase()
    if (
      slug.length >= 2 &&
      slug.length <= 120 &&
      SLUG_PATTERN.test(slug) &&
      !SLUG_LONG_DIGITS_RE.test(slug) &&
      !containsGvCode(slug)
    ) {
      candidateTarget = `${CANONICAL_GIVE_ORIGIN}/chien-dich/${slug}`
    }
  }

  if (!candidateTarget && typeof input.checkedUrl === "string") {
    const trimmed = input.checkedUrl.trim()
    if (trimmed) {
      const relativeGiveMatch = GIVE_RELATIVE_CAMPAIGN_PATH_RE.exec(trimmed)
      if (relativeGiveMatch) {
        const slug = relativeGiveMatch[1].toLowerCase()
        if (slug.length >= 2 && slug.length <= 120 && !SLUG_LONG_DIGITS_RE.test(slug) && !containsGvCode(slug)) {
          candidateTarget = `${CANONICAL_GIVE_ORIGIN}/chien-dich/${slug}`
        }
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

  const decodedTarget = decodeOnceSafely(decodeOnceSafely(safeTarget))
  if (containsGvCode(safeTarget) || containsGvCode(decodedTarget)) {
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

  const candidates = [...SCREENING_PILLARS.flatMap((key) => report.pillars[key]?.signals ?? []), ...report.signals]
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
    for (const verdict of report.dosafe.verdicts) {
      if (
        verdict.flagged ||
        verdict.riskScore >= 40 ||
        verdict.riskLevel === "medium" ||
        verdict.riskLevel === "high" ||
        verdict.riskLevel === "critical"
      ) {
        count += 1
      }
    }
  }

  if (!hasAiAlertSignal && Array.isArray(report.ai.scamIndicatorsVi)) {
    for (const indicator of report.ai.scamIndicatorsVi) {
      if (indicator.trim().length > 0) count += 1
    }
  }

  if (count === 0 && Array.isArray(report.ai.decree93Gaps)) {
    for (const gap of report.ai.decree93Gaps) {
      if (gap.trim().length > 0) count += 1
    }
  }

  return count
}

function buildGenericSafeCommunityReply(safeOrigin: string): string {
  const verifiedOrigin = sanitizeCommunityReplyOrigin(safeOrigin)
  return [
    "Mình vừa chạy kiểm tra nhanh trên Give.vn để tham khảo các dấu hiệu công khai trước khi chuyển khoản.",
    "Kết quả chỉ mang tính tham khảo, không kết luận về cá nhân hay tổ chức — mọi người nên tự đối chiếu sao kê minh bạch.",
    `Mọi người có thể tự kiểm chứng tại: ${verifiedOrigin}/kiem-tra`,
  ].join("\n")
}

/**
 * Generates a polite, short (3 lines), strictly neutral & non-defamatory
 * Vietnamese comment reply ready to paste into Facebook, Threads, or Zalo
 * discussions, with a verifiable `https://give.vn/kiem-tra` link and a hard
 * Decree 13 zero-PII fail-closed post-condition.
 */
export function buildCheckerCommunityReply(input: CheckerCommunityReplyInput): string {
  const safeOrigin = sanitizeCommunityReplyOrigin(input.origin)
  const shareUrl = buildCommunityReplyShareUrl(input)
  const verdict = classifyTrafficLightVerdict(input.report)
  const incompleteSource = isIncompleteLinkSource(input.report)
  const pointsCount = countObservableCheckPoints(input.report, input.breakdown)

  let reply: string

  if (input.isVerifiedGiveCampaign && verdict.tone === "safe" && !incompleteSource && pointsCount === 0) {
    reply = [
      "Mình vừa đối chiếu nhanh trên Give.vn: chiến dịch này đã có hồ sơ công khai và sao kê minh bạch trên nền tảng.",
      "Trước khi ủng hộ, mọi người vẫn nên kiểm tra lại đúng tên tài khoản nhận tiền và tiến độ sao kê mới nhất.",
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
      "Kết quả chỉ mang tính tham khảo — trước khi chuyển khoản, mọi người vẫn nên đối chiếu đúng tên tài khoản và sao kê công khai.",
      `Mọi người có thể tự kiểm chứng lại tại: ${shareUrl}`,
    ].join("\n")
  } else {
    reply = [
      "Mình vừa chạy kiểm tra nhanh trên Give.vn: hiện chưa ghi nhận cảnh báo bất thường, nhưng vẫn còn ít dữ liệu công khai để đối chiếu đầy đủ.",
      "Kết quả chỉ mang tính tham khảo — mọi người nên hỏi thêm sao kê minh bạch và xác minh thông tin người kêu gọi trước khi chuyển khoản.",
      `Mọi người có thể tự kiểm chứng tại: ${shareUrl}`,
    ].join("\n")
  }

  if (detectTextPiiKinds(reply).length > 0 || containsGvCode(reply)) {
    return buildGenericSafeCommunityReply(safeOrigin)
  }

  return reply
}
