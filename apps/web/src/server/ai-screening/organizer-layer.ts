import "server-only"

import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  formatDosafeEntityTypeVi,
  maskPhoneForDisplay,
  PILLAR_LABELS_VI,
  riskLevelFromScore,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningInput,
} from "@/lib/ai-screening/types"

import type { GiveDbCrossCheckResult } from "./db-crosscheck"

const MS_PER_DAY = 24 * 60 * 60 * 1000
const STATEMENT_FRESH_DAYS = 14
const STATEMENT_STALE_DAYS = 30
const MAX_SOCIAL_URL_CHARS = 2_048
const MAX_HOSTNAME_CHARS = 253

const VALID_PUBLIC_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i
const RESERVED_LOCAL_TLD_RE = /\.(?:localhost|local|internal|home\.arpa|lan|arpa)$/i
const SOCIAL_HANDLE_RE = /^[a-zA-Z0-9._-]{1,80}$/
const TELEGRAM_USERNAME_RE = /^[a-zA-Z][a-zA-Z0-9_]{2,63}$/
const VN_PHONE_HANDLE_RE = /^(?:\+?84|0)(?:3|5|7|8|9)\d{8}$/
const EMBEDDED_VN_PHONE_RE = /(?<![A-Z0-9])(?:\+?84|0)[\s._-]*(?:3|5|7|8|9)(?:[\s._-]*\d){8}(?![A-Z0-9])/gi

const FACEBOOK_REDIRECTOR_HOSTS = new Set(["l.facebook.com", "lm.facebook.com"])
const FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "fb.com",
  "fb.me",
  "m.facebook.com",
  "mbasic.facebook.com",
  "mobile.facebook.com",
  "touch.facebook.com",
  "web.facebook.com",
])
const FACEBOOK_RESERVED_ROOTS = new Set([
  "login",
  "login.php",
  "share",
  "sharer",
  "sharer.php",
  "watch",
  "reel",
  "reels",
  "stories",
  "story.php",
  "photo",
  "photo.php",
  "permalink.php",
  "help",
  "privacy",
  "terms",
  "policies",
  "marketplace",
  "events",
  "hashtag",
  "search",
  "gaming",
  "fundraisers",
  "donate",
  "dialog",
  "plugins",
  "tr",
  "l.php",
  "home.php",
  "notifications",
  "messages",
])

const TELEGRAM_HOSTS = new Set(["t.me", "telegram.me", "telegram.dog"])
const TELEGRAM_RESERVED_ROOTS = new Set([
  "joinchat",
  "addstickers",
  "addtheme",
  "addemoji",
  "addlist",
  "share",
  "iv",
  "proxy",
  "socks",
  "setlanguage",
  "bg",
  "c",
  "contact",
  "login",
  "giftcode",
  "boost",
  "nft",
])

const THREADS_HOSTS = new Set(["threads.net", "threads.com", "m.threads.net", "m.threads.com"])
const THREADS_RESERVED_ROOTS = new Set([
  "login",
  "signup",
  "search",
  "explore",
  "activity",
  "settings",
  "privacy",
  "terms",
  "help",
  "about",
  "t",
  "intent",
  "download",
])

const X_HOSTS = new Set(["x.com", "twitter.com", "m.x.com", "mobile.x.com", "mobile.twitter.com", "m.twitter.com"])
const X_RESERVED_ROOTS = new Set([
  "home",
  "explore",
  "search",
  "notifications",
  "messages",
  "i",
  "intent",
  "settings",
  "compose",
  "login",
  "logout",
  "signup",
  "tos",
  "privacy",
  "help",
  "about",
  "hashtag",
  "share",
  "download",
  "jobs",
  "lists",
  "communities",
  "bookmarks",
  "spaces",
  "status",
])

const TIKTOK_HOSTS = new Set(["tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"])
const ZALO_RESERVED_ROOTS = new Set([
  "pc",
  "app",
  "download",
  "login",
  "help",
  "privacy",
  "terms",
  "about",
  "policy",
  "security",
  "support",
])
const ZALO_OA_RESERVED_ROOTS = new Set(["home", "manage", "login", "about", "help", "privacy", "terms"])

