import { readFile } from "node:fs/promises"
import { ImageResponse } from "next/og"
import { createElement } from "react"

import { isPublicCampaignVisible, isPublicStatus, type CampaignStatus } from "./campaigns"
import { PUBLIC_COVER_CACHE } from "./cover-route"
import { formatDate, formatVnd } from "./format"
import { isNavigableOrganizerHandle } from "./organizer-handle"
import { ORGANIZER_KIND_LABELS, type PublicOrganizerProfile } from "./organizer-profile"
import { ORGANIZER_SCORECARD_CAMPAIGN_LIMIT, type OrganizerScorecard } from "./organizer-scorecard"
import { PLATFORM_STATS_CAMPAIGN_LIMIT, type PlatformStats } from "./platform-stats"
import type { PublicGuide, PublicGuideId } from "./public-guides"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Shared Open Graph preview card view-models and bundled local font loader
 * for `/`, `/minh-bach`, and `/u/[handle]` (DOS/Give#396).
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
// 2. Transparency Charter Open Graph card (`/minh-bach/opengraph-image`)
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
  const footerRight = "give.vn/minh-bach · Sổ cái công khai"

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

// ---------------------------------------------------------------------------
// 4. Static Brand / Landing Open Graph cards (`/doanh-nghiep`, `/don-vi-to-chuc`, `/trai-nghiem`, `/kiem-tra-sao-ke`, `/nghi-dinh-93`, `/gioi-thieu`, `/kiem-tra`, `/du-toan`, `/de-xuat-csr`, `/tro-ly`, `/tao-poster-qr`)
// ---------------------------------------------------------------------------

export interface BrandOgCardModel {
  eyebrow: string
  headline: string
  subtitle: string
  stats: readonly [string, string, string]
  footer: string
  footerNote: string
}

const BRAND_OG_LIMITS = {
  eyebrow: 60,
  headline: 80,
  subtitle: 140,
  stat: 32,
  footer: 48,
  footerNote: 80,
} as const

function buildBrandOgCardModel(input: BrandOgCardModel): BrandOgCardModel {
  return {
    eyebrow: sanitizeOgText(input.eyebrow, BRAND_OG_LIMITS.eyebrow),
    headline: sanitizeOgText(input.headline, BRAND_OG_LIMITS.headline),
    subtitle: sanitizeOgText(input.subtitle, BRAND_OG_LIMITS.subtitle),
    stats: [
      sanitizeOgText(input.stats[0], BRAND_OG_LIMITS.stat),
      sanitizeOgText(input.stats[1], BRAND_OG_LIMITS.stat),
      sanitizeOgText(input.stats[2], BRAND_OG_LIMITS.stat),
    ],
    footer: sanitizeOgText(input.footer, BRAND_OG_LIMITS.footer),
    footerNote: sanitizeOgText(input.footerNote, BRAND_OG_LIMITS.footerNote),
  }
}

export function buildSponsorLandingOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Dành cho Doanh nghiệp · CSR 1:1",
    headline: "Tài trợ đối ứng 1:1 minh bạch từng giao dịch",
    subtitle: "Không giữ tiền hộ · Sao kê ngân hàng đối soát công khai · Hồ sơ Nghị định 93/2021",
    stats: ["Không giữ tiền hộ", "Đối ứng CSR 1:1", "Nghị định 93/2021"],
    footer: "give.vn/doanh-nghiep",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

/** Alias for `/doanh-nghiep` OG card model (Give v108E, DOS/Give#1472). */
export const buildEnterpriseCsrOgCardModel = buildSponsorLandingOgCardModel

export function buildOrganizerLandingOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Dành cho Tổ chức & Nhà vận động · AI & Nghị định 93",
    headline: "Gây quỹ 0% phí nền tảng, tiền về thẳng tài khoản",
    subtitle:
      "Tiền về thẳng qua VietQR · Trợ lý AI soạn bài & kiểm tra rủi ro · Sao kê 47 ngân hàng Việt Nam chuẩn Nghị định 93/2021",
    stats: ["0% phí · Tiền thẳng VietQR", "Trợ lý AI & Kiểm tra NĐ 93", "Sao kê 47 ngân hàng Việt Nam"],
    footer: "give.vn/don-vi-to-chuc",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

/** Alias for `/don-vi-to-chuc` OG card model (Give v108E, DOS/Give#1472). */
export const buildOrganizersLandingOgCardModel = buildOrganizerLandingOgCardModel

export function buildDemoOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Trải nghiệm 60 giây · Dữ liệu minh họa",
    headline: "Xem cách Give.vn công khai sao kê & tài trợ 1:1",
    subtitle: "Mô phỏng tài trợ đối ứng · Lọc sao kê đối soát tức thì · Hồ sơ Nghị định 93 mẫu",
    stats: ["Demo tương tác", "Không chuyển tiền", "Chuẩn Nghị định 93"],
    footer: "give.vn/trai-nghiem",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildStatementCheckerOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Kiểm tra sao kê PDF · 100% trên trình duyệt",
    headline: "Thử đọc & đối soát sao kê ngân hàng trong 5 giây",
    subtitle:
      "Hỗ trợ PDF gốc kỹ thuật số, CSV, TSV & Excel (.xlsx) · 47 ngân hàng Việt Nam · Tự ẩn SĐT/CCCD · Khớp mã GV cục bộ",
    stats: ["PDF · CSV · Excel (.xlsx)", "47 ngân hàng Việt Nam", "0 tải lên máy chủ · NĐ 13"],
    footer: "give.vn/kiem-tra-sao-ke",
    footerNote: "Give.vn · 0 tải lên máy chủ · Minh bạch từng đồng",
  })
}

