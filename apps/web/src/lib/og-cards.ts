import { readFile } from "node:fs/promises"

import { isPublicCampaignVisible, isPublicStatus, type CampaignStatus } from "./campaigns"
import { PUBLIC_COVER_CACHE } from "./cover-route"
import { formatDate, formatVnd } from "./format"
import { isNavigableOrganizerHandle, organizerInitial } from "./organizer-handle"
import { ORGANIZER_KIND_LABELS, type PublicOrganizerProfile } from "./organizer-profile"
import type { OrganizerScorecard } from "./organizer-scorecard"
import type { PlatformStats } from "./platform-stats"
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

/** Strips ASCII control chars and normalizes whitespace before truncating by Unicode code points. */
export function sanitizeOgText(text: string | null | undefined, maxChars: number): string {
  if (!text) return ""
  const stripped = text.replace(/[\u0000-\u001f\u007f]/g, " ")
  return truncateCodePoints(stripped, maxChars)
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
  const campaignHelper =
    stats.liveCampaignCount > 0
      ? `${formatOgCount(stats.liveCampaignCount)} đang gây quỹ`
      : "Đã ghi nhận trên sổ cái công khai"

  const footerLeft =
    stats.totalContributorsCount > 0
      ? `${formatOgCount(stats.totalContributorsCount)} lượt ủng hộ & đồng hành trên sổ cái công khai`
      : "Mỗi chiến dịch một tài khoản riêng · Nghị định 93/2021"

  return {
    headline,
    subtitle,
    metrics: [
      {
        label: "Tiền ủng hộ đã vào tài khoản",
        value: formatVnd(stats.totalVerifiedInflowVnd),
        helper: "Đã đối chiếu sao kê ngân hàng",
        tone: "default",
      },
      {
        label: "Chi tiêu đã giải trình",
        ...explained,
      },
      {
        label: "Chiến dịch công khai",
        value: formatOgCount(stats.publicCampaignCount),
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
  const campaignHelper =
    stats.liveCampaignCount > 0
      ? `${formatOgCount(stats.liveCampaignCount)} chiến dịch đang gây quỹ`
      : "Trên sổ cái công khai"

  const footerLeft =
    stats.totalContributorsCount > 0
      ? `${formatOgCount(stats.totalContributorsCount)} lượt ủng hộ & đồng hành · Tải CSV tự kiểm chứng`
      : "Tải CSV sao kê · Tự kiểm chứng độc lập không cần tài khoản"

  return {
    badge,
    secondaryBadge,
    headline,
    subtitle,
    metrics: [
      {
        label: "Tiền ủng hộ đã vào tài khoản",
        value: formatVnd(stats.totalVerifiedInflowVnd),
        helper: "Không tính tự nạp & cam kết chưa góp",
        tone: "default",
      },
      {
        label: "Chi tiêu đã giải trình",
        ...explained,
      },
      {
        label: "Chiến dịch công khai",
        value: formatOgCount(stats.publicCampaignCount),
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
  const initial = organizerInitial(displayName) || "G"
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
  const campaignHelper =
    scorecard.liveCampaignCount > 0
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
      {
        label: "Tiền ủng hộ đã vào tài khoản",
        value: formatVnd(scorecard.totalVerifiedRaisedVnd),
        helper: "Đã đối chiếu sao kê ngân hàng",
        tone: "default",
      },
      {
        label: "Chi tiêu đã giải trình",
        ...explained,
      },
      {
        label: "Chiến dịch công khai",
        value: formatOgCount(scorecard.publicCampaignCount),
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