const SHARED_SOCIAL_PLATFORM_DOMAINS = new Set([
  "threads.net",
  "threads.com",
  "m.threads.net",
  "m.threads.com",
  "x.com",
  "twitter.com",
  "m.x.com",
  "mobile.x.com",
  "mobile.twitter.com",
  "m.twitter.com",
  "tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "zalo.me",
  "oa.zalo.me",
  "chat.zalo.me",
])

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

function decodePathSegmentSafely(segment: string | undefined): string | null {
  if (!segment) return null
  try {
    const decoded = decodeURIComponent(segment).trim()
    if (!decoded || /[\s\u0000-\u001f\u007f<>]/.test(decoded)) return null
    return decoded
  } catch {
    return null
  }
}

function normalizeSocialHandle(raw: string): string | null {
  const cleaned = raw.replace(/^@+/, "").trim()
  if (!cleaned || !SOCIAL_HANDLE_RE.test(cleaned)) return null
  return cleaned
}

function isVnPhoneHandle(raw: string): boolean {
  const compact = raw.replace(/^@+/, "").replace(/[._-]/g, "").trim()
  return VN_PHONE_HANDLE_RE.test(compact)
}

function maskIfVnPhone(raw: string): string {
  const compact = raw.replace(/^@+/, "").replace(/[._-]/g, "").trim()
  if (VN_PHONE_HANDLE_RE.test(compact)) {
    return maskPhoneForDisplay(compact)
  }
  return raw
}

function maskEmbeddedVnPhonesInDisplay(raw: string): string {
  return raw.replace(EMBEDDED_VN_PHONE_RE, (match) => maskPhoneForDisplay(match))
}

export type SocialPlatformKind = "facebook" | "telegram" | "threads" | "x" | "tiktok" | "zalo" | "website"

export interface ParsedSocialTarget {
  entityType: "facebook" | "telegram" | "domain"
  entityId: string
  platform?: SocialPlatformKind
  platformLabelVi?: string
  handle?: string
}

/**
 * Extracts a DOSafe-compatible entity (`facebook`, `telegram`, or `domain`)
 * plus normalized platform/profile metadata from an organizer-supplied social
 * link. Rejects malformed URLs, unsafe schemes, root paths, and reserved
 * non-profile paths so they are never misclassified as organizer handles.
 */