/** Alias for `/kiem-tra-sao-ke` OG card model (Give v107E, DOS/Give#1461). */
export const buildStatementVerifierOgCardModel = buildStatementCheckerOgCardModel

export function buildDecree93OgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Nghị định 93/2021 · 100% trên trình duyệt",
    headline: "Tự kiểm tra tuân thủ Nghị định 93 & Biểu mẫu công khai",
    subtitle: "Rà soát 10 tiêu chí qua 3 giai đoạn · Mẫu 1 (Điều 17) & Mẫu 2 (Điều 19) · Sao chép & in PDF miễn phí",
    stats: ["10 tiêu chí NĐ 93", "100% trên trình duyệt", "Miễn phí · In PDF"],
    footer: "give.vn/nghi-dinh-93",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildAboutOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Giới thiệu Give · DOS Labs Vietnam",
    headline: "Nền tảng gây quỹ minh bạch 0% phí, không giữ tiền",
    subtitle: "Tiền đi thẳng tới tài khoản chiến dịch qua VietQR · Sao kê ngân hàng công khai · Chuẩn Nghị định 93",
    stats: ["0% phí nền tảng", "0 giữ tiền hộ", "Sao kê công khai"],
    footer: "give.vn/gioi-thieu",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildAiCheckerOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Kiểm tra độ tin cậy · Miễn phí trên Give.vn",
    headline: "Kiểm tra link kêu gọi, SĐT, số tài khoản & ảnh trước khi chuyển tiền",
    subtitle:
      "Dán link Facebook, Threads, X, TikTok, trang web, SĐT, số tài khoản & ảnh chụp màn hình để kiểm tra rủi ro. Xử lý tạm, không lưu.",
    stats: ["Link MXH, trang web & ảnh chụp", "Kiểm tra SĐT & số tài khoản", "Miễn phí · Không lưu ảnh"],
    footer: "give.vn/kiem-tra",
    footerNote: "Give.vn · Không lưu ảnh · Minh bạch từng đồng",
  })
}

