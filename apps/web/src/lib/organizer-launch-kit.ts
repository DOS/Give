import { resolveDisplayOrigin } from "./auth/origin"
import { campaignPosterHref, isPrintablePosterEligible, posterBaseOrigin } from "./campaign-poster"
import {
  isPublicCampaignVisible,
  isPublicPrelaunch,
  isPublicStatus,
  type CampaignStatus,
  type CampaignType,
} from "./campaigns"
import type { CrowdfundingPressKitMilestoneInput, CrowdfundingPressKitTierInput } from "./crowdfunding-press-kit"
import {
  buildCsrProposalHref,
  normalizeCsrFunnelScenario,
  parseCsrPositiveVnd,
  type CsrFunnelScenario,
} from "./csr-funnel"
import { clampDurationDays } from "./csr-proposal"
import { formatDate, formatVnd, progressPercent } from "./format"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure, client-safe Campaign Launch & Outreach Kit builder for the organizer
 * workbench at `/quan-ly/chien-dich/[id]#lan-toa` (`DOS/Give#798`).
 *
 * Security, `#264` co-organizer isolation & zero-404 invariants:
 * - Client-safe: zero server-only or database imports.
 * - Strictly whitelisted public metadata (`slug`, `title`, `type`, `status`,
 *   `goal_amount`, `starts_at`, `ends_at`, `prelaunch_public`) and optional
 *   public aggregates (`raisedVnd`, `supportersCount`, `payments_stopped_at`).
 * - NEVER accepts or emits receiving bank account numbers, owner phone numbers,
 *   legal names, donor PII, `review_note`, or `payments_stopped_note`.
 * - Gates `/chien-dich/[slug]/sao-ke` strictly on `isPublicStatus(status)` so
 *   `approved` pre-launch campaigns never expose or copy a 404 statement URL.
 * - Gates printable A4/A5 posters (`/chien-dich/[slug]/ap-phich`, `?size=a5`)
 *   strictly on `isPrintablePosterEligible` from `campaign-poster.ts`.
 * - Resolves display/copied URLs through `resolveDisplayOrigin` (`#785`) so
 *   copied outreach links match `https://give.vn` or `https://beta.give.vn`.
 */

export const ORGANIZER_LAUNCH_KIT_SECTION_ID = "lan-toa"
export const MAX_LAUNCH_KIT_SLUG_LENGTH = 80
const MAX_TEMPLATE_TITLE_LENGTH = 140
const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")

export type OrganizerLaunchKitScope = "owner" | "content_only"
export type OrganizerLaunchKitStage = "prelaunch" | "live" | "ended"
export type OrganizerOutreachTemplateId = "launch_post" | "statement_update" | "ambassador_invite"
export type PosterIneligibleReason = "prelaunch" | "payments_stopped" | "outside_dates" | "ended" | "unavailable"

export interface OrganizerLaunchKitCampaignInput {
  readonly slug: string
  readonly title: string
  readonly type: CampaignType
  readonly status: CampaignStatus
  readonly asset?: string | null
  readonly goal_amount: number
  readonly stretch_goal_amount?: number | null
  readonly hasActiveTiers?: boolean
  readonly earlyBirdAvailable?: boolean
  readonly summary?: string | null
  readonly categoryLabel?: string | null
  readonly pressKitTiers?: readonly CrowdfundingPressKitTierInput[] | null
  readonly pressKitMilestones?: readonly CrowdfundingPressKitMilestoneInput[] | null
  readonly starts_at: string | null
  readonly ends_at: string | null
  readonly prelaunch_public?: boolean | null
  readonly payments_stopped_at?: string | null
  /**
   * Safe-Mode-gated boolean indicating active `<60s` automatic reconciliation
   * (`isTingeeConfigured()` + active Tingee link). Strictly boolean — never
   * carries bank account numbers, BINs, or owner-only financial metadata
   * (`DOS/Give#925`, `#264`). Defaults to `false`.
   */
  readonly isRealtimeReconciled?: boolean
}

export interface OrganizerLaunchKitTotalsInput {
  readonly asset?: string | null
  readonly raisedVnd?: number | null
  readonly supportersCount?: number | null
  readonly payments_stopped_at: string | null
}

