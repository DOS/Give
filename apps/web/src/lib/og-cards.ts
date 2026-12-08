import { readFile } from "node:fs/promises"

import { isPublicCampaignVisible, isPublicStatus, type CampaignStatus } from "./campaigns"
import { PUBLIC_COVER_CACHE } from "./cover-route"
import { formatDate, formatVnd } from "./format"
import { isNavigableOrganizerHandle } from "./organizer-handle"
import { ORGANIZER_KIND_LABELS, type PublicOrganizerProfile } from "./organizer-profile"
import { ORGANIZER_SCORECARD_CAMPAIGN_LIMIT, type OrganizerScorecard } from "./organizer-scorecard"
import { PLATFORM_STATS_CAMPAIGN_LIMIT, type PlatformStats } from "./platform-stats"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Shared Open Graph preview card view-models and bundled local font loader
 * for `/`, `/transparency`, and `/u/[handle]` (DOS/Give#396).
 *
 * Security & privacy invariants:
 * - ZERO SSRF: loads ONLY bundled local `BeVietnamPro` TTF files from disk via
 *   `node:fs/promises`. Never calls `fetch()`, never loads user `avatar_url` or
 *   external assets.
 * - Pure view-models consume ONLY anonymous public views/RPC outputs
 *   (`PlatformStats`, `PublicOrganizerProfile`, `OrganizerScorecard`).
 * - Honest cache headers: whenever live stats fail to load (`stats === null` or
 *   `scorecard === null`), `cacheable` is `false` so routes emit
 *   `Cache-Control: no-store` and never display or cache misleading `0 ₫` cards.
 */

export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const
export const OG_IMAGE_CONTENT_TYPE = "image/png" as const
export const OG_FONT_FAMILY = "Be Vietnam Pro" as const

/** Design tokens from DESIGN.md (light theme for crisp social cards). */
export const OG_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primaryFg: "#FFFFFF",
  primarySoft: "#ECFDF5",
  accent: "#C2410C",
  accentSoft: "#FFF7ED",
  warning: "#B54708",
  warningSoft: "#FFFAEB",
} as const

export interface OgFontBuffers {
  regular: Buffer
  bold: Buffer
}

export interface OgImageFontOption {
  name: string
  data: Buffer
  weight: 400 | 700
  style: "normal"
}

let fontPromise: Promise<OgFontBuffers> | null = null

/** Loads bundled local Be Vietnam Pro TTFs from disk (zero network I/O). */
export function loadOgFonts(): Promise<OgFontBuffers> {
  if (!fontPromise) {
    fontPromise = Promise.all([
      readFile(new URL("../assets/fonts/BeVietnamPro-Regular.ttf", import.meta.url)),
      readFile(new URL("../assets/fonts/BeVietnamPro-Bold.ttf", import.meta.url)),
    ])
      .then(([regular, bold]) => ({ regular, bold }))
      .catch((error: unknown) => {
        fontPromise = null
        throw error
      })
  }
  return fontPromise
}

export function ogFontsOption(fonts: OgFontBuffers): OgImageFontOption[] {
  return [
    { name: OG_FONT_FAMILY, data: fonts.regular, weight: 400, style: "normal" },
    { name: OG_FONT_FAMILY, data: fonts.bold, weight: 700, style: "normal" },
  ]
}

export function ogImageHeaders(cacheable: boolean): Record<string, string> {
  return {
    "Cache-Control": cacheable ? PUBLIC_COVER_CACHE : "no-store",
    "X-Content-Type-Options": "nosniff",
  }
}