export function buildBudgetPlannerOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Lập dự toán chiến dịch · 100% trên trình duyệt",
    headline: "Lập dự toán & Lộ trình giải ngân chiến dịch minh bạch",
    subtitle:
      "Tính chính xác từng đồng VND · 4 mẫu chiến dịch chuẩn · Dự phòng ≤ 15% & chuẩn Nghị định 93/2021 · In PDF A4",
    stats: ["Chính xác VND", "100% trên trình duyệt", "Chuẩn Nghị định 93"],
    footer: "give.vn/du-toan",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildCsrProposalOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Đề xuất CSR 1:1 · 100% trên trình duyệt",
    headline: "Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4)",
    subtitle:
      "Đối ứng 1:1 nhân đôi tác động · Không giữ tiền hộ · Sao kê chuẩn Nghị định 93/2021 · Sao chép Zalo/Email & in A4",
    stats: ["Đối ứng CSR 1:1", "Không giữ tiền hộ", "Miễn phí · In A4"],
    footer: "give.vn/de-xuat-csr",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildAssistantOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Trợ lý AI Give · Hỏi đáp tức thì",
    headline: "Hỏi đáp thiện nguyện minh bạch, sao kê & Nghị định 93",
    subtitle:
      "Gợi ý theo vai trò Người ủng hộ, Người tổ chức & Doanh nghiệp CSR · Miễn phí, không giữ tiền, không lưu hội thoại",
    stats: ["Hỏi đáp tiếng Việt", "Nghị định 93/2021", "Miễn phí · Không lưu"],
    footer: "give.vn/tro-ly",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildPosterStudioOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Tạo Poster VietQR · 100% trên trình duyệt",
    headline: "Tạo Poster VietQR Minh Bạch chuẩn Nghị định 93/2021",
    subtitle:
      "Hỗ trợ 47 ngân hàng tại Việt Nam · Xử lý 100% cục bộ trên trình duyệt · Xuất PNG/In A4 miễn phí không lưu số tài khoản",
    stats: ["47 ngân hàng Việt Nam", "100% cục bộ trình duyệt", "Chuẩn NĐ 93/2021"],
    footer: "give.vn/tao-poster-qr",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildCampaignDiscoveryOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Khám phá chiến dịch · Give.vn",
    headline: "Khám phá chiến dịch từ thiện & dự án sáng tạo minh bạch",
    subtitle:
      "Tìm kiếm theo lĩnh vực, trạng thái gây quỹ và sao kê ngân hàng đối soát tự động theo chuẩn Nghị định 93/2021",
    stats: ["Từ thiện & Sáng tạo", "Sao kê đối soát tự động", "0% phí nền tảng"],
    footer: "give.vn/chien-dich",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildCategoriesIndexOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Danh mục gây quỹ · Sổ cái công khai",
    headline: "Khám phá các lĩnh vực từ thiện & dự án sáng tạo trên Give",
    subtitle:
      "Đối chiếu tổng thu thực nhận, tỷ lệ giải trình chi tiêu và báo cáo tác động theo từng danh mục chuẩn Nghị định 93/2021",
    stats: ["Từ thiện & Sáng tạo", "Số liệu sổ cái công khai", "Chuẩn Nghị định 93/2021"],
    footer: "give.vn/danh-muc",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildCategoryHubOgCardModel(
  category?: {
    slug?: string | null
    name?: string | null
    description?: string | null
    applies_to?: "give" | "back" | "both" | null
  } | null
): BrandOgCardModel {
  const cleanName = sanitizeOgText(category?.name ?? "", 48)
  if (!cleanName) {
    return buildCategoriesIndexOgCardModel()
  }
  const rawSlug = typeof category?.slug === "string" ? category.slug.trim() : ""
  const validSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(rawSlug) && rawSlug.length <= 60 ? rawSlug : null
  const appliesLabel =
    category?.applies_to === "give"
      ? "Từ thiện"
      : category?.applies_to === "back"
        ? "Dự án sáng tạo"
        : "Từ thiện & Sáng tạo"
  const cleanDesc = sanitizeOgText(category?.description ?? "", BRAND_OG_LIMITS.subtitle)
  const subtitle =
    cleanDesc ||
    `Khám phá các chiến dịch thuộc danh mục ${cleanName} công khai sao kê minh bạch từng đồng theo Nghị định 93/2021 trên Give.`

  return buildBrandOgCardModel({
    eyebrow: `Danh mục gây quỹ · ${appliesLabel}`,
    headline: `${cleanName} — Chiến dịch & Sao kê công khai`,
    subtitle,
    stats: [appliesLabel, "Sao kê đối soát tự động", "Chuẩn Nghị định 93/2021"],
    footer: validSlug ? `give.vn/danh-muc/${validSlug}` : "give.vn/danh-muc",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildOrganizerDirectoryOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Danh bạ người tổ chức · Sổ cái công khai",
    headline: "Người tổ chức minh bạch công khai sao kê từng đồng",
    subtitle:
      "Tra cứu hồ sơ minh bạch của các tổ chức và cá nhân gây quỹ: tổng thu thực nhận, tỷ lệ giải trình và báo cáo Nghị định 93/2021",
    stats: ["Tổ chức & Cá nhân", "Tỷ lệ chi đã giải trình", "Hồ sơ Nghị định 93/2021"],
    footer: "give.vn/to-chuc",
    footerNote: "Give.vn · Minh bạch từng đồng",
  })
}

