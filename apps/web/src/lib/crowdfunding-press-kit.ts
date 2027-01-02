import { isPublicStatus, type CampaignStatus, type CampaignType } from "./campaigns"
import {
  CROWDFUNDING_FALLBACK_TITLE,
  CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN,
  resolveCrowdfundingLaunchUrl,
  sanitizeCrowdfundingOrigin,
  sanitizeCrowdfundingSlug,
  scrubCrowdfundingTitle,
} from "./crowdfunding-launch-kit"
import { formatDate, formatVnd, progressPercent } from "./format"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure, client-safe Vietnamese Creator Press Kit & Community Pitch Generator
 * for `back` crowdfunding campaigns (`Give v142F`, `DOS/Give#1853`).
 *
 * Generates 4 Vietnam-native outreach formats deterministically (`0 đồng` AI):
 * 1. Bài chia sẻ cộng đồng Facebook Group (story-first, anti-spam)
 * 2. Bài giới thiệu Discord / Reddit cộng đồng (structured specs + timeline + ledger)
 * 3. Kịch bản video ngắn TikTok / Reels 45 giây (Hook 0-3s, Demo 3-20s, Gói quà / Early Bird 20-35s, Sao kê & CTA 35-45s)
 * 4. Tin nhắn mời KOL / Reviewer trải nghiệm bản mẫu (concise, respectful DM)
 *
 * Security, Decree 13/2023 zero-PII, Safari < 16.4 & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; `0 đồng` AI spend.
 * - Lookbehind-free regexes only (Safari < 16.4 safe).
 * - Zero U+2014 em-dashes in generated copy, labels, and `.md`/`.txt` exports.
 * - Strict canonical HTTPS URL allowlisting (`https://give.vn` or safe non-PII,
 *   non-`GV` `https://<sub >.give.vn`).
 * - Never accepts or emits organizer phone, personal email, bank account number,
 *   CCCD, `GV...` transfer codes, or unverified claims; every generated template
 *   and export bundle passes a fail-closed zero-PII, zero-`GV`, zero-U+2014 check.
 */

export type CrowdfundingPressKitChannelId =
  "facebook_group" | "discord_reddit" | "tiktok_script_45s" | "kol_reviewer_dm"

export type CrowdfundingPressKitExportFormat = "md" | "txt"

export interface CrowdfundingPressKitTierInput {
  readonly title: string
  readonly amountVnd: number
  readonly isEarlyBird?: boolean
  readonly deliveryLabel?: string | null
  readonly remainingSlots?: number | null
  readonly quantityLimit?: number | null
}

export interface CrowdfundingPressKitMilestoneInput {
  readonly title: string
  readonly dateLabel?: string | null
  readonly detail?: string | null
}

export interface CrowdfundingPressKitRawTierInput {
  readonly id: string
  readonly title: string
  readonly min_amount: number
  readonly quantity_limit: number | null
  readonly quantity_claimed: number
  readonly estimated_delivery: string | null
  readonly status: "active" | "retired"
  readonly sort_order: number
  readonly is_early_bird: boolean
  readonly available_until: string | null
}

export interface CrowdfundingPressKitRawMilestoneInput {
  readonly title: string
  readonly target_amount?: number | null
  readonly unlock_note?: string | null
  readonly sort_order?: number
}

export interface CrowdfundingPressKitInput {
  readonly title: string
  readonly slug: string
  readonly type?: CampaignType
  readonly status: CampaignStatus
  readonly summary?: string | null
  readonly categoryLabel?: string | null
  readonly goalVnd?: number | null
  readonly stretchGoalVnd?: number | null
  readonly raisedVnd?: number | null
  readonly backersCount?: number | null
  readonly startsAt?: string | null
  readonly endsAt?: string | null
  readonly durationDays?: number | null
  readonly periodLabel?: string | null
  readonly paymentsStoppedAt?: string | null
  readonly hasActiveTiers?: boolean
  readonly earlyBirdAvailable?: boolean
  readonly rewardTiers?: readonly CrowdfundingPressKitTierInput[] | null
  readonly milestones?: readonly CrowdfundingPressKitMilestoneInput[] | null
  /** True only for illustrative read-only sample previews under `/trai-nghiem/[slug]`. */
  readonly isDemo?: boolean
  readonly origin?: string | null
  readonly now?: Date
}

export interface SanitizedPressKitTier {
  readonly title: string
  readonly amountVnd: number
  readonly isEarlyBird: boolean
  readonly deliveryLabel: string | null
  readonly remainingSlots: number | null
}

export interface SanitizedPressKitMilestone {
  readonly title: string
  readonly dateLabel: string | null
  readonly detail: string | null
}

export interface CrowdfundingPressKitChannel {
  readonly id: CrowdfundingPressKitChannelId
  readonly stepNumber: 1 | 2 | 3 | 4
  readonly tabLabel: string
  readonly title: string
  readonly channelBadge: string
  readonly hint: string
  readonly copyLabel: string
  readonly copyName: string
  readonly body: string
}

export interface CrowdfundingPressKitModel {
  readonly origin: string
  readonly safeSlug: string | null
  readonly cleanTitle: string
  readonly cleanSummary: string | null
  readonly cleanCategory: string | null
  readonly isDemo: boolean
  readonly campaignUrl: string
  readonly statementUrl: string | null
  readonly hasCanonicalCampaignUrl: boolean
  readonly goalVnd: number | null
  readonly stretchGoalVnd: number | null
  readonly raisedVnd: number | null
  readonly percent: number | null
  readonly backersCount: number | null
  readonly durationLabel: string | null
  readonly hasActiveTiers: boolean
  readonly earlyBirdAvailable: boolean
  readonly highlightTiers: readonly SanitizedPressKitTier[]
  readonly milestones: readonly SanitizedPressKitMilestone[]
  readonly defaultChannel: CrowdfundingPressKitChannelId
  readonly channels: readonly [
    CrowdfundingPressKitChannel,
    CrowdfundingPressKitChannel,
    CrowdfundingPressKitChannel,
    CrowdfundingPressKitChannel,
  ]
}

export interface CrowdfundingPressKitBundle {
  readonly format: CrowdfundingPressKitExportFormat
  readonly filename: string
  readonly mimeType: string
  readonly content: string
}