export interface OrganizerOutreachTemplate {
  readonly id: OrganizerOutreachTemplateId
  readonly title: string
  readonly channelBadge: string
  readonly tipLabel: string
  readonly tipBody: string
  readonly copyName: string
  readonly body: string
}

export interface OrganizerLaunchKitModel {
  readonly scope: OrganizerLaunchKitScope
  readonly stage: OrganizerLaunchKitStage
  readonly isRealtimeReconciled: boolean
  readonly origin: string
  readonly cleanTitle: string
  readonly campaignPath: string
  readonly campaignUrl: string
  readonly statementPath: string | null
  readonly statementUrl: string | null
  readonly posterA4Href: string | null
  readonly posterA5Href: string | null
  readonly posterIneligibleReason: PosterIneligibleReason | null
  readonly csrProposalHref: string | null
  readonly templates: readonly [OrganizerOutreachTemplate, OrganizerOutreachTemplate, OrganizerOutreachTemplate]
}

export interface CampaignCsrScenarioSource {
  readonly title: string
  readonly goal_amount: number | bigint | string
  readonly starts_at?: string | null
  readonly ends_at?: string | null
}

/**
 * Builds a strictly zero-PII CSR 1:1 scenario input from public campaign
 * metadata (`DOS/Give#1053`):
 * - `title` (sanitized & PII-scrubbed downstream by `lib/csr-funnel.ts`),
 * - `goal` (exact positive `BigInt` VND),
 * - suggested `cap` = 50% of `goal` using exact `BigInt` division,
 * - `ratio: "1:1"`,
 * - `days` clamped into Decree 93 bounds (`7..90`) when a future `ends_at`
 *   exists (measured from `starts_at` for future pre-launch campaigns, or
 *   `now` for live campaigns).
 */
export function buildCampaignCsrScenario(
  campaign: CampaignCsrScenarioSource,
  now: Date = new Date()
): CsrFunnelScenario {
  const goal = parseCsrPositiveVnd(campaign.goal_amount)
  const halfGoal = goal !== undefined ? goal / BigInt(2) : undefined
  const cap = halfGoal !== undefined && halfGoal > BigInt(0) ? halfGoal : undefined

  let days: number | undefined
  if (campaign.ends_at) {
    const endsAtMs = new Date(campaign.ends_at).getTime()
    if (!Number.isNaN(endsAtMs)) {
      const startsAtMs = campaign.starts_at ? new Date(campaign.starts_at).getTime() : Number.NaN
      const anchorMs = !Number.isNaN(startsAtMs) && startsAtMs > now.getTime() ? startsAtMs : now.getTime()
      if (endsAtMs > anchorMs) {
        const rawDays = Math.ceil((endsAtMs - anchorMs) / 86_400_000)
        days = clampDurationDays(rawDays)
      }
    }
  }

  return normalizeCsrFunnelScenario({
    title: campaign.title,
    ...(goal !== undefined ? { goal } : {}),
    ...(cap !== undefined ? { cap } : {}),
    ratio: "1:1",
    ...(days !== undefined ? { days } : {}),
  })
}

/**
 * Builds a zero-PII prefilled `/de-xuat-csr` proposal href for a campaign
 * strictly via `buildCsrProposalHref()` (`lib/csr-funnel.ts`).
 */
export function buildCampaignCsrProposalHref(campaign: CampaignCsrScenarioSource, now: Date = new Date()): string {
  return buildCsrProposalHref(buildCampaignCsrScenario(campaign, now))
}

/** Canonical deep-link to the in-workbench Launch Kit section (`/quan-ly/chien-dich/[id]#lan-toa`). */
export function organizerLaunchKitHref(campaignId: string): string {
  return `/quan-ly/chien-dich/${encodeURIComponent(campaignId)}#${ORGANIZER_LAUNCH_KIT_SECTION_ID}`
}

/** Validates a campaign slug against the canonical DB check and 80-char bound. */
export function isValidLaunchKitSlug(slug: string | null | undefined): slug is string {
  return (
    typeof slug === "string" && slug.length > 0 && slug.length <= MAX_LAUNCH_KIT_SLUG_LENGTH && SLUG_PATTERN.test(slug)
  )
}

/**
 * Resolves the canonical http(s) origin for copied outreach URLs (`#785`),
 * preferring `https://give.vn` / `https://beta.give.vn` over `*.vercel.app`
 * preview aliases and falling back to `https://give.vn`.
 */