export function parseOrganizerSocialTarget(socialUrl: string | null | undefined): ParsedSocialTarget | null {
  if (!socialUrl) return null
  const trimmed = socialUrl.trim()
  if (!trimmed || trimmed.length > MAX_SOCIAL_URL_CHARS) return null
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null

  // Reject explicit non-HTTP(S) schemes (e.g. javascript:, data:, mailto:, ftp:)
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null
  }

  let parsed: URL
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    parsed = new URL(withProtocol)
  } catch {
    return null
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null
  if (parsed.username || parsed.password) return null

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "")
  if (
    !host ||
    host.length > MAX_HOSTNAME_CHARS ||
    !VALID_PUBLIC_DOMAIN_RE.test(host) ||
    RESERVED_LOCAL_TLD_RE.test(host)
  ) {
    return null
  }

  if (FACEBOOK_REDIRECTOR_HOSTS.has(host) || host === "chat.zalo.me") {
    return null
  }

  const rawSegments = parsed.pathname.split("/").filter(Boolean)

  // 1. Facebook
  if (FACEBOOK_HOSTS.has(host)) {
    const firstSegment = decodePathSegmentSafely(rawSegments[0])
    const firstLower = firstSegment?.toLowerCase()
    if (!firstSegment || !firstLower) return null
    if (firstLower === "profile.php") {
      const profileId = parsed.searchParams.get("id")?.trim()
      if (profileId && SOCIAL_HANDLE_RE.test(profileId) && !isVnPhoneHandle(profileId)) {
        return {
          entityType: "facebook",
          entityId: profileId,
          platform: "facebook",
          platformLabelVi: "Facebook",
          handle: profileId,
        }
      }
      return null
    }
    if (firstLower === "groups" || firstLower === "pg") {
      const seg1 = decodePathSegmentSafely(rawSegments[1])
      const target = seg1 ? normalizeSocialHandle(seg1) : null
      if (!target || isVnPhoneHandle(target)) return null
      return {
        entityType: "facebook",
        entityId: target,
        platform: "facebook",
        platformLabelVi: "Facebook",
        handle: target,
      }
    }
    if (firstLower === "people") {
      // Only decode the numeric ID segment (rawSegments[2]); display name in rawSegments[1] may contain %20.
      const seg2 = decodePathSegmentSafely(rawSegments[2])
      const idSeg = seg2 ? normalizeSocialHandle(seg2) : null
      if (!idSeg || isVnPhoneHandle(idSeg)) return null
      return {
        entityType: "facebook",
        entityId: idSeg,
        platform: "facebook",
        platformLabelVi: "Facebook",
        handle: idSeg,
      }
    }
    if (firstLower === "pages") {
      // Handle /pages/category/<Category>/<PageSlug> as well as /pages/<Display%20Name>/<PageId>.
      const secondLower = decodePathSegmentSafely(rawSegments[1])?.toLowerCase()
      const targetRaw =
        secondLower === "category"
          ? decodePathSegmentSafely(rawSegments[3])
          : (decodePathSegmentSafely(rawSegments[2]) ?? decodePathSegmentSafely(rawSegments[1]))
      const target = targetRaw ? normalizeSocialHandle(targetRaw) : null
      if (!target || isVnPhoneHandle(target)) return null
      return {
        entityType: "facebook",
        entityId: target,
        platform: "facebook",
        platformLabelVi: "Facebook",
        handle: target,
      }
    }
    if (FACEBOOK_RESERVED_ROOTS.has(firstLower)) return null
    const fbHandle = normalizeSocialHandle(firstSegment)
    if (!fbHandle || isVnPhoneHandle(fbHandle)) return null
    return {
      entityType: "facebook",
      entityId: fbHandle,
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: fbHandle,
    }
  }

  // 2. Telegram
  if (TELEGRAM_HOSTS.has(host)) {
    const firstSegment = decodePathSegmentSafely(rawSegments[0])
    const firstLower = firstSegment?.toLowerCase()
    if (!firstSegment || !firstLower) return null
    if (firstSegment.startsWith("+")) return null
    const rawTarget = firstLower === "s" ? decodePathSegmentSafely(rawSegments[1]) : firstSegment
    if (!rawTarget) return null
    if (firstLower !== "s" && TELEGRAM_RESERVED_ROOTS.has(firstLower)) return null
    const username = rawTarget.replace(/^@+/, "")
    if (!TELEGRAM_USERNAME_RE.test(username)) return null
    return {
      entityType: "telegram",
      entityId: username,
      platform: "telegram",
      platformLabelVi: "Telegram",
      handle: `@${username}`,
    }
  }

  // 3. Threads (threads.net / threads.com)
  if (THREADS_HOSTS.has(host)) {
    const firstSegment = decodePathSegmentSafely(rawSegments[0])
    const firstLower = firstSegment?.toLowerCase()
    if (!firstSegment || !firstLower) return null
    const isExplicitAt = firstSegment.startsWith("@")
    if (!isExplicitAt && THREADS_RESERVED_ROOTS.has(firstLower)) return null
    const handle = normalizeSocialHandle(firstSegment)
    if (!handle) return null
    const canonicalDomain = host.endsWith("threads.com") ? "threads.com" : "threads.net"
    return {
      entityType: "domain",
      entityId: canonicalDomain,
      platform: "threads",
      platformLabelVi: "Threads",
      handle: `@${maskIfVnPhone(handle)}`,
    }
  }

  // 4. X / Twitter (x.com / twitter.com)
  if (X_HOSTS.has(host)) {
    const firstSegment = decodePathSegmentSafely(rawSegments[0])
    const firstLower = firstSegment?.toLowerCase()
    if (!firstSegment || !firstLower) return null
    if (!firstSegment.startsWith("@") && X_RESERVED_ROOTS.has(firstLower)) return null
    const handle = normalizeSocialHandle(firstSegment)
    if (!handle) return null
    const canonicalDomain = host.endsWith("twitter.com") ? "twitter.com" : "x.com"
    return {
      entityType: "domain",
      entityId: canonicalDomain,
      platform: "x",
      platformLabelVi: "X (Twitter)",
      handle: `@${maskIfVnPhone(handle)}`,
    }
  }

  // 5. TikTok (tiktok.com — profiles strictly start with /@handle)
  if (TIKTOK_HOSTS.has(host)) {
    if (host === "vm.tiktok.com" || host === "vt.tiktok.com") return null
    const firstSegment = decodePathSegmentSafely(rawSegments[0])
    if (!firstSegment || !firstSegment.startsWith("@")) return null
    const handle = normalizeSocialHandle(firstSegment)
    if (!handle || handle.length < 2) return null
    return {
      entityType: "domain",
      entityId: "tiktok.com",
      platform: "tiktok",
      platformLabelVi: "TikTok",
      handle: `@${maskIfVnPhone(handle)}`,
    }
  }

  // 6. Zalo (zalo.me / oa.zalo.me)
  if (host === "zalo.me") {
    const firstSegment = decodePathSegmentSafely(rawSegments[0])
    const firstLower = firstSegment?.toLowerCase()
    if (!firstSegment || !firstLower) return null
    if (ZALO_RESERVED_ROOTS.has(firstLower)) return null
    if (firstLower === "g" || firstLower === "s") {
      const seg1 = decodePathSegmentSafely(rawSegments[1])
      if (!seg1) return null
      if (isVnPhoneHandle(seg1)) {
        return {
          entityType: "domain",
          entityId: "zalo.me",
          platform: "zalo",
          platformLabelVi: "Zalo",
          handle: `${firstLower}/${maskIfVnPhone(seg1)}`,
        }
      }
      const subId = normalizeSocialHandle(seg1)
      if (!subId) return null
      return {
        entityType: "domain",
        entityId: "zalo.me",
        platform: "zalo",
        platformLabelVi: "Zalo",
        handle: `${firstLower}/${subId}`,
      }
    }
    if (isVnPhoneHandle(firstSegment)) {
      return {
        entityType: "domain",
        entityId: "zalo.me",
        platform: "zalo",
        platformLabelVi: "Zalo",
        handle: maskIfVnPhone(firstSegment),
      }
    }
    const zaloHandle = normalizeSocialHandle(firstSegment)
    if (!zaloHandle) return null
    return {
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: zaloHandle,
    }
  }

  if (host === "oa.zalo.me") {
    const firstSegment = decodePathSegmentSafely(rawSegments[0])
    const firstLower = firstSegment?.toLowerCase()
    if (!firstSegment || !firstLower) return null
    if (ZALO_OA_RESERVED_ROOTS.has(firstLower)) return null
    if (isVnPhoneHandle(firstSegment)) {
      return {
        entityType: "domain",
        entityId: "oa.zalo.me",
        platform: "zalo",
        platformLabelVi: "Zalo OA",
        handle: maskIfVnPhone(firstSegment),
      }
    }
    const oaId = normalizeSocialHandle(firstSegment)
    if (!oaId) return null
    return {
      entityType: "domain",
      entityId: "oa.zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo OA",
      handle: oaId,
    }
  }

  // 7. General public website domain (host is the target; arbitrary URL path segments do not disqualify domain checks)
  return {
    entityType: "domain",
    entityId: host,
    platform: "website",
    platformLabelVi: "Website",
  }
}