export const CROWDFUNDING_PRESS_KIT_DEFAULT_CHANNEL: CrowdfundingPressKitChannelId = "facebook_group"
export const CROWDFUNDING_PRESS_KIT_MAX_TIERS = 3
export const CROWDFUNDING_PRESS_KIT_MAX_MILESTONES = 4
export const CROWDFUNDING_PRESS_KIT_SUMMARY_MAX = 220
export const CROWDFUNDING_PRESS_KIT_CATEGORY_MAX = 60
export const CROWDFUNDING_PRESS_KIT_TIER_TITLE_MAX = 80
export const CROWDFUNDING_PRESS_KIT_MILESTONE_TITLE_MAX = 90
export const CROWDFUNDING_PRESS_KIT_DETAIL_MAX = 140
export const CROWDFUNDING_PRESS_KIT_FILENAME_SLUG_MAX = 60

const MAX_SAFE_VND = 1_000_000_000_000_000
const DAY_MS = 24 * 60 * 60 * 1000
const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")
const EM_DASH_RE = /\u2014/g
const WWW_DOMAIN_RE = /(^|[^\p{L}0-9._-])www\.[^\s<>"')\]}]+/giu
const UNTRUSTED_URL_RE = /(?:https?:\/\/|(?:^|[^\p{L}0-9._-])www\.)/iu
const TERMINAL_PUNCT_RE = /[.!?…]$/u
const DELIVERY_ISO_RE = /^(\d{4})-(\d{2})(?:-\d{2})?$/

function scrubPressKitText(raw: string | null | undefined, maxChars: number): string {
  if (typeof raw !== "string") return ""
  const preNormalized = raw
    .normalize("NFKC")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(WWW_DOMAIN_RE, (_full, lead: string) => `${lead} `)
  const scrubbed = scrubCrowdfundingTitle(preNormalized, maxChars)
  if (!scrubbed) return ""
  return scrubbed
    .replace(WWW_DOMAIN_RE, (_full, lead: string) => `${lead} `)
    .replace(EM_DASH_RE, " - ")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013·|,:;]+|[\s\-\u2013·|,:;]+$/g, "")
    .trim()
}

function ensureTerminalPunctuation(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ""
  return TERMINAL_PUNCT_RE.test(trimmed) ? trimmed : `${trimmed}.`
}

function normalizePositiveVnd(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded <= 0 || rounded > MAX_SAFE_VND) return null
  return rounded
}

function normalizeNonNegativeVnd(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded < 0 || rounded > MAX_SAFE_VND) return null
  return rounded
}

function normalizePositiveCount(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded <= 0 || rounded > Number.MAX_SAFE_INTEGER) return null
  return rounded
}

function formatCleanVnd(amount: number): string {
  return formatVnd(amount)
    .replace(/\u00a0/g, " ")
    .replace(EM_DASH_RE, "-")
}

function parseValidTimestamp(iso: string | null | undefined): number | null {
  if (typeof iso !== "string" || !iso.trim()) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}

function formatSafeDate(iso: string | null | undefined): string | null {
  const ms = parseValidTimestamp(iso)
  if (ms === null) return null
  return formatDate(new Date(ms).toISOString()).replace(EM_DASH_RE, "-")
}