export function resolveLaunchKitOrigin(serverOrigin?: string | null, browserOrigin?: string | null): string {
  return posterBaseOrigin(resolveDisplayOrigin(serverOrigin, browserOrigin))
}

/** Scrubs control chars, HTML angle brackets, and accidental PII tokens from a title used in copyable posts. */
export function sanitizeOutreachTitle(rawTitle: string): string {
  const cleaned = rawTitle
    .slice(0, MAX_TEMPLATE_TITLE_LENGTH * 4)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\S+@\S+\.\S+/g, " ")
    .replace(/(?<!\d)\d{9,}(?!\d)/g, " ")
    .replace(/(?<![\d+])(?:\+?84|0)(?:[\s.-]*\d){8,11}(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  const bounded = cleaned.slice(0, MAX_TEMPLATE_TITLE_LENGTH).trim()
  return bounded || "Chiến dịch trên Give.vn"
}

type LaunchKitEligibilityInput = Pick<
  OrganizerLaunchKitCampaignInput,
  "slug" | "status" | "prelaunch_public" | "starts_at"
>

type LaunchKitPosterGateInput = Pick<
  OrganizerLaunchKitCampaignInput,
  "slug" | "status" | "starts_at" | "ends_at" | "payments_stopped_at"
>

/** Whether the campaign is publicly visible and has a valid slug for `#lan-toa`. */
export function isOrganizerLaunchKitEligible(
  campaign: LaunchKitEligibilityInput | null | undefined,
  now: Date = new Date()
): boolean {
  if (!campaign || !isValidLaunchKitSlug(campaign.slug)) return false
  return isPublicCampaignVisible(campaign, now)
}

/**
 * Strict public-live safety gate for A4/A5 poster links in `#lan-toa`.
 * Mirrors `/chien-dich/[slug]/ap-phich` (`campaign-poster.ts`) so zero rendered
 * poster links can ever 404.
 */
export function isOrganizerLaunchPosterEligible(
  campaign: LaunchKitPosterGateInput | null | undefined,
  totals: Pick<OrganizerLaunchKitTotalsInput, "payments_stopped_at"> | null | undefined,
  now: Date = new Date()
): boolean {
  if (!campaign || !isValidLaunchKitSlug(campaign.slug)) return false
  return isPrintablePosterEligible(campaign, totals, now)
}

function hasPaymentsStopped(
  campaign: Pick<OrganizerLaunchKitCampaignInput, "payments_stopped_at">,
  totals: Pick<OrganizerLaunchKitTotalsInput, "payments_stopped_at"> | null | undefined
): boolean {
  return campaign.payments_stopped_at != null || totals?.payments_stopped_at != null
}

function hasCampaignDeadlinePassed(campaign: Pick<OrganizerLaunchKitCampaignInput, "ends_at">, now: Date): boolean {
  if (campaign.ends_at == null) return false
  const endsAt = new Date(campaign.ends_at)
  return Number.isNaN(endsAt.getTime()) || endsAt.getTime() <= now.getTime()
}

function resolveStage(
  campaign: OrganizerLaunchKitCampaignInput,
  totals: OrganizerLaunchKitTotalsInput | null | undefined,
  now: Date
): OrganizerLaunchKitStage {
  if (isPublicPrelaunch(campaign, now)) return "prelaunch"
  if (campaign.status === "live") {
    if (hasPaymentsStopped(campaign, totals) || hasCampaignDeadlinePassed(campaign, now)) {
      return "ended"
    }
    return "live"
  }
  return "ended"
}

function resolvePosterIneligibleReason(
  campaign: OrganizerLaunchKitCampaignInput,
  totals: OrganizerLaunchKitTotalsInput | null | undefined,
  stage: OrganizerLaunchKitStage,
  now: Date
): PosterIneligibleReason {
  if (stage === "prelaunch") return "prelaunch"
  if (campaign.status !== "live") return "ended"
  if (hasPaymentsStopped(campaign, totals)) return "payments_stopped"
  if (hasCampaignDeadlinePassed(campaign, now)) return "outside_dates"
  if (!totals) return "unavailable"
  return "outside_dates"
}

function buildLaunchPostBody({
  campaign,
  cleanTitle,
  stage,
  isRealtimeReconciled,
  campaignUrl,
  statementUrl,
}: {
  campaign: OrganizerLaunchKitCampaignInput
  cleanTitle: string
  stage: OrganizerLaunchKitStage
  isRealtimeReconciled: boolean
  campaignUrl: string
  statementUrl: string | null
}): string {
  const isGive = campaign.type === "give"
  const goalText = formatVnd(Math.max(0, campaign.goal_amount))

  if (stage === "prelaunch") {
    const openDateText = campaign.starts_at ? ` (dự kiến mở ngày ${formatDate(campaign.starts_at)})` : ""
    return [
      `[Sắp ra mắt] ${cleanTitle}${openDateText}`,
      `Mục tiêu dự kiến: ${goalText}.`,
      isGive
        ? isRealtimeReconciled
          ? "Mời mọi người xem trước câu chuyện, dự toán giải ngân và bấm “Nhận thông báo khi mở” trên Give.vn. Tài khoản chuyên biệt hỗ trợ đối soát tự động <60 giây và chỉ mở nhận ủng hộ từ ngày ra mắt chính thức:"
          : "Mời mọi người xem trước câu chuyện, dự toán giải ngân và bấm “Nhận thông báo khi mở” trên Give.vn. Tài khoản chuyên biệt chỉ mở nhận ủng hộ từ ngày ra mắt chính thức:"
        : isRealtimeReconciled
          ? "Mời mọi người xem trước thông tin dự án, các mốc mục tiêu (hỗ trợ đối soát tự động <60 giây khi mở nhận thanh toán) và bấm “Nhận thông báo khi mở” trên Give.vn:"
          : "Mời mọi người xem trước thông tin dự án, các mốc mục tiêu và bấm “Nhận thông báo khi mở” trên Give.vn:",
      campaignUrl,
    ].join("\n\n")
  }

  if (stage === "ended") {
    return [
      `[Tổng kết & đối chiếu] ${cleanTitle}`,
      isGive
        ? isRealtimeReconciled
          ? "Đợt vận động đã khép lại. Cảm ơn cộng đồng đã tin tưởng đồng hành — toàn bộ sao kê (đối soát tự động <60 giây) và chứng từ giải trình tiếp tục được lưu trữ công khai tại:"
          : "Đợt vận động đã khép lại. Cảm ơn cộng đồng đã tin tưởng đồng hành — toàn bộ sao kê và chứng từ giải trình tiếp tục được lưu trữ công khai tại:"
        : isRealtimeReconciled
          ? "Đợt gọi vốn cộng đồng đã khép lại. Cảm ơn mọi người đã đồng hành — thông tin dự án và sổ cái đối chiếu công khai (hỗ trợ đối soát tự động <60 giây) tại:"
          : "Đợt gọi vốn cộng đồng đã khép lại. Cảm ơn mọi người đã đồng hành — thông tin dự án và sổ cái đối chiếu công khai tại:",
      statementUrl ? `Trang chiến dịch: ${campaignUrl}\nSao kê công khai: ${statementUrl}` : campaignUrl,
    ].join("\n\n")
  }

  return [
    `${isGive ? "[Chiến dịch minh bạch]" : "[Dự án cộng đồng]"} ${cleanTitle}`,
    `Mục tiêu ${isGive ? "gây quỹ" : "gọi vốn"}: ${goalText}.`,
    isGive
      ? isRealtimeReconciled
        ? "Mỗi khoản ủng hộ qua Give.vn đều cấp mã VietQR định danh (GV…) để đối soát tự động <60 giây thẳng lên sổ cái công khai theo Nghị định 93/2021/NĐ-CP — không qua tài khoản trung gian cá nhân."
        : "Mỗi khoản ủng hộ qua Give.vn đều cấp mã VietQR định danh (GV…) để đối chiếu công khai trên sổ cái theo Nghị định 93/2021/NĐ-CP — không qua tài khoản trung gian cá nhân."
      : isRealtimeReconciled
        ? "Mỗi lượt đồng hành trên Give.vn đều có mã tham chiếu riêng, hỗ trợ đối soát tự động <60 giây lên sổ cái công khai và theo dõi tiến độ các mốc triển khai minh bạch."
        : "Mỗi lượt đồng hành trên Give.vn đều có mã tham chiếu riêng và theo dõi tiến độ các mốc triển khai minh bạch.",
    statementUrl
      ? `Xem câu chuyện & chung tay tại: ${campaignUrl}\nTheo dõi sao kê trực tiếp: ${statementUrl}`
      : `Xem chi tiết tại: ${campaignUrl}`,
  ].join("\n\n")
}

function buildStatementUpdateBody({
  campaign,
  cleanTitle,
  stage,
  isRealtimeReconciled,
  totals,
  campaignUrl,
  statementUrl,
}: {
  campaign: OrganizerLaunchKitCampaignInput
  cleanTitle: string
  stage: OrganizerLaunchKitStage
  isRealtimeReconciled: boolean
  totals: OrganizerLaunchKitTotalsInput | null | undefined
  campaignUrl: string
  statementUrl: string | null
}): string {
  const isGive = campaign.type === "give"
  const goalVnd = Math.max(0, campaign.goal_amount)
  const goalText = formatVnd(goalVnd)

  if (stage === "prelaunch" || !statementUrl) {
    return [
      `[Cam kết minh bạch trước ngày mở] ${cleanTitle}`,
      isRealtimeReconciled
        ? `Mục tiêu dự kiến: ${goalText}. Ngay khi chiến dịch chính thức mở nhận đóng góp, trang sao kê công khai của Give.vn sẽ đối soát tự động <60 giây và hiển thị minh bạch từng giao dịch.`
        : `Mục tiêu dự kiến: ${goalText}. Ngay khi chiến dịch chính thức mở nhận đóng góp, trang sao kê công khai của Give.vn sẽ hiển thị minh bạch từng giao dịch và chứng từ giải ngân.`,
      `Xem trước hồ sơ chiến dịch & đăng ký nhận thông báo khi mở: ${campaignUrl}`,
    ].join("\n\n")
  }

  const rawRaised = totals?.raisedVnd
  const hasRaised = typeof rawRaised === "number" && Number.isFinite(rawRaised) && rawRaised >= 0
  const raisedVnd = hasRaised ? rawRaised : null
  const pct = raisedVnd !== null ? progressPercent(raisedVnd, goalVnd) : null
  const rawSupporters = totals?.supportersCount
  const hasSupporters = typeof rawSupporters === "number" && Number.isFinite(rawSupporters) && rawSupporters > 0
  const supportersCount = hasSupporters ? rawSupporters : null
  const peopleLabel = isGive ? "người ủng hộ" : "người đồng hành"
  const peopleSuffix = supportersCount !== null ? ` từ ${COUNT_FORMAT.format(supportersCount)} ${peopleLabel}` : ""

  const progressPrefix = stage === "ended" ? "Kết quả ghi nhận trên sổ cái" : "Tiến độ hiện tại"
  const progressLine =
    raisedVnd !== null && pct !== null
      ? `${progressPrefix}: ${formatVnd(raisedVnd)} / ${goalText} (${pct}%)${peopleSuffix}.`
      : `Mục tiêu công khai: ${goalText} (số liệu đối soát thực tế cập nhật trực tiếp trên trang sao kê).`

  return [
    `[Cập nhật sao kê minh bạch] ${cleanTitle}`,
    progressLine,
    isGive
      ? isRealtimeReconciled
        ? "Mọi giao dịch thu — chi được đối soát tự động <60 giây cùng chứng từ giải ngân công khai trên sổ cái để nhà hảo tâm tự kiểm tra bất cứ lúc nào:"
        : "Mọi giao dịch thu — chi và chứng từ giải ngân đều được đối chiếu công khai trên sổ cái để nhà hảo tâm tự kiểm tra bất cứ lúc nào:"
      : isRealtimeReconciled
        ? "Mọi khoản thanh toán được đối soát tự động <60 giây và tiến độ giải ngân dự án đều được ghi nhận minh bạch trên sổ cái công khai:"
        : "Mọi khoản thanh toán và tiến độ giải ngân dự án đều được ghi nhận minh bạch trên sổ cái công khai:",
    `Sao kê & chứng từ trực tiếp: ${statementUrl}\nTrang chiến dịch: ${campaignUrl}`,
  ].join("\n\n")
}

function buildAmbassadorInviteBody({
  campaign,
  cleanTitle,
  stage,
  campaignUrl,
}: {
  campaign: OrganizerLaunchKitCampaignInput
  cleanTitle: string
  stage: OrganizerLaunchKitStage
  campaignUrl: string
}): string {
  const isGive = campaign.type === "give"
  const roleAction =
    stage === "ended"
      ? "chia sẻ bản tổng kết và sao kê minh bạch của"
      : stage === "prelaunch"
        ? "đón chờ ngày mở và lan tỏa sớm cho"
        : "làm Đại sứ lan tỏa cho"

  const noun = isGive ? "chiến dịch" : "dự án"

  return [
    `Chào bạn, tụi mình đang ${roleAction} ${noun} “${cleanTitle}” trên Give.vn.`,
    stage === "live"
      ? "Bạn có thể tạo đường dẫn Đại sứ (?ref=) mang tên mình ngay trên trang chiến dịch để chia sẻ tới bạn bè. Mọi khoản đóng góp đều chuyển thẳng vào tài khoản chuyên biệt có sao kê tự động (không nhận tiền qua tài khoản cá nhân của đại sứ), đồng thời hệ thống ghi nhận minh bạch số lượt chung tay từ đường dẫn của bạn."
      : "Mọi thông tin câu chuyện, mục tiêu và nguyên tắc đối soát sao kê đều được công khai minh bạch trên một đường dẫn chính thức duy nhất để bạn yên tâm chia sẻ tới cộng đồng.",
    `Đường dẫn chính thức: ${campaignUrl}`,
  ].join("\n\n")
}

function resolveLaunchPostTemplateMeta(stage: OrganizerLaunchKitStage) {
  if (stage === "prelaunch") {
    return {
      title: "Bài giới thiệu Sắp ra mắt",
      tipLabel: "Mẹo đăng bài giới thiệu Sắp ra mắt trên Zalo và Facebook",
      tipBody:
        "Đính kèm ảnh bìa thực tế của chiến dịch để cộng đồng xem trước hồ sơ và bấm Nhận thông báo khi mở trên Give.vn.",
      copyName: "bài giới thiệu chiến dịch sắp ra mắt",
    }
  }
  if (stage === "ended") {
    return {
      title: "Bài tổng kết & đối chiếu công khai",
      tipLabel: "Mẹo đăng bài tổng kết và sao kê trên Zalo, Facebook",
      tipBody:
        "Đính kèm đường dẫn trang chiến dịch và sao kê công khai trên Give.vn để cộng đồng dễ dàng tra cứu kết quả thu — chi và chứng từ giải trình.",
      copyName: "bài tổng kết và đối chiếu chiến dịch",
    }
  }
  return {
    title: "Bài đăng mở màn Zalo / Facebook",
    tipLabel: "Mẹo đăng bài mở màn trên Zalo và Facebook",
    tipBody:
      "Đính kèm ảnh bìa thực tế của chiến dịch và giữ nguyên đường dẫn Give.vn để người đọc quét mã VietQR định danh GV… trực tiếp trên trang chính thức.",
    copyName: "bài đăng mở màn chiến dịch",
  }
}

function resolveAmbassadorTemplateMeta(stage: OrganizerLaunchKitStage) {
  if (stage === "ended") {
    return {
      title: "Tin nhắn chia sẻ tổng kết & sao kê",
      channelBadge: "Minh bạch cộng đồng",
      tipLabel: "Cách chia sẻ kết quả đối soát minh bạch tới cộng đồng",
      tipBody:
        "Khi đợt nhận đóng góp đã khép lại hoặc tạm dừng thanh toán, hãy gửi đường dẫn chính thức để người đồng hành theo dõi sao kê và chứng từ giải ngân.",
      copyName: "tin nhắn chia sẻ tổng kết và sao kê",
    }
  }
  return {
    title: "Tin nhắn mời Đại sứ lan tỏa (?ref=)",
    channelBadge: "Đại sứ ?ref=",
    tipLabel: "Cách hoạt động của đường dẫn Đại sứ lan tỏa ?ref=",
    tipBody:
      "Đại sứ tự tạo mã ?ref= trên trang chiến dịch công khai; tiền ủng hộ luôn đi thẳng vào tài khoản chiến dịch có đối soát, không qua trung gian.",
    copyName: "tin nhắn mời Đại sứ lan tỏa",
  }
}

/**
 * Builds the complete in-workbench Launch & Outreach Kit view model, or returns
 * `null` when the campaign is not publicly visible or has an invalid slug.
 */
export function buildOrganizerLaunchKit({
  campaign,
  totals = null,
  isOwner,
  serverOrigin,
  browserOrigin,
  now = new Date(),
}: {
  campaign: OrganizerLaunchKitCampaignInput
  totals?: OrganizerLaunchKitTotalsInput | null
  isOwner: boolean
  serverOrigin?: string | null
  browserOrigin?: string | null
  now?: Date
}): OrganizerLaunchKitModel | null {
  if (!isOrganizerLaunchKitEligible(campaign, now)) return null

  const scope: OrganizerLaunchKitScope = isOwner ? "owner" : "content_only"
  const stage = resolveStage(campaign, totals, now)
  const isRealtimeReconciled = campaign.isRealtimeReconciled === true
  const origin = resolveLaunchKitOrigin(serverOrigin, browserOrigin)
  const cleanTitle = sanitizeOutreachTitle(campaign.title)
  const encodedSlug = encodeURIComponent(campaign.slug)

  const campaignPath = `/chien-dich/${encodedSlug}`
  const campaignUrl = `${origin}${campaignPath}`

  const statementEligible = isPublicStatus(campaign.status)
  const statementPath = statementEligible ? `/chien-dich/${encodedSlug}/sao-ke` : null
  const statementUrl = statementPath ? `${origin}${statementPath}` : null

  const posterEligible = isOrganizerLaunchPosterEligible(campaign, totals, now)
  const posterA4Href = posterEligible ? campaignPosterHref(campaign.slug, { size: "a4" }) : null
  const posterA5Href = posterEligible ? campaignPosterHref(campaign.slug, { size: "a5" }) : null
  const posterIneligibleReason = posterEligible ? null : resolvePosterIneligibleReason(campaign, totals, stage, now)
  const csrProposalEligible =
    campaign.type === "give" &&
    (campaign.status === "live" || campaign.status === "approved") &&
    stage !== "ended" &&
    !hasPaymentsStopped(campaign, totals) &&
    !hasCampaignDeadlinePassed(campaign, now)
  const csrProposalHref = csrProposalEligible ? buildCampaignCsrProposalHref(campaign, now) : null
  const launchPostMeta = resolveLaunchPostTemplateMeta(stage)
  const ambassadorMeta = resolveAmbassadorTemplateMeta(stage)

  const templates: readonly [OrganizerOutreachTemplate, OrganizerOutreachTemplate, OrganizerOutreachTemplate] = [
    {
      id: "launch_post",
      title: launchPostMeta.title,
      channelBadge: "Zalo · Facebook",
      tipLabel: launchPostMeta.tipLabel,
      tipBody: launchPostMeta.tipBody,
      copyName: launchPostMeta.copyName,
      body: buildLaunchPostBody({ campaign, cleanTitle, stage, isRealtimeReconciled, campaignUrl, statementUrl }),
    },
    {
      id: "statement_update",
      title: "Cập nhật tiến độ & sao kê minh bạch",
      channelBadge: "Sao kê Nghị định 93",
      tipLabel: "Mẹo chia sẻ cập nhật sao kê giữa kỳ",
      tipBody:
        "Đăng định kỳ mỗi tuần hoặc ngay sau mỗi đợt giải ngân kèm đường dẫn sao kê để người ủng hộ tự tra cứu giao dịch mà không cần hỏi riêng.",
      copyName: "bản cập nhật sao kê minh bạch",
      body: buildStatementUpdateBody({
        campaign,
        cleanTitle,
        stage,
        isRealtimeReconciled,
        totals,
        campaignUrl,
        statementUrl,
      }),
    },
    {
      id: "ambassador_invite",
      title: ambassadorMeta.title,
      channelBadge: ambassadorMeta.channelBadge,
      tipLabel: ambassadorMeta.tipLabel,
      tipBody: ambassadorMeta.tipBody,
      copyName: ambassadorMeta.copyName,
      body: buildAmbassadorInviteBody({ campaign, cleanTitle, stage, campaignUrl }),
    },
  ]

  return {
    scope,
    stage,
    isRealtimeReconciled,
    origin,
    cleanTitle,
    campaignPath,
    campaignUrl,
    statementPath,
    statementUrl,
    posterA4Href,
    posterA5Href,
    posterIneligibleReason,
    csrProposalHref,
    templates,
  }
}