export function evaluateOrganizerLayer(
  input: ScreeningInput,
  dbCheck: GiveDbCrossCheckResult["organizer"],
  dosafeVerdicts: readonly DosafeEntityVerdict[] = [],
  nowMs = Date.now()
): PillarSummary {
  const signals: RiskSignal[] = []
  let score = 0

  const verificationStatus = (input.organizerVerificationStatus ?? dbCheck.verificationStatus ?? "")
    .trim()
    .toLowerCase()
  const organizerKind = (input.organizerKind ?? dbCheck.kind ?? "").trim().toLowerCase()
  const statementFreshnessIso = input.statementFreshness ?? dbCheck.lastStatementAt ?? null
  const socialTarget = parseOrganizerSocialTarget(input.socialUrl)

  // Note: Do NOT include `socialTarget` alone in `checked` — a parseable social URL
  // without a DOSafe verdict or organizer record must never mark the pillar checked
  // with score 0 (which would cause false-safe all-clears or dilute risky phone/bank scores).
  const checked = Boolean(
    input.organizerName?.trim() ||
    input.organizerLegalName?.trim() ||
    input.organizerHandle?.trim() ||
    verificationStatus ||
    organizerKind ||
    statementFreshnessIso ||
    dbCheck.haltedCampaignCount > 0 ||
    dbCheck.openReportCount > 0 ||
    dbCheck.actionedReportCount > 0 ||
    dosafeVerdicts.length > 0
  )

  // 1. Verification status
  if (verificationStatus === "verified") {
    signals.push({
      id: "organizer-verified",
      pillar: "organizer",
      severity: "pass",
      titleVi: "Người tổ chức đã xác minh danh tính trên Give",
      detailVi: "Hồ sơ người tổ chức đã hoàn tất quy trình xác minh pháp lý trên nền tảng.",
      source: "rules",
    })
  } else if (verificationStatus === "pending") {
    score += 18
    signals.push({
      id: "organizer-pending-verification",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Hồ sơ người tổ chức đang chờ xác minh",
      detailVi: "Danh tính pháp lý của người tổ chức vẫn đang trong hàng chờ thẩm định.",
      source: "rules",
    })
  } else if (verificationStatus === "unverified") {
    score += 28
    signals.push({
      id: "organizer-unverified",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Người tổ chức chưa xác minh danh tính",
      detailVi: "Chưa có xác nhận danh tính pháp lý trên Give; người ủng hộ nên kiểm chứng thêm qua kênh chính thống.",
      source: "rules",
    })
  } else if (verificationStatus === "rejected") {
    score += 50
    signals.push({
      id: "organizer-rejected",
      pillar: "organizer",
      severity: "flag",
      titleVi: "Hồ sơ người tổ chức từng bị từ chối xác minh",
      detailVi: "Hồ sơ xác minh danh tính hiện ở trạng thái bị từ chối.",
      source: "rules",
    })
  }

  // 2. Organizer kind context
  if (organizerKind === "organization") {
    if (verificationStatus === "verified") {
      signals.push({
        id: "organizer-kind-organization",
        pillar: "organizer",
        severity: "pass",
        titleVi: "Đơn vị đứng ra vận động là tổ chức có pháp nhân",
        detailVi: "Tổ chức có tư cách pháp nhân giúp đối chiếu giấy phép và kiểm toán thuận lợi hơn.",
        source: "rules",
      })
    } else {
      signals.push({
        id: "organizer-kind-organization-unverified",
        pillar: "organizer",
        severity: "info",
        titleVi: "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt",
        detailVi:
          "Người tổ chức tự khai báo là tổ chức nhưng chưa hoàn tất xác minh trên Give; kiểm duyệt viên cần đối chiếu MST, quyết định thành lập hoặc giấy phép pháp nhân khi thẩm định.",
        source: "rules",
      })
    }
  } else if (organizerKind === "individual" && verificationStatus !== "verified") {
    score += 8
    signals.push({
      id: "organizer-kind-individual-unverified",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Cá nhân vận động chưa hoàn tất xác minh",
      detailVi:
        "Cá nhân vận động theo Nghị định 93 cần công khai đầy đủ danh tính, tài khoản chuyên biệt và xác nhận địa phương.",
      source: "rules",
    })
  }

  // 3. Give DB history: halted campaigns, reports, account swaps, statement freshness
  if (dbCheck.haltedCampaignCount > 0) {
    score += 42
    signals.push({
      id: "organizer-db-halted-campaigns",
      pillar: "organizer",
      severity: "flag",
      titleVi: "Có lịch sử chiến dịch bị tạm dừng hoặc dừng thanh toán",
      detailVi: `Hệ thống ghi nhận ${dbCheck.haltedCampaignCount} chiến dịch bị tạm dừng hoặc dừng yêu cầu thanh toán.`,
      source: "give_db",
    })
  }

  if (dbCheck.actionedReportCount > 0) {
    score += 35
    signals.push({
      id: "organizer-db-actioned-reports",
      pillar: "organizer",
      severity: "flag",
      titleVi: "Có báo cáo cộng đồng đã bị xử lý vi phạm",
      detailVi: `Ghi nhận ${dbCheck.actionedReportCount} báo cáo từ cộng đồng đã dẫn đến biện pháp xử lý của kiểm duyệt viên.`,
      source: "give_db",
    })
  } else if (dbCheck.openReportCount > 0) {
    score += 22
    signals.push({
      id: "organizer-db-open-reports",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Đang có báo cáo cộng đồng chờ xem xét",
      detailVi: `Chiến dịch hiện có ${dbCheck.openReportCount} báo cáo cộng đồng đang mở hoặc chờ người tổ chức giải trình.`,
      source: "give_db",
    })
  }

  if (dbCheck.rejectedSwapCount > 0 || dbCheck.approvedSwapCount >= 2) {
    score += 22
    signals.push({
      id: "organizer-db-frequent-swaps",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Lịch sử yêu cầu đổi tài khoản nhận tiền bất thường",
      detailVi: `Ghi nhận ${dbCheck.approvedSwapCount} lần đổi tài khoản đã duyệt và ${dbCheck.rejectedSwapCount} yêu cầu đổi tài khoản bị từ chối.`,
      source: "give_db",
    })
  } else if (dbCheck.pendingSwapCount > 0) {
    score += 10
    signals.push({
      id: "organizer-db-pending-swap",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Đang có yêu cầu đổi tài khoản nhận tiền chờ duyệt",
      detailVi: "Người tổ chức đang gửi yêu cầu thay đổi tài khoản nhận tiền và chờ bộ phận tài chính thẩm định.",
      source: "give_db",
    })
  }

  if (statementFreshnessIso) {
    const parsedMs = Date.parse(statementFreshnessIso)
    if (!Number.isNaN(parsedMs)) {
      const ageDays = Math.floor((nowMs - parsedMs) / MS_PER_DAY)
      if (ageDays <= STATEMENT_FRESH_DAYS) {
        signals.push({
          id: "organizer-statement-fresh",
          pillar: "organizer",
          severity: "pass",
          titleVi: "Sao kê ngân hàng được cập nhật gần đây",
          detailVi: `Lần đối soát sao kê gần nhất cách đây ${Math.max(0, ageDays)} ngày.`,
          source: "give_db",
        })
      } else if (ageDays > STATEMENT_STALE_DAYS) {
        score += 16
        signals.push({
          id: "organizer-statement-stale",
          pillar: "organizer",
          severity: "warn",
          titleVi: "Sao kê ngân hàng đã lâu chưa cập nhật",
          detailVi: `Lần cập nhật sao kê gần nhất đã cách đây ${ageDays} ngày (vượt ngưỡng khuyến nghị 30 ngày).`,
          source: "give_db",
        })
      }
    }
  }

  // 4. Social platform context signal (neutral info, zero score delta; static titleVi keeps user handles/domains out of LLM prefix)
  if (socialTarget) {
    if (socialTarget.platform && socialTarget.platform !== "website" && socialTarget.handle) {
      const label = socialTarget.platformLabelVi ?? socialTarget.platform
      const usesSharedDomainLookup = socialTarget.entityType === "domain"
      signals.push({
        id: "organizer-social-platform-context",
        pillar: "organizer",
        severity: "info",
        titleVi: `Đã nhận diện kênh ${label}`,
        detailVi: usesSharedDomainLookup
          ? `Hệ thống nhận diện kênh ${label} (${socialTarget.handle}). DOSafe hiện đối chiếu theo tên miền nền tảng ${socialTarget.entityId}; người ủng hộ cần tự kiểm tra thêm độ tin cậy của tài khoản, dấu xác minh chính chủ và lịch sử hoạt động.`
          : `Hệ thống nhận diện liên kết ${label} (${socialTarget.handle}) để đối chiếu cảnh báo DOSafe; người ủng hộ vẫn nên kiểm tra tuổi tài khoản và lịch sử bài đăng công khai.`,
        source: "rules",
      })
    } else if (socialTarget.platform === "website") {
      const safeDomainDisplay = maskEmbeddedVnPhonesInDisplay(socialTarget.entityId)
      signals.push({
        id: "organizer-social-platform-context",
        pillar: "organizer",
        severity: "info",
        titleVi: "Đã nhận diện liên kết trang web người tổ chức",
        detailVi: `Hệ thống đối chiếu tên miền ${safeDomainDisplay} qua DOSafe; người ủng hộ nên kiểm tra thêm thông tin pháp nhân và kênh liên hệ chính thức trên trang.`,
        source: "rules",
      })
    }
  }

  // 5. DOSafe organizer / social verdicts
  for (const verdict of dosafeVerdicts) {
    const normalizedEntityType = verdict.entityType.trim().toLowerCase()
    const entityLabelVi = formatDosafeEntityTypeVi(verdict.entityType)
    const isFreeTextOrg = normalizedEntityType === "organization"
    const maskedHostLower = verdict.entityIdMasked.trim().toLowerCase()
    const safeVerdictEntityId = maskEmbeddedVnPhonesInDisplay(verdict.entityIdMasked)
    const matchesSocialTargetHost =
      socialTarget?.entityType === "domain" &&
      socialTarget.platform !== undefined &&
      socialTarget.platform !== "website" &&
      maskedHostLower === socialTarget.entityId.toLowerCase()
    const isSharedSocialDomain =
      normalizedEntityType === "domain" &&
      (SHARED_SOCIAL_PLATFORM_DOMAINS.has(maskedHostLower) || matchesSocialTargetHost)

    if (verdict.flagged || verdict.riskScore >= 75) {
      score = Math.max(score + 50, verdict.riskScore)
      signals.push({
        id: `organizer-dosafe-flagged-${verdict.entityType}`,
        pillar: "organizer",
        severity: "flag",
        titleVi: `DOSafe cảnh báo rủi ro cao (${entityLabelVi})`,
        detailVi:
          verdict.summary ||
          `Thực thể ${safeVerdictEntityId} bị đánh dấu trên DOSafe với điểm rủi ro ${verdict.riskScore}/100.`,
        source: "dosafe",
      })
    } else if (verdict.riskScore >= 40 || verdict.clusterLinked) {
      score = Math.max(score + 22, verdict.riskScore)
      signals.push({
        id: `organizer-dosafe-elevated-${verdict.entityType}`,
        pillar: "organizer",
        severity: "warn",
        titleVi: `DOSafe ghi nhận điểm rủi ro trung bình (${entityLabelVi})`,
        detailVi:
          verdict.summary || `Thực thể ${safeVerdictEntityId} có điểm rủi ro ${verdict.riskScore}/100 trên DOSafe.`,
        source: "dosafe",
      })
    } else if (isFreeTextOrg) {
      signals.push({
        id: `organizer-dosafe-clean-${verdict.entityType}`,
        pillar: "organizer",
        severity: "info",
        titleVi: `Chưa thấy cảnh báo DOSafe cho ${entityLabelVi}`,
        detailVi: `Đối chiếu ${safeVerdictEntityId} chưa thấy trùng khớp trong kho cảnh báo lừa đảo DOSafe. ${DOSAFE_ORGANIZATION_VERDICT_NOTE_VI}`,
        source: "dosafe",
      })
    } else if (isSharedSocialDomain) {
      const platformName = matchesSocialTargetHost ? (socialTarget?.platformLabelVi ?? entityLabelVi) : entityLabelVi
      const accountSuffix =
        matchesSocialTargetHost && socialTarget?.handle
          ? ` tài khoản ${socialTarget.handle}`
          : " từng tài khoản mạng xã hội"
      signals.push({
        id: `organizer-dosafe-clean-${verdict.entityType}`,
        pillar: "organizer",
        severity: "info",
        titleVi: `Chưa thấy cảnh báo DOSafe cho tên miền nền tảng (${platformName})`,
        detailVi: `Tên miền dùng chung ${safeVerdictEntityId} chưa ghi nhận cảnh báo trên DOSafe; kết quả này chỉ áp dụng cho tên miền nền tảng, không xác minh riêng${accountSuffix}.`,
        source: "dosafe",
      })
    } else {
      signals.push({
        id: `organizer-dosafe-clean-${verdict.entityType}`,
        pillar: "organizer",
        severity: "pass",
        titleVi: `Chưa thấy cảnh báo DOSafe cho ${entityLabelVi}`,
        detailVi: `Đối chiếu ${safeVerdictEntityId} trên DOSafe chưa ghi nhận dấu hiệu giả mạo hoặc lừa đảo.`,
        source: "dosafe",
      })
    }
  }

  const finalScore = clampScore(score)
  return {
    pillar: "organizer",
    labelVi: PILLAR_LABELS_VI.organizer,
    score: finalScore,
    level: riskLevelFromScore(finalScore),
    checked,
    signals,
  }
}