export function ogNotFoundResponse(): Response {
  return new Response("Not Found", {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

export function ogUnavailableResponse(): Response {
  return new Response("Service Unavailable", {
    status: 503,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")

export function formatOgCount(value: number): string {
  const safe = Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
  return COUNT_FORMAT.format(safe)
}

/**
 * Exact code-point ranges present in both bundled BeVietnamPro-Regular.ttf and
 * BeVietnamPro-Bold.ttf (excluding Emoji-property symbols ©/®/™ and soft hyphen)
 * so user-controlled text rendered by Satori (`next/og`) can NEVER trigger
 * outbound Twemoji or Google Fonts `fetch()` calls.
 */
const BUNDLED_FONT_CHAR_RANGES: readonly (readonly [number, number])[] = [
  [0x0020, 0x007e],
  [0x00a0, 0x00a8],
  [0x00aa, 0x00ac],
  [0x00af, 0x0107],
  [0x010a, 0x0113],
  [0x0116, 0x011b],
  [0x011e, 0x0121],
  [0x0126, 0x012b],
  [0x012e, 0x0131],
  [0x0139, 0x013a],
  [0x013d, 0x013e],
  [0x0141, 0x0144],
  [0x0147, 0x0148],
  [0x014c, 0x014d],
  [0x0150, 0x0155],
  [0x0158, 0x015b],
  [0x015e, 0x016b],
  [0x016e, 0x017e],
  [0x01a0, 0x01a1],
  [0x01af, 0x01b0],
  [0x01e6, 0x01e7],
  [0x1e20, 0x1e21],
  [0x1e80, 0x1e85],
  [0x1e9e, 0x1e9e],
  [0x1ea0, 0x1ef9],
  [0x2013, 0x2014],
  [0x2018, 0x201a],
  [0x201c, 0x201e],
  [0x2020, 0x2022],
  [0x2026, 0x2026],
  [0x2030, 0x2030],
  [0x2039, 0x203a],
  [0x2044, 0x2044],
  [0x20ab, 0x20ac],
  [0x2212, 0x2212],
  [0x2215, 0x2215],
  [0x2248, 0x2248],
  [0x2260, 0x2260],
  [0x2264, 0x2265],
]

function isCoveredByBundledFont(codePoint: number): boolean {
  for (const [start, end] of BUNDLED_FONT_CHAR_RANGES) {
    if (codePoint < start) return false
    if (codePoint <= end) return true
  }
  return false
}

/**
 * Normalizes to NFC, keeps ONLY glyphs covered by the bundled BeVietnamPro TTFs
 * (stripping control chars, emojis, regional indicators, variation selectors,
 * ZWJ, and non-Latin scripts so Satori never issues outbound CDN/font fetches),
 * and truncates cleanly by Unicode code points.
 */
export function sanitizeOgText(text: string | null | undefined, maxChars: number): string {
  if (!text) return ""
  const normalized = text.normalize("NFC")
  let filtered = ""
  for (const ch of normalized) {
    const cp = ch.codePointAt(0)
    if (cp !== undefined && isCoveredByBundledFont(cp)) {
      filtered += ch
    } else {
      filtered += " "
    }
  }
  return truncateCodePoints(filtered, maxChars)
}

/** Derives a safe single-character initial covered by the bundled font, falling back to handle or "G". */
function ogOrganizerInitial(sanitizedDisplayName: string, handle: string): string {
  const match = sanitizedDisplayName.match(/[\p{L}\p{N}]/u)
  if (match?.[0]) {
    const upper = Array.from(match[0].toUpperCase())[0]
    const cp = upper?.codePointAt(0)
    if (upper && cp !== undefined && isCoveredByBundledFont(cp)) return upper
    return match[0]
  }
  const handleMatch = handle.match(/[a-z0-9]/i)
  if (handleMatch?.[0]) return handleMatch[0].toUpperCase()
  return "G"
}

/** Validates a canonical lowercase organizer handle before hitting the database. */
export function isValidOgOrganizerHandle(rawHandle: string): boolean {
  if (rawHandle !== rawHandle.trim() || /\s/.test(rawHandle)) return false
  return isNavigableOrganizerHandle(rawHandle)
}

export type OgMetricTone = "default" | "primary" | "warning" | "muted"

export interface OgMetricItem {
  label: string
  value: string
  helper: string
  tone: OgMetricTone
}

export interface OgPillarItem {
  title: string
  description: string
}

// ---------------------------------------------------------------------------
// 1. Home Open Graph card (`/opengraph-image`)
// ---------------------------------------------------------------------------

export interface HomeOgCardModel {
  headline: string
  subtitle: string
  metrics: readonly OgMetricItem[] | null
  pillars: readonly OgPillarItem[] | null
  footerLeft: string
  footerRight: string
  /** False when stats lookup failed transiently so CDN receives `Cache-Control: no-store`. */
  cacheable: boolean
}

const HOME_TRUST_PILLARS: readonly OgPillarItem[] = [
  {
    title: "Give không giữ tiền",
    description: "Tiền vào thẳng tài khoản riêng của từng chiến dịch",
  },
  {
    title: "Sao kê công khai",
    description: "Đối soát tự động qua mã VietQR GV… từ sao kê ngân hàng",
  },
  {
    title: "Chi tiêu giải trình",
    description: "Mọi khoản tiền ra đều công khai mục đích và chứng từ",
  },
]

function explainedMetric(
  percent: number | null,
  unexplainedCount: number
): Pick<OgMetricItem, "value" | "helper" | "tone"> {
  if (percent === null) {
    return {
      value: "—",
      helper: "Chưa phát sinh khoản chi",
      tone: "muted",
    }
  }
  if (unexplainedCount > 0) {
    return {
      value: `${percent}%`,
      helper: `Còn ${formatOgCount(unexplainedCount)} khoản chưa giải trình`,
      tone: "warning",
    }
  }
  if (percent === 100) {
    return {
      value: "100%",
      helper: "Đã giải trình đầy đủ trên sao kê",
      tone: "primary",
    }
  }
  return {
    value: `${percent}%`,
    helper: "Tỷ lệ chi tiêu đã giải trình",
    tone: "warning",
  }
}

function inflowMetric({
  amountVnd,
  publicCampaignCount,
  excludedNonVndCampaignCount,
  defaultHelper,
}: {
  amountVnd: number
  publicCampaignCount: number
  excludedNonVndCampaignCount: number
  defaultHelper: string
}): OgMetricItem {
  if (excludedNonVndCampaignCount > 0 && excludedNonVndCampaignCount >= publicCampaignCount) {
    return {
      label: "Tiền ủng hộ đã vào tài khoản",
      value: "—",
      helper: "Chưa có chiến dịch VND",
      tone: "muted",
    }
  }
  const helper =
    excludedNonVndCampaignCount > 0
      ? `Tổng VND (không gồm ${formatOgCount(excludedNonVndCampaignCount)} ngoại tệ)`
      : defaultHelper
  return {
    label: "Tiền ủng hộ đã vào tài khoản",
    value: formatVnd(amountVnd),
    helper,
    tone: "default",
  }
}

export function buildHomeOgCardModel(stats: PlatformStats | null): HomeOgCardModel {
  const headline = "Gây quỹ minh bạch, từng đồng đều có sao kê"
  const subtitle =
    "Tiền đi thẳng vào tài khoản của chiến dịch. Give ghi lại từng giao dịch và công khai cho mọi người cùng xem."
  const footerRight = "give.vn · Minh bạch từng đồng"

  if (stats === null) {
    return {
      headline,
      subtitle,
      metrics: null,
      pillars: HOME_TRUST_PILLARS,
      footerLeft: "Mỗi chiến dịch một tài khoản riêng · Nghị định 93/2021",
      footerRight,
      cacheable: false,
    }
  }

  if (stats.publicCampaignCount <= 0) {
    return {
      headline,
      subtitle,
      metrics: null,
      pillars: HOME_TRUST_PILLARS,
      footerLeft: "Mỗi chiến dịch một tài khoản riêng · Nghị định 93/2021",
      footerRight,
      cacheable: true,
    }
  }

  const explained = explainedMetric(stats.disbursementsExplainedPercent, stats.totalUnexplainedOutCount)
  const campaignValue = stats.isTruncated
    ? `${formatOgCount(stats.publicCampaignCount)}+`
    : formatOgCount(stats.publicCampaignCount)
  const campaignHelper = stats.isTruncated
    ? `Trong ${formatOgCount(PLATFORM_STATS_CAMPAIGN_LIMIT)} chiến dịch đầu tiên`
    : stats.liveCampaignCount > 0
      ? `${formatOgCount(stats.liveCampaignCount)} đang gây quỹ`
      : "Đã ghi nhận trên sổ cái công khai"

  const footerLeft =
    stats.totalContributorsCount > 0
      ? `${formatOgCount(stats.totalContributorsCount)}${stats.isTruncated ? "+" : ""} lượt ủng hộ & đồng hành trên sổ cái công khai`
      : "Mỗi chiến dịch một tài khoản riêng · Nghị định 93/2021"

  return {
    headline,
    subtitle,
    metrics: [
      inflowMetric({
        amountVnd: stats.totalVerifiedInflowVnd,
        publicCampaignCount: stats.publicCampaignCount,
        excludedNonVndCampaignCount: stats.excludedNonVndCampaignCount,
        defaultHelper: "Đã đối chiếu sao kê ngân hàng",
      }),
      {
        label: "Chi tiêu đã giải trình",
        ...explained,
      },
      {
        label: "Chiến dịch công khai",
        value: campaignValue,
        helper: campaignHelper,
        tone: "default",
      },
    ],
    pillars: null,
    footerLeft,
    footerRight,
    cacheable: true,
  }
}

// ---------------------------------------------------------------------------
// 2. Transparency Charter Open Graph card (`/transparency/opengraph-image`)
// ---------------------------------------------------------------------------

export interface TransparencyOgCardModel {
  badge: string
  secondaryBadge: string
  headline: string
  subtitle: string
  metrics: readonly OgMetricItem[] | null
  pillars: readonly OgPillarItem[] | null
  footerLeft: string
  footerRight: string
  /** False when stats lookup failed transiently so CDN receives `Cache-Control: no-store`. */
  cacheable: boolean
}

const TRANSPARENCY_PILLARS: readonly OgPillarItem[] = [
  {
    title: "Không giữ tiền hộ",
    description: "Tài khoản nhận xác minh riêng cho từng chiến dịch",
  },
  {
    title: "Đối soát VietQR GV…",
    description: "Chỉ ghi nhận tiền đã vào tài khoản từ sao kê ngân hàng",
  },
  {
    title: "Sổ cái bất biến & CSV",
    description: "Chỉ ghi thêm, tải CSV công khai để tự kiểm chứng",
  },
]

export function buildTransparencyOgCardModel(stats: PlatformStats | null): TransparencyOgCardModel {
  const badge = "Minh bạch & Sổ cái công khai"
  const secondaryBadge = "Nghị định 93/2021"
  const headline = "Give không giữ tiền. Mọi đồng vào và ra đều có sao kê."
  const subtitle =
    "Đối soát sao kê tự động qua mã VietQR GV…, tách bạch tài khoản theo từng chiến dịch và tải CSV tự kiểm chứng."
  const footerRight = "give.vn/transparency · Sổ cái công khai"

  if (stats === null) {
    return {
      badge,
      secondaryBadge,
      headline,
      subtitle,
      metrics: null,
      pillars: TRANSPARENCY_PILLARS,
      footerLeft: "Tải CSV sao kê · Tự kiểm chứng độc lập không cần tài khoản",
      footerRight,
      cacheable: false,
    }
  }

  if (stats.publicCampaignCount <= 0) {
    return {
      badge,
      secondaryBadge,
      headline,
      subtitle,
      metrics: null,
      pillars: TRANSPARENCY_PILLARS,
      footerLeft: "Số liệu toàn nền tảng tự cập nhật ngay khi chiến dịch nhận đóng góp",
      footerRight,
      cacheable: true,
    }
  }

  const explained = explainedMetric(stats.disbursementsExplainedPercent, stats.totalUnexplainedOutCount)
  const campaignValue = stats.isTruncated
    ? `${formatOgCount(stats.publicCampaignCount)}+`
    : formatOgCount(stats.publicCampaignCount)
  const campaignHelper = stats.isTruncated
    ? `Trong ${formatOgCount(PLATFORM_STATS_CAMPAIGN_LIMIT)} chiến dịch đầu tiên`
    : stats.liveCampaignCount > 0
      ? `${formatOgCount(stats.liveCampaignCount)} chiến dịch đang gây quỹ`
      : "Trên sổ cái công khai"

  const footerLeft =
    stats.totalContributorsCount > 0
      ? `${formatOgCount(stats.totalContributorsCount)}${stats.isTruncated ? "+" : ""} lượt ủng hộ & đồng hành · Tải CSV tự kiểm chứng`
      : "Tải CSV sao kê · Tự kiểm chứng độc lập không cần tài khoản"

  return {
    badge,
    secondaryBadge,
    headline,
    subtitle,
    metrics: [
      inflowMetric({
        amountVnd: stats.totalVerifiedInflowVnd,
        publicCampaignCount: stats.publicCampaignCount,
        excludedNonVndCampaignCount: stats.excludedNonVndCampaignCount,
        defaultHelper: "Không tính tự nạp & cam kết chưa góp",
      }),
      {
        label: "Chi tiêu đã giải trình",
        ...explained,
      },
      {
        label: "Chiến dịch công khai",
        value: campaignValue,
        helper: campaignHelper,
        tone: "default",
      },
    ],
    pillars: null,
    footerLeft,
    footerRight,
    cacheable: true,
  }
}

// ---------------------------------------------------------------------------
// 3. Organizer Profile Open Graph card (`/u/[handle]/opengraph-image`)
// ---------------------------------------------------------------------------

/** Strictly public organizer profile subset; explicitly omits `avatar_url` so OG cards can never SSRF. */
export type OgOrganizerProfileInput = Pick<
  PublicOrganizerProfile,
  "handle" | "display_name" | "kind" | "verification_status" | "bio" | "created_at"
>

export interface OgOrganizerCampaignSummary {
  status: CampaignStatus
  starts_at?: string | null
  prelaunch_public?: boolean
}

export interface OrganizerOgCardModel {
  handle: string
  displayName: string
  initial: string
  kindLabel: string
  verified: boolean
  joinedText: string | null
  bio: string
  metrics: readonly OgMetricItem[] | null
  emptyStateTitle: string | null
  emptyStateBody: string | null
  footerLeft: string
  footerRight: string
  /** False when campaign or money totals lookup failed transiently so CDN receives `Cache-Control: no-store`. */
  cacheable: boolean
}

const ORGANIZER_NAME_MAX_CHARS = 48
const ORGANIZER_BIO_MAX_CHARS = 120

export function countVisiblePrelaunchCampaigns(
  campaigns: readonly OgOrganizerCampaignSummary[],
  now: Date = new Date()
): number {
  let count = 0
  for (const campaign of campaigns) {
    if (campaign.status !== "approved") continue
    if (
      isPublicCampaignVisible(
        {
          status: campaign.status,
          prelaunch_public: campaign.prelaunch_public ?? true,
          starts_at: campaign.starts_at ?? null,
        },
        now
      )
    ) {
      count += 1
    }
  }
  return count
}

export function buildOrganizerOgCardModel({
  profile,
  scorecard,
  prelaunchCount = 0,
}: {
  profile: OgOrganizerProfileInput
  /** Null indicates a transient DB error while loading campaigns or ledger totals. */
  scorecard: OrganizerScorecard | null
  prelaunchCount?: number
}): OrganizerOgCardModel {
  const displayName = sanitizeOgText(profile.display_name, ORGANIZER_NAME_MAX_CHARS) || `@${profile.handle}`
  const initial = ogOrganizerInitial(displayName, profile.handle)
  const verified = profile.verification_status === "verified"
  const kindLabel = ORGANIZER_KIND_LABELS[profile.kind]
  const validCreatedAt =
    profile.created_at && !Number.isNaN(Date.parse(profile.created_at)) ? formatDate(profile.created_at) : null
  const joinedText = validCreatedAt ? `Tham gia từ ${validCreatedAt}` : null
  const cleanBio = sanitizeOgText(profile.bio, ORGANIZER_BIO_MAX_CHARS)
  const bio = cleanBio || `Hồ sơ gây quỹ minh bạch của ${displayName} trên Give.`
  const footerLeft = `give.vn/u/${profile.handle}`
  const footerRight = "Tiền vào thẳng tài khoản chiến dịch · Sao kê công khai"

  if (scorecard === null) {
    return {
      handle: profile.handle,
      displayName,
      initial,
      kindLabel,
      verified,
      joinedText,
      bio,
      metrics: null,
      emptyStateTitle: "Hồ sơ gây quỹ minh bạch trên Give",
      emptyStateBody: "Xem chi tiết chiến dịch và sao kê đối chiếu ngân hàng trực tiếp trên trang hồ sơ.",
      footerLeft,
      footerRight,
      cacheable: false,
    }
  }

  if (scorecard.publicCampaignCount <= 0) {
    if (scorecard.isTruncated) {
      return {
        handle: profile.handle,
        displayName,
        initial,
        kindLabel,
        verified,
        joinedText,
        bio,
        metrics: null,
        emptyStateTitle: "Hồ sơ gây quỹ minh bạch trên Give",
        emptyStateBody: "Xem danh sách đầy đủ các chiến dịch và sao kê đối chiếu ngân hàng trực tiếp trên trang hồ sơ.",
        footerLeft,
        footerRight,
        cacheable: true,
      }
    }
    const safePrelaunch = Number.isFinite(prelaunchCount) && prelaunchCount > 0 ? Math.trunc(prelaunchCount) : 0
    return {
      handle: profile.handle,
      displayName,
      initial,
      kindLabel,
      verified,
      joinedText,
      bio,
      metrics: null,
      emptyStateTitle:
        safePrelaunch > 0
          ? `${formatOgCount(safePrelaunch)} chiến dịch sắp ra mắt`
          : "Chưa có chiến dịch công khai nào",
      emptyStateBody:
        safePrelaunch > 0
          ? "Sao kê công khai sẽ tự động cập nhật ngay khi chiến dịch mở gây quỹ."
          : `Các chiến dịch đã được duyệt của ${displayName} sẽ công khai sao kê tại đây.`,
      footerLeft,
      footerRight,
      cacheable: true,
    }
  }

  const explained = explainedMetric(scorecard.disbursementsExplainedPercent, scorecard.totalUnexplainedOutCount)
  const campaignValue = scorecard.isTruncated
    ? `${formatOgCount(scorecard.publicCampaignCount)}+`
    : formatOgCount(scorecard.publicCampaignCount)
  const campaignHelper = scorecard.isTruncated
    ? `Trong ${formatOgCount(ORGANIZER_SCORECARD_CAMPAIGN_LIMIT)} chiến dịch gần nhất`
    : scorecard.liveCampaignCount > 0
      ? `${formatOgCount(scorecard.liveCampaignCount)} đang gây quỹ`
      : scorecard.completedCampaignCount > 0
        ? `${formatOgCount(scorecard.completedCampaignCount)} đã hoàn thành`
        : "Đã ghi nhận trên sổ cái công khai"

  return {
    handle: profile.handle,
    displayName,
    initial,
    kindLabel,
    verified,
    joinedText,
    bio,
    metrics: [
      inflowMetric({
        amountVnd: scorecard.totalVerifiedRaisedVnd,
        publicCampaignCount: scorecard.publicCampaignCount,
        excludedNonVndCampaignCount: scorecard.excludedNonVndCampaignCount,
        defaultHelper: "Đã đối chiếu sao kê ngân hàng",
      }),
      {
        label: "Chi tiêu đã giải trình",
        ...explained,
      },
      {
        label: "Chiến dịch công khai",
        value: campaignValue,
        helper: campaignHelper,
        tone: "default",
      },
    ],
    emptyStateTitle: null,
    emptyStateBody: null,
    footerLeft,
    footerRight,
    cacheable: true,
  }
}

/** Ensures every public campaign ID has a corresponding totals row before allowing CDN caching. */
export function hasCompletePublicTotals(
  campaigns: readonly { id: string; status: CampaignStatus }[],
  totals: ReadonlyMap<string, unknown>
): boolean {
  for (const campaign of campaigns) {
    if (!isPublicStatus(campaign.status)) continue
    if (!totals.has(campaign.id)) return false
  }
  return true
}