export function buildPublicGuidesOgCardModel(): BrandOgCardModel {
  return buildBrandOgCardModel({
    eyebrow: "Trung tâm 10 hướng dẫn · Miễn phí",
    headline: "Hướng dẫn gọi vốn & thiện nguyện minh bạch · Give.vn",
    subtitle:
      "10 hướng dẫn từng bước: gọi vốn cộng đồng, ủng hộ gọi vốn an toàn, kiểm tra bài kêu gọi, NĐ 93, sao kê, dự toán, VietQR & CSR 1:1",
    stats: ["Gọi vốn & Ủng hộ an toàn", "Kiểm tra, NĐ 93 & VietQR", "Sao kê công khai & CSR 1:1"],
    footer: "give.vn/huong-dan",
    footerNote: "Give.vn · 0% phí nền tảng · Minh bạch từng đồng",
  })
}

const PUBLIC_GUIDE_DETAIL_OG_SPECS: Readonly<
  Record<
    PublicGuideId,
    {
      readonly stats: readonly [string, string, string]
      readonly footerNote: string
    }
  >
> = {
  "goi-von-cong-dong": {
    stats: ["Lộ trình 4 bước · 30-40 ngày", "Danh sách chờ, gói quà & ship", "0% phí · VietQR & /giao-qua"],
    footerNote: "Give.vn · 0% phí nền tảng · Không giữ tiền hộ",
  },
  "nguoi-ung-ho-goi-von": {
    stats: ["Đạt 100% mới chuyển tiền", "0% phí · Chuyển trực tiếp", "Sổ cái sản xuất công khai"],
    footerNote: "Give.vn · 0% phí nền tảng · Không giữ tiền hộ",
  },
  "kiem-tra-tu-thien": {
    stats: ["4 bước kiểm tra nhanh", "Link MXH, tài khoản & ảnh", "Miễn phí · Không lưu ảnh"],
    footerNote: "Give.vn · Xử lý tạm theo Nghị định 13 · Minh bạch từng đồng",
  },
  "gay-quy-nghi-dinh-93": {
    stats: ["10 tiêu chí Nghị định 93", "Tài khoản nhận riêng", "0% phí · Tiền về thẳng"],
    footerNote: "Give.vn · 0% phí nền tảng · Minh bạch từng đồng",
  },
  "sao-ke-cong-khai": {
    stats: ["PDF, CSV & Excel (.xlsx)", "100% trên trình duyệt", "Che thông tin cá nhân · NĐ 13"],
    footerNote: "Give.vn · Không gửi tệp lên máy chủ · Minh bạch từng đồng",
  },
  "tai-tro-doi-ung-csr": {
    stats: ["Đối ứng 1:1 minh bạch", "Tiền về thẳng chiến dịch", "0% phí · Bảng đối chiếu"],
    footerNote: "Give.vn · 0% phí nền tảng · Không giữ tiền trung gian",
  },
  "ung-ho-an-toan": {
    stats: ["4 bước ủng hộ an toàn", "47 ngân hàng · Đối soát GV", "0% phí · Tra cứu biên nhận"],
    footerNote: "Give.vn · Tiền về thẳng chiến dịch · Minh bạch từng đồng",
  },
  "tao-chien-dich-minh-bach": {
    stats: ["Khởi tạo nhanh trong 5 phút", "0% phí · Tiền về thẳng", "Sao kê công khai · NĐ 13"],
    footerNote: "Give.vn · Không giữ tiền trung gian · Minh bạch từng đồng",
  },
  "lap-du-toan-giai-ngan": {
    stats: ["Dự toán VNĐ chính xác", "Dự phòng ≤ 15% · Mốc 100%", "100% trình duyệt · In A4"],
    footerNote: "Give.vn · Không gửi dữ liệu lên máy chủ · Minh bạch từng đồng",
  },
  "tao-poster-vietqr": {
    stats: ["47 ngân hàng Việt Nam", "100% trên trình duyệt · NĐ 13", "Xuất PNG, SVG & In A4"],
    footerNote: "Give.vn · Tiền về thẳng tài khoản · Không lưu số tài khoản",
  },
}