function formatDeliveryMonth(isoDate: string | null | undefined): string | null {
  if (typeof isoDate !== "string") return null
  const match = DELIVERY_ISO_RE.exec(isoDate.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (year < 2024 || year > 2100 || month < 1 || month > 12) return null
  return `Dự kiến giao ${String(month).padStart(2, "0")}/${year}`
}

/**
 * Selects up to 3 active, available reward tiers from raw `give.reward_tiers`
 * rows for the Press Kit (Early Bird first, then creator `sort_order`).
 * Strictly returns public, zero-PII metadata.
 */
export function selectPressKitHighlightTiers(
  tiers: readonly CrowdfundingPressKitRawTierInput[] | null | undefined,
  now: Date = new Date()
): CrowdfundingPressKitTierInput[] {
  if (!tiers || tiers.length === 0) return []
  const nowMs = Number.isNaN(now.getTime()) ? Date.now() : now.getTime()

  const eligible = tiers.filter((tier) => {
    if (tier.status !== "active") return false
    if (tier.quantity_limit !== null && tier.quantity_claimed >= tier.quantity_limit) return false
    if (tier.available_until) {
      const expiresMs = Date.parse(tier.available_until)
      if (Number.isFinite(expiresMs) && expiresMs <= nowMs) return false
    }
    return normalizePositiveVnd(tier.min_amount) !== null
  })

  const sorted = [...eligible].sort((a, b) => {
    if (a.is_early_bird !== b.is_early_bird) return a.is_early_bird ? -1 : 1
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    return a.min_amount - b.min_amount
  })

  return sorted.slice(0, CROWDFUNDING_PRESS_KIT_MAX_TIERS).map((tier) => {
    const remainingSlots =
      tier.quantity_limit !== null ? Math.max(0, tier.quantity_limit - tier.quantity_claimed) : null
    return {
      title: tier.title,
      amountVnd: tier.min_amount,
      isEarlyBird: tier.is_early_bird,
      deliveryLabel: formatDeliveryMonth(tier.estimated_delivery),
      remainingSlots,
      quantityLimit: tier.quantity_limit,
    }
  })
}

/**
 * Selects up to 4 public campaign milestones for the Discord/Reddit timeline
 * block in the Press Kit. Strictly returns public, zero-PII metadata.
 */
export function selectPressKitMilestones(
  milestones: readonly CrowdfundingPressKitRawMilestoneInput[] | null | undefined
): CrowdfundingPressKitMilestoneInput[] {
  if (!milestones || milestones.length === 0) return []
  const sorted = [...milestones].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  return sorted.slice(0, CROWDFUNDING_PRESS_KIT_MAX_MILESTONES).map((ms) => {
    const targetVnd = normalizePositiveVnd(ms.target_amount)
    return {
      title: ms.title,
      dateLabel: targetVnd !== null ? `Mốc ${formatCleanVnd(targetVnd)}` : null,
      detail: ms.unlock_note ?? null,
    }
  })
}

function sanitizeTiers(rawTiers: readonly CrowdfundingPressKitTierInput[] | null | undefined): SanitizedPressKitTier[] {
  if (!rawTiers || rawTiers.length === 0) return []
  const result: SanitizedPressKitTier[] = []

  for (const raw of rawTiers) {
    if (result.length >= CROWDFUNDING_PRESS_KIT_MAX_TIERS) break
    if (
      typeof raw.remainingSlots === "number" &&
      (!Number.isFinite(raw.remainingSlots) || Math.round(raw.remainingSlots) <= 0)
    ) {
      continue
    }
    if (
      typeof raw.quantityLimit === "number" &&
      (!Number.isFinite(raw.quantityLimit) || Math.round(raw.quantityLimit) <= 0)
    ) {
      continue
    }
    const amountVnd = normalizePositiveVnd(raw.amountVnd)
    if (amountVnd === null) continue
    const cleanTierTitle = scrubPressKitText(raw.title, CROWDFUNDING_PRESS_KIT_TIER_TITLE_MAX)
    if (!cleanTierTitle) continue
    const cleanDelivery = raw.deliveryLabel ? scrubPressKitText(raw.deliveryLabel, 60) || null : null
    const remainingSlots = normalizePositiveCount(raw.remainingSlots)
    result.push({
      title: cleanTierTitle,
      amountVnd,
      isEarlyBird: raw.isEarlyBird === true,
      deliveryLabel: cleanDelivery,
      remainingSlots,
    })
  }

  return result
}

function sanitizeMilestones(
  rawMilestones: readonly CrowdfundingPressKitMilestoneInput[] | null | undefined
): SanitizedPressKitMilestone[] {
  if (!rawMilestones || rawMilestones.length === 0) return []
  const result: SanitizedPressKitMilestone[] = []

  for (const raw of rawMilestones) {
    if (result.length >= CROWDFUNDING_PRESS_KIT_MAX_MILESTONES) break
    const cleanTitle = scrubPressKitText(raw.title, CROWDFUNDING_PRESS_KIT_MILESTONE_TITLE_MAX)
    if (!cleanTitle) continue
    const cleanDate = raw.dateLabel ? scrubPressKitText(raw.dateLabel, 50) || null : null
    const cleanDetail = raw.detail ? scrubPressKitText(raw.detail, CROWDFUNDING_PRESS_KIT_DETAIL_MAX) || null : null
    result.push({
      title: cleanTitle,
      dateLabel: cleanDate,
      detail: cleanDetail,
    })
  }

  return result
}

function resolvePressKitUrl(
  slug: string | null | undefined,
  origin: string | null | undefined,
  isDemo: boolean
): { origin: string; safeSlug: string | null; campaignUrl: string; hasCanonicalCampaignUrl: boolean } {
  if (!isDemo) {
    return resolveCrowdfundingLaunchUrl(slug, origin)
  }
  const safeOrigin = sanitizeCrowdfundingOrigin(origin)
  const safeSlug = sanitizeCrowdfundingSlug(slug)
  if (!safeSlug) {
    return {
      origin: safeOrigin,
      safeSlug: null,
      campaignUrl: `${safeOrigin}/trai-nghiem`,
      hasCanonicalCampaignUrl: false,
    }
  }
  return {
    origin: safeOrigin,
    safeSlug,
    campaignUrl: `${safeOrigin}/trai-nghiem/${safeSlug}`,
    hasCanonicalCampaignUrl: true,
  }
}

function buildDurationLabel(input: {
  startsAt?: string | null
  endsAt?: string | null
  durationDays?: number | null
  periodLabel?: string | null
}): string | null {
  const startMs = parseValidTimestamp(input.startsAt)
  const endMs = parseValidTimestamp(input.endsAt)
  const startDate = formatSafeDate(input.startsAt)
  const endDate = formatSafeDate(input.endsAt)
  const explicitDays = normalizePositiveCount(input.durationDays)

  if (startMs !== null && endMs !== null && endMs > startMs && startDate && endDate) {
    const computedDays = Math.max(1, Math.round((endMs - startMs) / DAY_MS))
    return `${COUNT_FORMAT.format(computedDays)} ngày (từ ${startDate} đến ${endDate})`
  }
  if (endDate) {
    return explicitDays !== null ? `${COUNT_FORMAT.format(explicitDays)} ngày (đến ${endDate})` : `đến ngày ${endDate}`
  }
  if (startDate) {
    return explicitDays !== null
      ? `${COUNT_FORMAT.format(explicitDays)} ngày (dự kiến mở ${startDate})`
      : `dự kiến mở ngày ${startDate}`
  }
  if (explicitDays !== null) {
    return `${COUNT_FORMAT.format(explicitDays)} ngày`
  }
  const cleanPeriod = scrubPressKitText(input.periodLabel, 60)
  return cleanPeriod || null
}

function isActivePressKitStage(
  input: Pick<CrowdfundingPressKitInput, "status" | "endsAt" | "paymentsStoppedAt" | "isDemo">,
  now: Date
): boolean {
  if (input.isDemo === true) return true
  if (input.paymentsStoppedAt != null) return false
  if (input.status === "approved") return true
  if (input.status !== "live") return false
  const endsAtMs = parseValidTimestamp(input.endsAt)
  if (endsAtMs !== null && endsAtMs <= now.getTime()) return false
  return true
}

interface PressKitBodyContext {
  readonly displayTitle: string
  readonly cleanSummary: string | null
  readonly cleanCategory: string | null
  readonly isDemo: boolean
  readonly isPrelaunch: boolean
  readonly goalVnd: number | null
  readonly stretchGoalVnd: number | null
  readonly raisedVnd: number | null
  readonly percent: number | null
  readonly backersCount: number | null
  readonly durationLabel: string | null
  readonly hasActiveTiers: boolean
  readonly earlyBirdAvailable: boolean
  readonly highlightTiers: readonly SanitizedPressKitTier[]
  readonly milestones: readonly SanitizedPressKitMilestone[]
  readonly campaignUrl: string
  readonly statementUrl: string | null
}

function formatTierLine(tier: SanitizedPressKitTier, isPrelaunch = false): string {
  const parts: string[] = [`${tier.title}: ${formatCleanVnd(tier.amountVnd)}`]
  const badges: string[] = []
  if (tier.isEarlyBird) badges.push("suất Early Bird")
  if (tier.remainingSlots !== null) {
    badges.push(
      isPrelaunch
        ? `giới hạn ${COUNT_FORMAT.format(tier.remainingSlots)} suất`
        : `còn ${COUNT_FORMAT.format(tier.remainingSlots)} suất`
    )
  }
  if (tier.deliveryLabel) badges.push(tier.deliveryLabel)
  if (badges.length > 0) {
    parts.push(`(${badges.join(", ")})`)
  }
  return `- ${parts.join(" ")}`
}

function buildProgressFactLine(ctx: PressKitBodyContext): string | null {
  const backersSuffix = ctx.backersCount !== null ? ` từ ${COUNT_FORMAT.format(ctx.backersCount)} người đồng hành` : ""
  if (ctx.raisedVnd !== null && ctx.goalVnd !== null && ctx.percent !== null) {
    return `Tiến độ hiện tại: ${formatCleanVnd(ctx.raisedVnd)} / ${formatCleanVnd(ctx.goalVnd)} (${ctx.percent}%)${backersSuffix}.`
  }
  if (ctx.goalVnd !== null) {
    return `Mục tiêu gọi vốn: ${formatCleanVnd(ctx.goalVnd)}${backersSuffix}.`
  }
  if (ctx.backersCount !== null) {
    return `Đã có ${COUNT_FORMAT.format(ctx.backersCount)} người đồng hành cùng dự án.`
  }
  return null
}

function buildLinksBlock(campaignUrl: string, statementUrl: string | null, primaryLabel: string): string {
  if (statementUrl) {
    return `${primaryLabel}: ${campaignUrl}\nTheo dõi sổ cái công khai: ${statementUrl}`
  }
  return `${primaryLabel}: ${campaignUrl}`
}

function buildFacebookGroupBody(ctx: PressKitBodyContext): string {
  const demoTag = ctx.isDemo ? " (Nội dung mẫu minh họa trên Give.vn)" : ""
  const categoryLead = ctx.cleanCategory ? ` thuộc mảng ${ctx.cleanCategory}` : ""
  const introHeading = `Chào cả nhà trong group, tụi mình xin phép chia sẻ hành trình làm dự án "${ctx.displayTitle}"${categoryLead}.${demoTag}`

  const storyParagraph = ctx.cleanSummary
    ? `Câu chuyện ngắn gọn: ${ctx.cleanSummary}`
    : "Sau thời gian dài tự thiết kế, làm bản mẫu và chỉnh sửa theo góp ý của cộng đồng, tụi mình quyết định đưa dự án lên gọi vốn cộng đồng minh bạch trên Give.vn để cùng mọi người hoàn thiện phiên bản chỉn chu nhất."

  const factsLines: string[] = []
  const progressFact = buildProgressFactLine(ctx)
  if (progressFact) factsLines.push(`- ${progressFact}`)
  if (ctx.stretchGoalVnd !== null) {
    factsLines.push(`- Mục tiêu mở rộng (Stretch Goal): ${formatCleanVnd(ctx.stretchGoalVnd)}.`)
  }
  if (ctx.durationLabel) {
    factsLines.push(`- Thời gian gọi vốn: ${ctx.durationLabel}.`)
  }
  if (ctx.isPrelaunch) {
    factsLines.push("- Trạng thái: Sắp ra mắt (mở đăng ký nhận thông báo sớm khi khai màn).")
  }

  const tierBlock =
    ctx.highlightTiers.length > 0
      ? [
          ctx.isPrelaunch
            ? "Một vài gói quà tri ân dự kiến mở cho người đồng hành sớm:"
            : "Một vài gói quà tri ân dành cho người đồng hành sớm:",
          ...ctx.highlightTiers.map((tier) => formatTierLine(tier, ctx.isPrelaunch)),
        ].join("\n")
      : null

  const transparencyLine =
    "Lý do tụi mình chọn Give.vn: 0% phí nền tảng, chỉ nhận tiền triển khai khi đạt 100% mục tiêu và toàn bộ dòng tiền thu - chi đều công khai trên sổ cái để cộng đồng tự đối chiếu."

  const communityCta =
    "Tụi mình rất mong nhận thêm góp ý thật lòng từ anh chị em trong group về ý tưởng, chất lượng bản mẫu hoặc những điểm cần cải thiện. Ai quan tâm có thể xem hồ sơ chi tiết ở đường dẫn bên dưới:"

  return [
    introHeading,
    storyParagraph,
    factsLines.length > 0 ? ["Thông tin nhanh về dự án:", ...factsLines].join("\n") : null,
    tierBlock,
    transparencyLine,
    communityCta,
    buildLinksBlock(ctx.campaignUrl, ctx.statementUrl, "Trang dự án chính thức trên Give.vn"),
  ]
    .filter((block): block is string => Boolean(block))
    .join("\n\n")
}

function buildDiscordRedditBody(ctx: PressKitBodyContext): string {
  const categorySuffix = ctx.cleanCategory ? ` | ${ctx.cleanCategory}` : ""
  const header = `[Showcase${categorySuffix}] ${ctx.displayTitle}`

  const overviewLines: string[] = ["**1. Tổng quan dự án**"]
  if (ctx.cleanSummary) {
    overviewLines.push(`- Mô tả: ${ctx.cleanSummary}`)
  } else {
    overviewLines.push("- Mô tả: Dự án sáng tạo gọi vốn cộng đồng minh bạch trên Give.vn.")
  }
  const progressFact = buildProgressFactLine(ctx)
  if (progressFact) overviewLines.push(`- ${progressFact}`)
  if (ctx.stretchGoalVnd !== null) {
    overviewLines.push(`- Stretch Goal: ${formatCleanVnd(ctx.stretchGoalVnd)}`)
  }
  if (ctx.durationLabel) {
    overviewLines.push(`- Thời hạn gọi vốn: ${ctx.durationLabel}`)
  }
  if (ctx.isPrelaunch) {
    overviewLines.push("- Trạng thái: Sắp ra mắt (đăng ký nhận thông báo sớm khi khai màn)")
  }
  if (ctx.isDemo) {
    overviewLines.push("- Lưu ý: Đây là bản xem trước từ dữ liệu dự án mẫu minh họa trên Give.vn.")
  }

  let sectionIndex = 2
  const blocks: string[] = [header, overviewLines.join("\n")]

  if (ctx.highlightTiers.length > 0) {
    blocks.push(
      [
        `**${sectionIndex}. ${ctx.isPrelaunch ? "Các gói quà tri ân dự kiến" : "Các gói quà tri ân nổi bật"}**`,
        ...ctx.highlightTiers.map((tier) => formatTierLine(tier, ctx.isPrelaunch)),
      ].join("\n")
    )
    sectionIndex += 1
  }

  if (ctx.milestones.length > 0) {
    const milestoneLines = ctx.milestones.map((ms, idx) => {
      const datePart = ms.dateLabel ? ` (${ms.dateLabel})` : ""
      const detailPart = ms.detail ? `: ${ms.detail}` : ""
      return `- Mốc ${idx + 1}: ${ms.title}${datePart}${detailPart}`
    })
    blocks.push([`**${sectionIndex}. Lộ trình sản xuất & triển khai**`, ...milestoneLines].join("\n"))
    sectionIndex += 1
  } else {
    blocks.push(
      [
        `**${sectionIndex}. Lộ trình sản xuất & cập nhật**`,
        "- Toàn bộ các mốc sản xuất, kiểm thử bản mẫu và tiến độ bàn giao sẽ được cập nhật công khai trực tiếp trên trang dự án Give.vn.",
      ].join("\n")
    )
    sectionIndex += 1
  }

  blocks.push(
    [
      `**${sectionIndex}. Cam kết minh bạch sổ cái (Give.vn)**`,
      "- 0% phí nền tảng cho tác giả và người đồng hành.",
      "- Cơ chế All-or-Nothing: chỉ triển khai khi đạt 100% mục tiêu gọi vốn.",
      "- Mọi khoản thu - chi và chứng từ tiến độ đều đối chiếu công khai trên sổ cái.",
    ].join("\n")
  )
  sectionIndex += 1

  blocks.push(
    [
      `**${sectionIndex}. Liên kết xác minh & góp ý**`,
      buildLinksBlock(ctx.campaignUrl, ctx.statementUrl, "- Trang dự án chính thức"),
      "- Rất mong nhận góp ý thẳng thắn của cộng đồng ngay trong bình luận bên dưới!",
    ].join("\n")
  )

  return blocks.join("\n\n")
}

function buildTikTokScript45sBody(ctx: PressKitBodyContext): string {
  const header = ctx.isDemo
    ? `[Kịch bản mẫu minh họa - TikTok / Reels 45 giây] ${ctx.displayTitle}`
    : `[Kịch bản TikTok / Reels 45 giây] ${ctx.displayTitle}`
  const earlyBirdTier = ctx.highlightTiers.find((tier) => tier.isEarlyBird) ?? null
  const primaryTier = earlyBirdTier ?? ctx.highlightTiers[0] ?? null

  const hookBeat = [
    "[0-3 giây - Hook mở đầu]",
    "- Hình ảnh: Cận cảnh sản phẩm hoặc bản mẫu thực tế ngay giây đầu tiên, chữ to rõ trên màn hình.",
    `- Lời thoại: "Tụi mình đã tự tay làm '${ctx.displayTitle}' như thế nào và vì sao lại chọn gọi vốn minh bạch sao kê 100%?"`,
  ].join("\n")

  const demoDetail = ctx.cleanSummary
    ? ensureTerminalPunctuation(`Điểm cốt lõi tụi mình tập trung là: ${ctx.cleanSummary}`)
    : "Tụi mình tập trung làm thật kỹ từ bản mẫu thử nghiệm, hoàn thiện từng chi tiết theo góp ý thực tế của người dùng Việt."
  const goalDetail = ctx.goalVnd !== null ? ` Mục tiêu đợt gọi vốn này là ${formatCleanVnd(ctx.goalVnd)}.` : ""
  const demoBeat = [
    "[3-20 giây - Demo sản phẩm & câu chuyện]",
    "- Hình ảnh: Quay nhanh 3 góc cận cảnh quá trình tạo mẫu, chi tiết nổi bật và cảm giác cầm trên tay.",
    `- Lời thoại: "${demoDetail}${goalDetail}"`,
  ].join("\n")

  let rewardBeat: string
  if (ctx.earlyBirdAvailable && earlyBirdTier) {
    const slotNote =
      earlyBirdTier.remainingSlots !== null
        ? ctx.isPrelaunch || ctx.isDemo
          ? ` Giới hạn ${COUNT_FORMAT.format(earlyBirdTier.remainingSlots)} suất.`
          : ` Hiện còn ${COUNT_FORMAT.format(earlyBirdTier.remainingSlots)} suất giới hạn.`
        : ""
    const tierSpeech = ctx.isPrelaunch
      ? `Khi dự án chính thức khai màn, tụi mình sẽ mở gói ${earlyBirdTier.title} với mức ${formatCleanVnd(earlyBirdTier.amountVnd)}.${slotNote}`
      : ctx.isDemo
        ? `Ở phần quà tri ân minh họa, dự án có gói ${earlyBirdTier.title} với mức ${formatCleanVnd(earlyBirdTier.amountVnd)}.${slotNote}`
        : `Nếu bạn muốn đồng hành từ đợt đầu, tụi mình đang mở gói ${earlyBirdTier.title} với mức ${formatCleanVnd(earlyBirdTier.amountVnd)}.${slotNote}`
    rewardBeat = [
      "[20-35 giây - Gói Early Bird dành cho người đồng hành sớm]",
      "- Hình ảnh: Hiện rõ bảng quyền lợi gói Early Bird và mức tri ân trên màn hình.",
      `- Lời thoại: "${tierSpeech}"`,
    ].join("\n")
  } else if (ctx.earlyBirdAvailable) {
    const earlyBirdSpeech = ctx.isPrelaunch
      ? "Các suất quà Early Bird dành cho người đồng hành đầu tiên sẽ mở số lượng giới hạn ngay khi dự án khai màn trên Give.vn."
      : ctx.isDemo
        ? "Các suất quà Early Bird minh họa được hiển thị rõ số lượng giới hạn và thời gian giao hàng trên trang dự án mẫu Give.vn."
        : "Các suất quà Early Bird dành cho người đồng hành đầu tiên hiện đang mở số lượng giới hạn ngay trên trang dự án Give.vn."
    rewardBeat = [
      "[20-35 giây - Gói Early Bird dành cho người đồng hành sớm]",
      "- Hình ảnh: Hiện nhanh danh sách các suất quà Early Bird trên trang Give.vn.",
      `- Lời thoại: "${earlyBirdSpeech}"`,
    ].join("\n")
  } else if (primaryTier) {
    const tierSummary = ctx.highlightTiers
      .slice(0, 2)
      .map((tier) => `${tier.title} (${formatCleanVnd(tier.amountVnd)})`)
      .join(" hoặc ")
    const tierSpeech = ctx.isPrelaunch
      ? `Bạn có thể xem trước các gói tri ân dự kiến như ${tierSummary} để chuẩn bị đồng hành ngay từ phút đầu khi dự án mở gọi vốn.`
      : `Bạn có thể chọn gói tri ân phù hợp như ${tierSummary}, mọi mốc sản xuất và bàn giao đều được cập nhật công khai.`
    rewardBeat = [
      "[20-35 giây - Các gói quà tri ân đồng hành]",
      "- Hình ảnh: Lướt nhanh hình ảnh các gói quà tri ân và thời gian dự kiến giao hàng.",
      `- Lời thoại: "${tierSpeech}"`,
    ].join("\n")
  } else {
    const noTierSpeech = ctx.isPrelaunch
      ? "Bấm đăng ký nhận thông báo sớm trên Give.vn để trở thành những người đồng hành đầu tiên ngay khi dự án chính thức mở gọi vốn."
      : "Mỗi lượt đồng hành và chia sẻ của bạn lúc này đều giúp dự án cán mốc 100% để chính thức bước vào giai đoạn sản xuất."
    rewardBeat = [
      "[20-35 giây - Đồng hành cùng dự án từ đợt đầu]",
      "- Hình ảnh: Hiện lộ trình thực hiện và mục tiêu gọi vốn trên trang dự án Give.vn.",
      `- Lời thoại: "${noTierSpeech}"`,
    ].join("\n")
  }

  const ctaGoalLine = ctx.isDemo
    ? 'Bấm link ở bio hoặc bình luận ghim để xem trang dự án mẫu minh họa và trải nghiệm cách hiển thị sao kê công khai trên Give.vn nhé!"'
    : ctx.isPrelaunch
      ? 'Bấm link ở bio hoặc bình luận ghim để xem trước hồ sơ và đăng ký nhận tin khi mở trên Give.vn nhé!"'
      : 'Bấm link ở bio hoặc bình luận ghim để xem hồ sơ chi tiết và theo dõi sao kê công khai trên Give.vn nhé!"'

  const ctaBeat = [
    "[35-45 giây - Cam kết sao kê công khai & CTA]",
    "- Hình ảnh: Quay màn hình trang dự án và mục sao kê minh bạch trên Give.vn, gắn text rõ đường dẫn.",
    `- Lời thoại: "Trên Give.vn không thu phí nền tảng (0% phí), chỉ triển khai khi đạt 100% mục tiêu và sao kê công khai từng giao dịch. ${ctaGoalLine}`,
    buildLinksBlock(ctx.campaignUrl, ctx.statementUrl, "Đường dẫn gắn bio / bình luận ghim"),
  ].join("\n")

  return [header, hookBeat, demoBeat, rewardBeat, ctaBeat].join("\n\n")
}

function buildKolReviewerDmBody(ctx: PressKitBodyContext): string {
  const categoryPart = ctx.cleanCategory ? ` thuộc mảng ${ctx.cleanCategory}` : ""
  const greeting = ctx.isDemo
    ? "Chào anh/chị, (Nội dung tin nhắn mẫu minh họa từ dữ liệu trên Give.vn)"
    : "Chào anh/chị,"

  const stagePhrase = ctx.isDemo
    ? "được giới thiệu ở chế độ dự án mẫu minh họa"
    : ctx.isPrelaunch
      ? "chuẩn bị ra mắt đợt gọi vốn cộng đồng"
      : "mở gọi vốn cộng đồng"
  const intro = `Tụi mình là nhóm thực hiện dự án "${ctx.displayTitle}"${categoryPart}, hiện đang ${stagePhrase} minh bạch trên Give.vn.`

  const summaryLine = ctx.cleanSummary ? `Tóm tắt nhanh về dự án: ${ctx.cleanSummary}` : null

  const factParts: string[] = []
  if (ctx.goalVnd !== null) {
    factParts.push(`Mục tiêu gọi vốn: ${formatCleanVnd(ctx.goalVnd)}`)
  }
  if (ctx.raisedVnd !== null && ctx.goalVnd !== null && ctx.percent !== null) {
    factParts.push(`Hiện đã đạt ${ctx.percent}%`)
  }
  if (ctx.durationLabel) {
    factParts.push(`Thời hạn: ${ctx.durationLabel}`)
  }
  const factsLine = factParts.length > 0 ? `Thông tin xác minh nhanh: ${factParts.join(" · ")}.` : null

  const tierPrefix = ctx.isDemo
    ? "Các mức tri ân minh họa từ"
    : ctx.isPrelaunch
      ? "Các mức tri ân dự kiến từ"
      : "Các mức tri ân đang mở từ"
  const tierLine =
    ctx.highlightTiers.length > 0
      ? `${tierPrefix} ${formatCleanVnd(
          Math.min(...ctx.highlightTiers.map((tier) => tier.amountVnd))
        )} (${ctx.highlightTiers.map((tier) => tier.title).join(", ")}).`
      : null

  const pitchParagraph =
    "Theo dõi các bài chia sẻ và đánh giá của anh/chị bấy lâu nay, tụi mình rất trân trọng góc nhìn khách quan của anh/chị dành cho cộng đồng. Tụi mình rất muốn gửi tặng một bản mẫu trải nghiệm để anh/chị dùng thử và cảm nhận thực tế (hoàn toàn không ràng buộc kịch bản khen ngợi)."

  const verificationBlock = [
    "Anh/chị có thể xem trước toàn bộ hồ sơ dự án, lộ trình và cam kết sao kê công khai (0% phí nền tảng, chỉ triển khai khi đạt 100% mục tiêu) tại đây:",
    buildLinksBlock(
      ctx.campaignUrl,
      ctx.statementUrl,
      ctx.isDemo ? "- Trang dự án mẫu minh họa" : "- Hồ sơ dự án chính thức"
    ),
  ].join("\n")

  const signOff =
    "Nếu anh/chị thấy phù hợp, rất mong nhận phản hồi trực tiếp ngay tại tin nhắn này để tụi mình sắp xếp gửi bản mẫu chu đáo nhất. Cảm ơn anh/chị đã dành thời gian đọc tin!"

  return [greeting, intro, summaryLine, factsLine, tierLine, pitchParagraph, verificationBlock, signOff]
    .filter((block): block is string => Boolean(block))
    .join("\n\n")
}

function isPressKitTextClean(body: string, campaignUrl: string, statementUrl: string | null): boolean {
  if (body.includes("\u2014")) return false
  let probe = body
  if (statementUrl) {
    probe = probe.replaceAll(statementUrl, CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN)
  }
  probe = probe.replaceAll(campaignUrl, CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN)
  const urlProbe = probe.replaceAll(CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN, "")
  if (UNTRUSTED_URL_RE.test(urlProbe)) return false
  return detectTextPiiKinds(probe).length === 0 && !containsGvCode(probe)
}

function buildSafeChannelBody(
  builder: (ctx: PressKitBodyContext) => string,
  ctx: PressKitBodyContext,
  fallbackCtx: PressKitBodyContext
): string {
  const candidate = builder(ctx)
  if (isPressKitTextClean(candidate, ctx.campaignUrl, ctx.statementUrl)) {
    return candidate
  }
  const fallbackCandidate = builder(fallbackCtx)
  if (isPressKitTextClean(fallbackCandidate, fallbackCtx.campaignUrl, fallbackCtx.statementUrl)) {
    return fallbackCandidate
  }
  return builder({
    ...fallbackCtx,
    campaignUrl: CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN,
    statementUrl: null,
  }).replace(EM_DASH_RE, "-")
}

/**
 * Builds the 4-channel Vietnam-native Creator Press Kit & Community Pitch Pack
 * for active `back` crowdfunding campaigns (and `back` demo previews when
 * `isDemo: true`). Returns `null` for `give` campaigns or ended/halted campaigns.
 */
export function buildCrowdfundingPressKit(input: CrowdfundingPressKitInput): CrowdfundingPressKitModel | null {
  if (input.type === "give") return null
  const now = input.now && !Number.isNaN(input.now.getTime()) ? input.now : new Date()
  if (!isActivePressKitStage(input, now)) return null

  const isDemo = input.isDemo === true
  const { origin, safeSlug, campaignUrl, hasCanonicalCampaignUrl } = resolvePressKitUrl(
    input.slug,
    input.origin,
    isDemo
  )
  const statementUrl = !isDemo && safeSlug && isPublicStatus(input.status) ? `${campaignUrl}/sao-ke` : null

  const cleanTitle = scrubPressKitText(input.title, 120) || CROWDFUNDING_FALLBACK_TITLE
  const cleanSummary = scrubPressKitText(input.summary, CROWDFUNDING_PRESS_KIT_SUMMARY_MAX) || null
  const cleanCategory = scrubPressKitText(input.categoryLabel, CROWDFUNDING_PRESS_KIT_CATEGORY_MAX) || null

  const goalVnd = normalizePositiveVnd(input.goalVnd)
  const rawStretchGoal = normalizePositiveVnd(input.stretchGoalVnd)
  const stretchGoalVnd = rawStretchGoal !== null && goalVnd !== null && rawStretchGoal > goalVnd ? rawStretchGoal : null
  const raisedVnd = normalizeNonNegativeVnd(input.raisedVnd)
  const percent = goalVnd !== null && raisedVnd !== null ? progressPercent(raisedVnd, goalVnd) : null
  const backersCount = normalizePositiveCount(input.backersCount)
  const durationLabel = buildDurationLabel({
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    durationDays: input.durationDays,
    periodLabel: input.periodLabel,
  })

  const highlightTiers = sanitizeTiers(input.rewardTiers)
  const milestones = sanitizeMilestones(input.milestones)
  const earlyBirdAvailable = input.earlyBirdAvailable === true || highlightTiers.some((tier) => tier.isEarlyBird)
  const hasActiveTiers = input.hasActiveTiers === true || highlightTiers.length > 0 || earlyBirdAvailable
  const isPrelaunch = !isDemo && input.status === "approved"

  const ctx: PressKitBodyContext = {
    displayTitle: cleanTitle,
    cleanSummary,
    cleanCategory,
    isDemo,
    isPrelaunch,
    goalVnd,
    stretchGoalVnd,
    raisedVnd,
    percent,
    backersCount,
    durationLabel,
    hasActiveTiers,
    earlyBirdAvailable,
    highlightTiers,
    milestones,
    campaignUrl,
    statementUrl,
  }

  const fallbackCtx: PressKitBodyContext = {
    ...ctx,
    displayTitle: CROWDFUNDING_FALLBACK_TITLE,
    cleanSummary: null,
    cleanCategory: null,
    durationLabel: null,
    highlightTiers: [],
    milestones: [],
  }

  const channels: readonly [
    CrowdfundingPressKitChannel,
    CrowdfundingPressKitChannel,
    CrowdfundingPressKitChannel,
    CrowdfundingPressKitChannel,
  ] = [
    {
      id: "facebook_group",
      stepNumber: 1,
      tabLabel: "1. Facebook Group",
      title: "Bài chia sẻ cộng đồng Facebook Group",
      channelBadge: "Story-first · Chống spam",
      hint: "Viết theo góc nhìn kể chuyện hậu trường làm sản phẩm để chia sẻ tự nhiên trong các group cộng đồng mà không bị đánh dấu spam bán hàng.",
      copyLabel: "Sao chép bài Facebook Group",
      copyName: "bài chia sẻ cộng đồng Facebook Group",
      body: buildSafeChannelBody(buildFacebookGroupBody, ctx, fallbackCtx),
    },
    {
      id: "discord_reddit",
      stepNumber: 2,
      tabLabel: "2. Discord / Reddit",
      title: "Bài giới thiệu Discord / Reddit cộng đồng",
      channelBadge: "Indie Game · Board Game · VN",
      hint: "Định dạng rõ theo mục (tổng quan, gói quà, lộ trình sản xuất, minh bạch sổ cái) phù hợp kênh #showcase trên Discord và Reddit Việt Nam.",
      copyLabel: "Sao chép bài Discord / Reddit",
      copyName: "bài giới thiệu Discord và Reddit cộng đồng",
      body: buildSafeChannelBody(buildDiscordRedditBody, ctx, fallbackCtx),
    },
    {
      id: "tiktok_script_45s",
      stepNumber: 3,
      tabLabel: "3. TikTok / Reels 45s",
      title: "Kịch bản video ngắn TikTok / Reels (45 giây)",
      channelBadge: "Video dọc 9:16 · 45 giây",
      hint: "Chia đúng 4 nhịp (Hook 0-3s, Demo 3-20s, Quyền lợi 20-35s, Cam kết sao kê & CTA 35-45s) tối ưu giữ chân người xem trên TikTok và Reels.",
      copyLabel: "Sao chép kịch bản 45 giây",
      copyName: "kịch bản video ngắn TikTok Reels 45 giây",
      body: buildSafeChannelBody(buildTikTokScript45sBody, ctx, fallbackCtx),
    },
    {
      id: "kol_reviewer_dm",
      stepNumber: 4,
      tabLabel: "4. Tin nhắn KOL / Reviewer",
      title: "Tin nhắn mời KOL / Reviewer trải nghiệm bản mẫu",
      channelBadge: "DM ngắn gọn · Tôn trọng",
      hint: "Gửi qua Fanpage, Instagram DM hoặc Discord của KOL/Reviewer. Không chứa SĐT hay email cá nhân theo Nghị định 13/2023.",
      copyLabel: "Sao chép tin nhắn KOL",
      copyName: "tin nhắn mời KOL và Reviewer trải nghiệm bản mẫu",
      body: buildSafeChannelBody(buildKolReviewerDmBody, ctx, fallbackCtx),
    },
  ]

  return {
    origin,
    safeSlug,
    cleanTitle,
    cleanSummary,
    cleanCategory,
    isDemo,
    campaignUrl,
    statementUrl,
    hasCanonicalCampaignUrl,
    goalVnd,
    stretchGoalVnd,
    raisedVnd,
    percent,
    backersCount,
    durationLabel,
    hasActiveTiers,
    earlyBirdAvailable,
    highlightTiers,
    milestones,
    defaultChannel: CROWDFUNDING_PRESS_KIT_DEFAULT_CHANNEL,
    channels,
  }
}

/**
 * Produces a strictly sanitized lowercase ASCII filename for browser-local
 * Press Kit `.md` or `.txt` downloads (zero path separators, traversal, or PII).
 */
export function buildCrowdfundingPressKitFilename(
  slug: string | null | undefined,
  format: CrowdfundingPressKitExportFormat
): string {
  const validatedSlug = sanitizeCrowdfundingSlug(slug)
  const safeBase = (validatedSlug ?? "du-an")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, CROWDFUNDING_PRESS_KIT_FILENAME_SLUG_MAX)
  const finalBase = safeBase || "du-an"
  return `give-press-kit-${finalBase}.${format}`
}

/**
 * Bundles all 4 Vietnam-native outreach templates + verified campaign fact sheet
 * into a downloadable `.md` or `.txt` Press Kit file (`100%` browser-local,
 * `0 đồng` AI, Decree 13 zero-PII, zero U+2014).
 */
export function buildCrowdfundingPressKitBundle(
  model: CrowdfundingPressKitModel,
  format: CrowdfundingPressKitExportFormat
): CrowdfundingPressKitBundle {
  const filename = buildCrowdfundingPressKitFilename(model.safeSlug, format)
  const mimeType = format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8"

  const factLines: string[] = [
    `Dự án: ${model.cleanTitle}`,
    ...(model.cleanCategory ? [`Lĩnh vực: ${model.cleanCategory}`] : []),
    ...(model.goalVnd !== null ? [`Mục tiêu gọi vốn: ${formatCleanVnd(model.goalVnd)}`] : []),
    ...(model.stretchGoalVnd !== null
      ? [`Mục tiêu mở rộng (Stretch Goal): ${formatCleanVnd(model.stretchGoalVnd)}`]
      : []),
    ...(model.durationLabel ? [`Thời hạn gọi vốn: ${model.durationLabel}`] : []),
    `Trang chính thức: ${model.campaignUrl}`,
    ...(model.statementUrl ? [`Sổ cái công khai: ${model.statementUrl}`] : []),
    ...(model.isDemo ? ["Ghi chú: Bộ mẫu minh họa tạo từ dữ liệu dự án mẫu trên Give.vn."] : []),
    "Nguyên tắc an toàn: 0 đồng chi phí AI, không chứa SĐT/email cá nhân/số tài khoản ngân hàng (Nghị định 13/2023/NĐ-CP).",
  ]

  let content: string
  if (format === "md") {
    const sections = model.channels.map(
      (channel) => `## ${channel.stepNumber}. ${channel.title}\n\n> ${channel.hint}\n\n${channel.body}`
    )
    content = [
      `# Bộ Press Kit & Kênh cộng đồng VN - ${model.cleanTitle}`,
      "## Hồ sơ nhanh dự án",
      factLines.map((line) => `- ${line}`).join("\n"),
      ...sections,
    ].join("\n\n")
  } else {
    const divider = "============================================================"
    const subDivider = "------------------------------------------------------------"
    const sections = model.channels.map(
      (channel) =>
        `${subDivider}\n${channel.stepNumber}. ${channel.title}\n(${channel.hint})\n${subDivider}\n\n${channel.body}`
    )
    content = [
      `${divider}\nBỘ PRESS KIT & KÊNH CỘNG ĐỒNG VN\n${model.cleanTitle}\n${divider}`,
      factLines.map((line) => `- ${line}`).join("\n"),
      ...sections,
    ].join("\n\n")
  }

  const normalizedContent = content.replace(EM_DASH_RE, "-")
  if (!isPressKitTextClean(normalizedContent, model.campaignUrl, model.statementUrl)) {
    const safeChannels = model.channels.map((channel) =>
      format === "md"
        ? `## ${channel.stepNumber}. ${channel.title}\n\n${channel.body}`
        : `${channel.stepNumber}. ${channel.title}\n\n${channel.body}`
    )
    return {
      format,
      filename,
      mimeType,
      content: `${safeChannels.join("\n\n").replace(EM_DASH_RE, "-")}\n`,
    }
  }
  return {
    format,
    filename,
    mimeType,
    content: `${normalizedContent}\n`,
  }
}