/**
 * Builds a sharp, topic-specific plain-Vietnamese Open Graph card model for
 * each canonical `/huong-dan/[slug]` guide page (Give v107B, DOS/Give#1458).
 */
export function buildPublicGuideDetailOgCardModel(guide: PublicGuide): BrandOgCardModel {
  const spec = Object.hasOwn(PUBLIC_GUIDE_DETAIL_OG_SPECS, guide.id)
    ? PUBLIC_GUIDE_DETAIL_OG_SPECS[guide.id]
    : undefined
  if (!spec) {
    return buildPublicGuidesOgCardModel()
  }

  return buildBrandOgCardModel({
    eyebrow: `Hướng dẫn · ${guide.audienceLabel} · ${guide.estimatedTimeVi}`,
    headline: guide.title,
    subtitle: guide.summary,
    stats: spec.stats,
    footer: `give.vn/huong-dan/${guide.id}`,
    footerNote: spec.footerNote,
  })
}

/**
 * Renders a crisp 1200x630 editorial Open Graph PNG card for Give landing and
 * demo routes (DOS/Give#519).
 *
 * Security invariants:
 * - Zero SSRF: loads ONLY bundled local Be Vietnam Pro TTFs via `loadOgFonts()`.
 * - Sanitizes all text through `sanitizeOgText()` so Satori never triggers
 *   outbound Twemoji or external font fetches.
 * - Uses exclusively `OG_COLORS` tokens aligned with DESIGN.md.
 */
export async function renderBrandOgCard(
  model: BrandOgCardModel,
  options?: { cacheable?: boolean }
): Promise<ImageResponse> {
  const safe = buildBrandOgCardModel(model)
  const fonts = await loadOgFonts()

  const shieldIcon = createElement(
    "svg",
    {
      width: "18",
      height: "18",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: OG_COLORS.primary,
      strokeWidth: "2.5",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      style: { marginRight: "8px" },
    },
    createElement("path", { d: "M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6Z" }),
    createElement("path", { d: "m9 12 2 2 4-4" })
  )

  const checkIcon = () =>
    createElement(
      "svg",
      {
        width: "18",
        height: "18",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: OG_COLORS.primary,
        strokeWidth: "2.5",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        style: { marginRight: "10px" },
      },
      createElement("path", { d: "M20 6 9 17l-5-5" })
    )

  const cardTree = createElement(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: OG_COLORS.bg,
        color: OG_COLORS.text,
        fontFamily: `"${OG_FONT_FAMILY}"`,
      },
    },
    // Top brand accent strip
    createElement("div", {
      style: {
        width: "100%",
        height: "10px",
        backgroundColor: OG_COLORS.primary,
        display: "flex",
      },
    }),
    // Main card body
    createElement(
      "div",
      {
        style: {
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "44px 64px 40px",
        },
      },
      // Top row: Eyebrow badge + Give wordmark
      createElement(
        "div",
        {
          style: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          },
        },
        createElement(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              backgroundColor: OG_COLORS.primarySoft,
              color: OG_COLORS.primary,
              fontSize: "18px",
              fontWeight: 700,
              padding: "8px 16px",
              borderRadius: "4px",
            },
          },
          shieldIcon,
          safe.eyebrow
        ),
        createElement(
          "div",
          { style: { display: "flex", alignItems: "center" } },
          createElement(
            "div",
            {
              style: {
                width: "36px",
                height: "36px",
                borderRadius: "4px",
                backgroundColor: OG_COLORS.primary,
                color: OG_COLORS.primaryFg,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "22px",
                fontWeight: 700,
                marginRight: "10px",
              },
            },
            "G"
          ),
          createElement(
            "div",
            {
              style: {
                display: "flex",
                fontSize: "28px",
                fontWeight: 700,
                color: OG_COLORS.text,
              },
            },
            "Give"
          )
        )
      ),
      // Hero headline + subtitle
      createElement(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            marginTop: "16px",
            marginBottom: "16px",
          },
        },
        createElement(
          "div",
          {
            style: {
              display: "flex",
              maxWidth: "880px",
              fontSize: "48px",
              fontWeight: 700,
              lineHeight: 1.2,
              color: OG_COLORS.text,
            },
          },
          safe.headline
        ),
        createElement(
          "div",
          {
            style: {
              display: "flex",
              marginTop: "18px",
              fontSize: "22px",
              lineHeight: 1.45,
              color: OG_COLORS.muted,
            },
          },
          safe.subtitle
        )
      ),
      // 3 crisp stat chips + bottom domain strip
      createElement(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
          },
        },
        createElement(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              marginBottom: "28px",
            },
          },
          ...safe.stats.map((stat, index) =>
            createElement(
              "div",
              {
                key: `${index}-${stat}`,
                style: {
                  display: "flex",
                  alignItems: "center",
                  backgroundColor: OG_COLORS.surface,
                  border: `1px solid ${OG_COLORS.border}`,
                  borderRadius: "4px",
                  padding: "12px 20px",
                  marginRight: index < safe.stats.length - 1 ? "16px" : "0px",
                  fontSize: "19px",
                  fontWeight: 700,
                  color: OG_COLORS.text,
                },
              },
              checkIcon(),
              stat
            )
          )
        ),
        createElement(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: "18px",
              borderTop: `1px solid ${OG_COLORS.border}`,
            },
          },
          createElement(
            "span",
            {
              style: {
                display: "flex",
                fontSize: "18px",
                color: OG_COLORS.muted,
              },
            },
            safe.footerNote
          ),
          createElement(
            "span",
            {
              style: {
                display: "flex",
                fontSize: "20px",
                fontWeight: 700,
                color: OG_COLORS.primary,
              },
            },
            safe.footer
          )
        )
      )
    )
  )

  return new ImageResponse(cardTree, {
    ...OG_IMAGE_SIZE,
    headers: ogImageHeaders(options?.cacheable ?? true),
    fonts: ogFontsOption(fonts),
  })
}
