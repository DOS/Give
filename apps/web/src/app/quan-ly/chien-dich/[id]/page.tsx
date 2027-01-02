import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { notFound } from "next/navigation"
import type { ReactNode } from "react"

import { AccountStatusBadge, StatusBadge, TypeBadge } from "@/components/badges"
import { CampaignConversionFunnelCard } from "@/components/campaign/CampaignConversionFunnelCard"
import { OrganizerSocialDigestCard } from "@/components/campaign/OrganizerSocialDigestCard"
import { OrganizerFaqReplyKit } from "@/components/organizer/OrganizerFaqReplyKit"
import {
  listStatusEventsByCampaign,
  StatusHistory,
  type CampaignStatusEvent,
} from "@/components/campaign/StatusHistory"
import { ContactEmailLink, ContactText } from "@/components/ContactText"
import { ActionForm, SubmitButton } from "@/components/forms"
import { MarkdownEditorField } from "@/components/MarkdownEditorField"
import { PublicPiiGuardedInput } from "@/components/PublicPiiGuardedInput"
import { PublicPiiGuardedTextarea } from "@/components/PublicPiiGuardedTextarea"
import { formatTransferBankLabel } from "@/components/TransferDetails"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout, type CalloutTone } from "@/components/ui/Callout"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { BankIcon, ChevronDownIcon, LockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { RefCode } from "@/components/ui/RefCode"
import { TabNav } from "@/components/ui/Tabs"
import {
  AMBASSADOR_LEADERBOARD_DEFAULT_LIMIT,
  listCampaignAmbassadorLeaderboard,
  type AmbassadorLeaderboardRow,
} from "@/lib/ambassadors"
import {
  analyticsTabHref,
  getCampaignAnalytics,
  parseAnalyticsDays,
  parseCampaignManageTab,
  type CampaignAnalytics,
} from "@/lib/analytics"
import { computeAmbassadorImpact, computeGoalPacing, honestRaisedVnd } from "@/lib/analytics-insights"
import { siteOrigin } from "@/lib/auth/origin"
import { requireSession } from "@/lib/auth/session"
import { campaignReportHref } from "@/lib/campaign-dossier"
import { listCampaignFaqs } from "@/lib/campaign-faqs"
import { listCampaignGallery } from "@/lib/campaign-gallery"
import { evaluateCampaignReadiness } from "@/lib/campaign-readiness"
import {
  getMyCampaignRole,
  listCampaignMemberInvites,
  listCampaignMembers,
  teamTabHref,
  type CampaignMemberInviteRow,
  type CampaignMemberRow,
} from "@/lib/campaign-members"
import { campaignMemberDbErrorMessage, dbErrorMessage, giveErrorCode, type DbErrorLike } from "@/lib/errors"
import { bankLabel } from "@/lib/banks"
import { canAskSwap, lastDecidedSwap, pendingSwap, SWAP_REASON_MAX, type AccountSwapRequest } from "@/lib/account-swaps"
import {
  canPickAccount,
  loadEditorAccounts,
  openingBlock,
  type AccountChoice,
  type EditorAccounts,
} from "@/lib/campaign-account"
import {
  campaignUpdatePath,
  canPostUpdate,
  type CampaignStatus,
  type CampaignType,
  type CampaignUpdate,
  categoriesFor,
  type Db,
  getCampaignById,
  isEditableStatus,
  isPublicCampaignVisible,
  isPublicStatus,
  listAllUpdates,
  listCategories,
  listMilestones,
  type Milestone,
  organizerCanCancel,
} from "@/lib/campaigns"
import {
  buildClosingImpactLedgerSnapshot,
  type ClosingImpactLedgerSnapshot,
  type ClosingImpactMilestoneRef,
} from "@/lib/closing-impact-assistant"
import { VIA_CONTACT_EMAIL } from "@/lib/contact"
import { formatDate, formatDateTime, formatVnd, toVietnamLocalInput } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { privateCoverUrl } from "@/lib/cover-urls"
import { canUpdateFulfillment } from "@/lib/fulfillment"
import {
  isOrganizerLaunchKitEligible,
  ORGANIZER_LAUNCH_KIT_SECTION_ID,
  type OrganizerLaunchKitCampaignInput,
  type OrganizerLaunchKitTotalsInput,
} from "@/lib/organizer-launch-kit"
import { isOrganizerFaqReplyEligible } from "@/lib/organizer-faq-replies"
import { isOrganizerSocialDigestEligible } from "@/lib/organizer-social-digest"
import { resolvePayableBankAccount } from "@/lib/payable-account"
import { canAskRelease, isBindableStatus, type ReceivingAccount } from "@/lib/receiving-accounts"
import { listCampaignTiers } from "@/lib/reward-tiers"
import { summarizeCrowdfundingTierAvailability } from "@/lib/crowdfunding-launch-kit"
import { selectPressKitHighlightTiers, selectPressKitMilestones } from "@/lib/crowdfunding-press-kit"
import { getMoneyTotals, type MoneyTotals } from "@/lib/statement"
import { dbAs, dbService } from "@/lib/supabase"
import type { OrganizerTingeeLink } from "@/lib/tingee-links"
import { canEditImpactReport, getCampaignImpactReport, type CampaignImpactReport } from "@/lib/transparency"
import { MIN_GOAL } from "@/lib/validation"
import { isTingeeConfigured } from "@/server/channels/tingee/config"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"
import { hasCampaignRealtimeReconcile } from "@/server/channels/tingee/public-status"
import { buildDonationPayload, renderVietQrSvg } from "@/server/vietqr"

import { MeDetail } from "../../_components/MePage"
import { checkInputClass, checkLabelClass, fileInputClass, Panel } from "../../_components/Panel"
import { bindAccount, releaseAccount } from "../../tai-khoan/actions"
import { cancelAccountSwap, requestAccountSwap } from "../swap-actions"

import { runOrganizerAiPrecheckAction } from "./ai-precheck-action"
import { AiPrecheckCard } from "./AiPrecheckCard"
import { AnalyticsTab } from "./AnalyticsTab"
import { CampaignLaunchKitPanel } from "./CampaignLaunchKitPanel"
import { CampaignReadinessCard, EditorDisclosureAutoOpen } from "./CampaignReadinessCard"
import { FaqSection } from "./FaqSection"
import { GallerySection } from "./GallerySection"
import { saveImpactReport } from "./impact-report-actions"
import { ImpactReportSection } from "./ImpactReportSection"
import { LazyCampaignPreflightAssistant, LazyCampaignUpdateAssistant } from "./LazyOrganizerCoaches"
import {
  campaignAllowsMonthly,
  loadPlanSupporters,
  MonthlySection,
  showMonthlySection,
  type PlanSupporter,
} from "./MonthlySection"
import { ORGANIZER_ASSISTANT_SECTION_ID, OrganizerAssistantCard } from "./OrganizerAssistantCard"
import { campaignPrelaunchPublic, PrelaunchSection, showPrelaunchSection } from "./PrelaunchSection"
import { getCampaignFollowerCount } from "@/lib/follows"
import { FulfillmentLink, RewardTiersSection } from "./RewardTiersSection"
import { TeamTab } from "./TeamTab"
import { UpdateQuickAssist } from "./UpdateQuickAssist"

import {
  addMilestone,
  cancelCampaign,
  deleteDraft,
  deleteDraftUpdate,
  deleteMilestone,
  postUpdate,
  publishDraftUpdate,
  removeYoutubeVideo,
  saveContent,
  saveYoutubeVideo,
  submitForReview,
  updateDraftUpdate,
  updateMilestone,
  uploadCover,
} from "../actions"

export const maxDuration = 90

export const metadata: Metadata = { title: "Quản lý chiến dịch", robots: { index: false } }

const DEFAULT_MIN_CONTRIBUTION_VND = MIN_GOAL
const DEFAULT_PAYMENT_WINDOW_DAYS = 7
const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")

function hasCustomizedAdvancedContentSettings(campaign: {
  type: CampaignType
  goal_amount: number
  min_contribution: number
  stretch_goal_amount: number | null
  payment_window_days: number
}): boolean {
  const isGive = campaign.type === "give"
  if (
    !Number.isFinite(campaign.min_contribution) ||
    campaign.min_contribution !== DEFAULT_MIN_CONTRIBUTION_VND ||
    campaign.min_contribution > campaign.goal_amount
  ) {
    return true
  }
  if (!isGive) {
    if (campaign.stretch_goal_amount !== null) return true
    if (
      !Number.isInteger(campaign.payment_window_days) ||
      campaign.payment_window_days !== DEFAULT_PAYMENT_WINDOW_DAYS
    ) {
      return true
    }
  }
  return false
}

interface YoutubeMedia {
  id: string
  youtube_id: string
  alt: string | null
}

async function loadYoutubeVideo(db: Db, campaignId: string): Promise<{ video: YoutubeMedia | null }> {
  const { data, error } = await db
    .from("campaign_media")
    .select("id, youtube_id, alt")
    .eq("campaign_id", campaignId)
    .eq("kind", "youtube")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(1)
  if (error) throw error
  const row = ((data ?? []) as { id: string; youtube_id: string | null; alt: string | null }[])[0]
  if (!row?.youtube_id || !/^[A-Za-z0-9_-]{11}$/.test(row.youtube_id)) return { video: null }
  return { video: { id: row.id, youtube_id: row.youtube_id, alt: row.alt ?? null } }
}

/**
 * Owner-only aggregate count over `give.contributions` (`head: true`, zero rows,
 * zero PII) using caller-authenticated `dbAs()`. Fails soft to `null` so missing
 * or transient errors never render fabricated zeros.
 */
async function countCampaignContributions(
  db: Db,
  campaignId: string,
  kind: "donation" | "pledge",
  filter?: "non_cancelled" | "paid"
): Promise<number | null> {
  try {
    let query = db
      .from("contributions")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaignId)
      .eq("kind", kind)
    if (filter === "non_cancelled") {
      query = query.neq("status", "cancelled")
    } else if (filter === "paid") {
      query = query.eq("status", "paid")
    }
    const { count, error } = await query
    if (error || typeof count !== "number" || !Number.isFinite(count)) return null
    return Math.max(0, Math.trunc(count))
  } catch {
    return null
  }
}

/**
 * Fail-closed public realtime (`<60s`) reconciliation status check for `#264`
 * co-organizer workbench views on already-public campaigns (`DOS/Give#925`).
 * Owners derive this strictly via caller-authenticated `dbAs()` in
 * `loadEditorAccounts` with zero `dbService()` calls.
 */
async function loadCampaignRealtimeReconcile(publicCampaignId: string): Promise<boolean> {
  if (!isTingeeConfigured()) return false
  try {
    return await hasCampaignRealtimeReconcile(dbService(), publicCampaignId)
  } catch (error: unknown) {
    const code = (error as { code?: unknown } | null)?.code
    console.error(
      "edit campaign page: realtime reconciliation status lookup failed",
      typeof code === "string" && code.length > 0 ? code : "unknown"
    )
    return false
  }
}

export default async function EditCampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const tab = parseCampaignManageTab(resolvedSearch.tab)
  const days = parseAnalyticsDays(resolvedSearch.days)
  const returnPath =
    tab === "analytics" ? analyticsTabHref(id, days) : tab === "team" ? teamTabHref(id) : `/quan-ly/chien-dich/${id}`
  const session = await requireSession(returnPath)
  if (!isUuid(id)) notFound()
  const db = dbAs(session.accessToken)
  const campaign = await getCampaignById(db, id)
  if (!campaign) notFound()
  const isOwner = campaign.organizer_id === session.user.id
  const role = isOwner ? "owner" : await getMyCampaignRole(db, campaign.id)
  const isEditor = !isOwner && role === "editor"
  if (!isOwner && !isEditor) notFound()
  // Analytics and team management are strictly owner-only (DOS/Give#253, #264).
  if (!isOwner && (tab === "analytics" || tab === "team")) notFound()

  const headerAndTabs = (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/quan-ly/chien-dich", label: "Chiến dịch của tôi" }}
        eyebrow={
          <>
            <TypeBadge type={campaign.type} />
            <StatusBadge status={campaign.status} />
            {isEditor && (
              <Badge tone="info" wrap>
                Đồng tổ chức
              </Badge>
            )}
          </>
        }
        title={campaign.title}
        actions={
          <>
            {isPublicStatus(campaign.status) && (
              <>
                <ButtonLink href={campaignReportHref(campaign.slug)} variant="secondary">
                  Báo cáo NĐ 93 (PDF)
                </ButtonLink>
                <a
                  href={`/chien-dich/${encodeURIComponent(campaign.slug)}/bao-cao/export`}
                  download
                  className={buttonClass({ variant: "secondary", className: "min-h-11" })}
                >
                  Tải hồ sơ NĐ 93 (.zip)
                </a>
              </>
            )}
            <ButtonLink href={`/chien-dich/${campaign.slug}`} variant="secondary">
              {isPublicCampaignVisible(campaign) ? "Xem trang công khai" : "Xem trước trang chiến dịch"}
            </ButtonLink>
          </>
        }
      />
      {isOwner && (
        <TabNav
          label="Mục chiến dịch"
          items={[
            { href: `/quan-ly/chien-dich/${campaign.id}`, label: "Quản lý", current: tab === "manage" },
            { href: analyticsTabHref(campaign.id), label: "Thống kê", current: tab === "analytics" },
            { href: teamTabHref(campaign.id), label: "Đội ngũ", current: tab === "team" },
          ]}
        />
      )}
    </div>
  )

  if (tab === "team") {
    const [membersState, invitesState] = await Promise.all([
      listCampaignMembers(db, campaign.id)
        .then((rows) => ({ rows, error: null as string | null }))
        .catch((error: unknown) => ({
          rows: [] as CampaignMemberRow[],
          error: campaignMemberDbErrorMessage(error as DbErrorLike | null),
        })),
      listCampaignMemberInvites(db, campaign.id)
        .then((rows) => ({ rows, error: null as string | null }))
        .catch((error: unknown) => ({
          rows: [] as CampaignMemberInviteRow[],
          error: campaignMemberDbErrorMessage(error as DbErrorLike | null),
        })),
    ])

    return (
      <MeDetail>
        {headerAndTabs}
        <TeamTab
          campaignId={campaign.id}
          campaignSlug={campaign.slug}
          campaignStatus={campaign.status}
          members={membersState.rows}
          invites={invitesState.rows}
          membersError={membersState.error}
          invitesError={invitesState.error}
          origin={siteOrigin()}
        />
      </MeDetail>
    )
  }

  if (tab === "analytics") {
    const publicCampaign = isPublicStatus(campaign.status)
    let analytics: CampaignAnalytics | null = null
    let analyticsError: string | null = null
    const [analyticsResult, analyticsTotals, ambassadors] = await Promise.all([
      getCampaignAnalytics(db, campaign.id, days)
        .then((data) => ({ data, error: null as unknown }))
        .catch((error: unknown) => ({ data: null as CampaignAnalytics | null, error })),
      publicCampaign
        ? getMoneyTotals(db, campaign.id).catch((): MoneyTotals | null => null)
        : Promise.resolve<MoneyTotals | null>(null),
      publicCampaign
        ? listCampaignAmbassadorLeaderboard(db, campaign.id, AMBASSADOR_LEADERBOARD_DEFAULT_LIMIT).catch(
            (error: unknown): AmbassadorLeaderboardRow[] | null => {
              const code = (error as { code?: unknown } | null)?.code
              console.error(
                "analytics tab: ambassador leaderboard lookup failed",
                typeof code === "string" && code.length > 0 ? code : "unknown"
              )
              return null
            }
          )
        : Promise.resolve<AmbassadorLeaderboardRow[]>([]),
    ])

    if (analyticsResult.error) {
      const dbError = analyticsResult.error as DbErrorLike | null
      if (giveErrorCode(dbError) === "GIVE_CAMPAIGN_NOT_FOUND" || dbError?.code === "P0002") {
        notFound()
      }
      analyticsError = dbErrorMessage(dbError)
    } else {
      analytics = analyticsResult.data
    }

    const goalPacing = computeGoalPacing({
      campaign,
      totals: analyticsTotals,
      analytics,
    })
    const raisedVnd = honestRaisedVnd(campaign, analyticsTotals)
    const ambassadorImpact = ambassadors !== null ? computeAmbassadorImpact(ambassadors, raisedVnd) : null

    return (
      <MeDetail>
        {headerAndTabs}
        <AnalyticsTab
          campaignId={campaign.id}
          campaignSlug={campaign.slug}
          campaignType={campaign.type}
          campaignStatus={campaign.status}
          days={days}
          analytics={analytics}
          error={analyticsError}
          goalPacing={goalPacing}
          ambassadorImpact={ambassadorImpact}
          ambassadorError={publicCampaign && ambassadors === null}
        />
      </MeDetail>
    )
  }

  const isGive = campaign.type === "give"
  const isPublicCampaign = isPublicStatus(campaign.status)
  const showMonthly = isOwner && showMonthlySection(campaign.type, campaign.status)
  const allowMonthly = campaignAllowsMonthly(campaign)
  const showPrelaunch = showPrelaunchSection(campaign.status)
  const prelaunchPublic = campaignPrelaunchPublic(campaign)
  const isPrelaunchApproved = showPrelaunch && prelaunchPublic && campaign.status === "approved"
  // Failed back campaigns cancel all open pledges via finalize_campaign, so non-cancelled
  // counts would falsely display 0 pledges / 0% conversion (hide funnel & TOC instead).
  const isFailedBackCampaign = !isGive && campaign.status === "failed"
  const isBackPaymentPending = !isGive && (campaign.status === "live" || campaign.status === "settling")
  const showConversionFunnel = isOwner && !isFailedBackCampaign && (isPublicCampaign || isPrelaunchApproved)
  const realtimeSummary = getPublicTingeeRealtimeSummary()
  const isRealtimeEnabled = realtimeSummary.isRealtimeEnabled
  const enabledRealtimeBins = new Set(realtimeSummary.enabledBanks.map((bank) => bank.bankBin))
  const [
    categories,
    milestones,
    updates,
    totals,
    accounts,
    tiers,
    galleryPhotos,
    youtubeState,
    statusEventsByCampaign,
    planSupporters,
    impactReport,
    funnelFollowersRaw,
    funnelIntentCount,
    funnelBackPaidCount,
    faqs,
    editorPublicRealtimeReconciled,
  ] = await Promise.all([
    listCategories(db),
    listMilestones(db, campaign.id),
    listAllUpdates(db, campaign.id),
    isOwner && isPublicCampaign ? getMoneyTotals(db, campaign.id) : Promise.resolve(null),
    // Both types need a usable account before review (DOS/Give#85, #92). Strictly owner-only.
    isOwner
      ? loadEditorAccounts(
          db,
          session.user.id,
          campaign.id,
          campaign.status,
          campaign.type,
          campaign.payments_stopped_at ?? null
        ).catch(() => null)
      : Promise.resolve(null),
    // Reward tiers of a back campaign (DOS/Give#83); a failed read degrades its section only.
    isGive ? Promise.resolve(null) : listCampaignTiers(db, campaign.id).catch(() => null),
    // Multi-photo gallery (DOS/Give#356); a failed read degrades its section only.
    listCampaignGallery(db, campaign.id, campaign.cover_media_id).catch(() => null),
    loadYoutubeVideo(db, campaign.id).catch(() => null),
    listStatusEventsByCampaign(db, [campaign.id]).catch(() => new Map<string, CampaignStatusEvent[]>()),
    // Monthly supporters (DOS/Give#276): strictly owner-only — never run for co-organizers.
    isOwner && showMonthly && allowMonthly
      ? loadPlanSupporters(campaign.id, session.user.id).catch(() => null)
      : Promise.resolve<PlanSupporter[] | null>([]),
    // Closing impact report (DOS/Give#314): narrative scope allows owner + accepted editor.
    canEditImpactReport(campaign.status) ||
    campaign.status === "failed" ||
    campaign.status === "suspended" ||
    campaign.status === "cancelled"
      ? getCampaignImpactReport(db, campaign.id).catch(() => null)
      : Promise.resolve<CampaignImpactReport | null>(null),
    showConversionFunnel || isPrelaunchApproved
      ? getCampaignFollowerCount(db, campaign.id).catch(() => null)
      : Promise.resolve<number | null>(null),
    // Owner-only conversion funnel counts (DOS/Give#1828); strictly caller-authenticated dbAs().
    showConversionFunnel && isPublicCampaign
      ? countCampaignContributions(
          db,
          campaign.id,
          isGive ? "donation" : "pledge",
          isGive ? undefined : "non_cancelled"
        )
      : Promise.resolve<number | null>(null),
    showConversionFunnel && isPublicCampaign && !isGive && !isBackPaymentPending
      ? countCampaignContributions(db, campaign.id, "pledge", "paid")
      : Promise.resolve<number | null>(null),
    // Structured FAQs (DOS/Give#316); a failed read degrades its section only.
    listCampaignFaqs(db, campaign.id).catch(() => null),
    // Safe-Mode-gated public boolean only for `#264` editors on already-public campaigns (DOS/Give#925).
    !isOwner && isRealtimeEnabled && isPublicCampaign
      ? loadCampaignRealtimeReconcile(campaign.id)
      : Promise.resolve(false),
  ])
  const prelaunchFollowers = funnelFollowersRaw ?? 0
  const funnelVerifiedCount = isGive
    ? totals && typeof totals.supporters_count === "number" && Number.isFinite(totals.supporters_count)
      ? Math.max(0, Math.trunc(totals.supporters_count))
      : null
    : funnelBackPaidCount
  const youtubeVideo = youtubeState?.video ?? null
  const statusEvents = statusEventsByCampaign.get(campaign.id) ?? []
  const editable = isEditableStatus(campaign.status)
  const readiness = editable
    ? evaluateCampaignReadiness({ campaign, categories, isOwner, accounts, tiers: isGive ? undefined : tiers })
    : null
  const submitBlocked = accounts?.submitBlocked ?? null
  const canUpdate = canPostUpdate(campaign.status)
  const canPublish = canUpdate && !editable && campaign.status !== "in_review"
  const showUpdates = canUpdate || updates.length > 0

  const showMoney = isOwner && (Boolean(totals) || !editable)
  const showFulfillment = isOwner && !isGive && canUpdateFulfillment(campaign)
  const showImpactReport = canEditImpactReport(campaign.status) || impactReport !== null
  // Owner-only whitelisted public aggregate snapshot for ClosingImpactAssistant (DOS/Give#664);
  // NEVER built for `#264` co-organizer editors and NEVER carries payments_stopped_* or account fields.
  const closingImpactLedgerSnapshot: ClosingImpactLedgerSnapshot | null =
    isOwner && totals
      ? buildClosingImpactLedgerSnapshot({
          asset: totals.asset,
          paid_amount: totals.paid_amount,
          other_in_amount: totals.other_in_amount,
          disbursed_amount: totals.disbursed_amount,
          unexplained_out_amount: totals.unexplained_out_amount,
          unexplained_out_count: totals.unexplained_out_count,
          refunded_amount: totals.refunded_amount,
        })
      : null
  const closingImpactMilestones: ClosingImpactMilestoneRef[] = milestones.map((m) => ({
    title: m.title,
    targetAmountVnd: String(m.target_amount),
    description: m.description ?? null,
  }))
  const boundBankBin = typeof accounts?.bound?.bank_bin === "string" ? accounts.bound.bank_bin.trim() : ""
  const isOwnerAccountBankEligible =
    isOwner &&
    isRealtimeEnabled &&
    accounts?.bound != null &&
    accounts.boundUnusable === null &&
    accounts.bound.channel !== "crypto" &&
    boundBankBin !== "" &&
    enabledRealtimeBins.has(boundBankBin)
  const boundTingeeLinkBankBin =
    typeof accounts?.boundTingeeLink?.bank_bin === "string" ? accounts.boundTingeeLink.bank_bin.trim() : ""
  const isBoundTingeeLinkBankEnabled =
    boundTingeeLinkBankBin !== "" &&
    boundTingeeLinkBankBin === boundBankBin &&
    enabledRealtimeBins.has(boundTingeeLinkBankBin)
  const isOwnerAccountRealtimeReady =
    isOwnerAccountBankEligible && accounts?.boundTingeeLink?.status === "active" && isBoundTingeeLinkBankEnabled
  const isOwnerAccountRealtimePending =
    isOwnerAccountBankEligible && accounts?.boundTingeeLink?.status === "pending" && isBoundTingeeLinkBankEnabled
  const isRealtimeReconciled = isOwner ? isOwnerAccountRealtimeReady : editorPublicRealtimeReconciled
  const readinessReconciliationHint =
    isOwner &&
    editable &&
    accounts?.bound != null &&
    accounts.boundUnusable === null &&
    accounts.bound.channel !== "crypto"
      ? {
          isRealtimeEnabled,
          isAccountRealtimeReady: isOwnerAccountRealtimeReady,
          isBankEligibleForRealtime: isOwnerAccountBankEligible,
          isRealtimePending: isOwnerAccountRealtimePending,
        }
      : null
  const now = new Date()
  const nowMs = now.getTime()
  const crowdfundingTierAvailability = !isGive
    ? summarizeCrowdfundingTierAvailability(tiers, now)
    : { hasActiveTiers: false, earlyBirdAvailable: false }
  const campaignCategoryLabel = categories.find((cat) => cat.id === campaign.category_id)?.name ?? null
  const launchKitCampaign: OrganizerLaunchKitCampaignInput = {
    slug: campaign.slug,
    title: campaign.title,
    type: campaign.type,
    status: campaign.status,
    asset: campaign.asset,
    goal_amount: campaign.goal_amount,
    stretch_goal_amount: campaign.stretch_goal_amount ?? null,
    hasActiveTiers: crowdfundingTierAvailability.hasActiveTiers,
    earlyBirdAvailable: crowdfundingTierAvailability.earlyBirdAvailable,
    summary: campaign.summary ?? null,
    categoryLabel: campaignCategoryLabel,
    pressKitTiers: !isGive ? selectPressKitHighlightTiers(tiers, now) : null,
    pressKitMilestones: !isGive ? selectPressKitMilestones(milestones) : null,
    starts_at: campaign.starts_at,
    ends_at: campaign.ends_at,
    prelaunch_public: prelaunchPublic,
    payments_stopped_at: campaign.payments_stopped_at ?? null,
    isRealtimeReconciled,
  }
  const showLaunchKit = isOrganizerLaunchKitEligible(launchKitCampaign, now)
  const showSocialDigest = isOrganizerSocialDigestEligible(campaign.status, campaign.slug)
  const showFaqReplyKit = isOrganizerFaqReplyEligible(campaign.status, campaign.slug)
  const socialDigestRaisedVnd = isOwner && totals ? honestRaisedVnd(campaign, totals) : null
  const socialDigestSupportersCount =
    isOwner && totals && campaign.display_options.backers_count !== false
      ? isGive
        ? totals.supporters_count
        : totals.backers_count
      : null
  const socialDigestDisbursedVnd = isOwner && totals && totals.disbursed_amount > 0 ? totals.disbursed_amount : null
  const socialDigestUnexplainedOutVnd =
    isOwner && totals && totals.unexplained_out_amount > 0 ? totals.unexplained_out_amount : null
  const socialDigestUnexplainedOutCount =
    isOwner && totals && totals.unexplained_out_count > 0 ? totals.unexplained_out_count : null
  const launchKitTotals: OrganizerLaunchKitTotalsInput | null =
    isOwner && totals
      ? {
          asset: totals.asset,
          raisedVnd: honestRaisedVnd(campaign, totals),
          supportersCount:
            campaign.display_options.backers_count !== false
              ? isGive
                ? totals.supporters_count
                : totals.backers_count
              : null,
          payments_stopped_at: totals.payments_stopped_at,
        }
      : !isOwner && campaign.status === "live" && campaign.payments_stopped_at === null
        ? { payments_stopped_at: null }
        : null
  const hasCustomizedAdvancedSettings = hasCustomizedAdvancedContentSettings(campaign)
  const hasGalleryData = galleryPhotos !== null && galleryPhotos.length > 0
  const openGallery = galleryPhotos === null || hasGalleryData
  const hasVideoData = youtubeVideo !== null
  const openVideo = youtubeState === null || hasVideoData
  const hasMilestonesData = milestones.length > 0
  const hasFaqsData = faqs !== null && faqs.length > 0
  const openFaqs = faqs === null || hasFaqsData
  const optionalSectionFlags = [
    hasGalleryData,
    hasVideoData,
    hasMilestonesData,
    hasFaqsData,
    ...(showPrelaunch ? [prelaunchPublic] : []),
    ...(showMonthly ? [allowMonthly] : []),
  ]
  const visibleOptionalCount = optionalSectionFlags.length
  const populatedOptionalCount = optionalSectionFlags.filter(Boolean).length

  const coreToc = [
    readiness && { id: "readiness", label: "Sẵn sàng gửi duyệt" },
    showLaunchKit && { id: ORGANIZER_LAUNCH_KIT_SECTION_ID, label: "Bộ công cụ lan tỏa" },
    showFulfillment && { id: "fulfillment", label: "Giao quà" },
    showConversionFunnel && { id: "conversion-funnel", label: "Phễu chuyển đổi" },
    showMoney && { id: "money", label: "Sao kê và giải trình chi" },
    { id: "content", label: "Nội dung" },
    { id: "cover-image", label: "Ảnh bìa" },
    !isGive && { id: "reward-tiers", label: "Phần thưởng" },
    isOwner && { id: "receiving-account", label: "Tài khoản nhận tiền" },
    { id: "status", label: "Trạng thái" },
  ].filter((item): item is { id: string; label: string } => Boolean(item))

  const optionalToc = [
    { id: "photo-gallery", label: "Thư viện ảnh" },
    { id: "pitch-video", label: "Video giới thiệu" },
    { id: "milestones", label: "Các mốc mục tiêu" },
    { id: "faqs", label: "Câu hỏi thường gặp" },
    showPrelaunch && { id: "prelaunch", label: "Trang Sắp ra mắt" },
    showMonthly && { id: "monthly", label: "Ủng hộ hằng tháng" },
  ].filter((item): item is { id: string; label: string } => Boolean(item))

  const supportToc = [
    showUpdates && { id: "updates", label: "Cập nhật" },
    showImpactReport && { id: "impact-report", label: "Báo cáo tổng kết" },
    editable && { id: "ai-precheck", label: "AI tự kiểm tra" },
    { id: ORGANIZER_ASSISTANT_SECTION_ID, label: "Trợ lý AI" },
  ].filter((item): item is { id: string; label: string } => Boolean(item))

  return (
    <MeDetail>
      {headerAndTabs}

      <div className="space-y-4">
        {isEditor && (
          <Callout tone="info" title="Quyền đồng tổ chức (biên tập viên)">
            Bạn có thể sửa nội dung, ảnh bìa, thư viện ảnh, video giới thiệu, các mốc mục tiêu, phần thưởng, câu hỏi
            thường gặp, đăng cập nhật và viết báo cáo tổng kết theo trạng thái chiến dịch. Tài khoản nhận tiền, sao kê,
            giải trình khoản chi, giao quà, tạo bản sao, gửi duyệt, hủy chiến dịch và quản lý đội ngũ thuộc quyền riêng
            của người tổ chức chính.
          </Callout>
        )}
        <StatusNotice
          status={campaign.status}
          reviewNote={campaign.review_note}
          accountBlock={isOwner ? openingBlock(accounts) : null}
          ended={campaign.ends_at !== null && new Date(campaign.ends_at) <= now}
          paymentsStopped={isOwner && Boolean(totals?.payments_stopped_at)}
          isEditor={isEditor}
        />
        {isOwner && totals?.payments_stopped_at && (
          <Callout
            tone="warning"
            className="break-words"
            title={`Give đang tạm dừng yêu cầu thanh toán của dự án này từ ${formatDateTime(totals.payments_stopped_at)}.`}
          >
            {totals.payments_stopped_note && <p className="whitespace-pre-line">{totals.payments_stopped_note}</p>}
            <p>
              Người ủng hộ đang chờ thanh toán tạm thời không được nhắc chuyển tiền và trang thanh toán đang ẩn; trang
              dự án công khai thông báo này. Cần trao đổi, hãy liên hệ đội ngũ Give qua email <ContactEmailLink />.
            </p>
          </Callout>
        )}
      </div>

      <div className="lg:grid lg:grid-cols-12 lg:gap-x-6">
        <EditorDisclosureAutoOpen />
        {/* The editor is long: on wide screens a sticky list of its sections in the 4-column sidebar; phones scroll. */}
        <nav
          aria-label="Các mục của trình sửa"
          className="hidden min-w-0 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:block lg:self-start"
        >
          <p className="px-3 text-sm font-semibold text-muted">Trên trang này</p>
          <ul className="mt-2 space-y-1">
            {coreToc.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  className="flex min-h-11 items-center rounded px-3 text-base text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-4"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>

          <p className="mt-4 border-t border-border px-3 pt-4 text-sm font-semibold text-muted">
            Mở rộng (không bắt buộc)
          </p>
          <ul className="mt-2 space-y-1">
            {optionalToc.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  className="flex min-h-11 items-center rounded px-3 text-base text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-4"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>

          {supportToc.length > 0 && (
            <>
              <p className="mt-4 border-t border-border px-3 pt-4 text-sm font-semibold text-muted">
                Cập nhật &amp; Hỗ trợ
              </p>
              <ul className="mt-2 space-y-1">
                {supportToc.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="flex min-h-11 items-center rounded px-3 text-base text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-4"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </nav>

        <div className="min-w-0 space-y-12 lg:col-span-8 lg:row-start-1">
          {readiness && (
            <CampaignReadinessCard
              readiness={readiness}
              isOwner={isOwner}
              reconciliationHint={readinessReconciliationHint}
            />
          )}

          {showLaunchKit && (
            <CampaignLaunchKitPanel
              campaign={launchKitCampaign}
              totals={launchKitTotals}
              isOwner={isOwner}
              origin={siteOrigin()}
              nowIso={now.toISOString()}
            />
          )}

          {showSocialDigest && (
            <OrganizerSocialDigestCard
              title={campaign.title}
              slug={campaign.slug}
              type={campaign.type}
              status={campaign.status}
              raisedVnd={socialDigestRaisedVnd}
              goalVnd={campaign.goal_amount}
              supportersCount={socialDigestSupportersCount}
              disbursedVnd={socialDigestDisbursedVnd}
              unexplainedOutVnd={socialDigestUnexplainedOutVnd}
              unexplainedOutCount={socialDigestUnexplainedOutCount}
              origin={siteOrigin()}
              isCoOrganizer={isEditor}
            />
          )}

          {showFaqReplyKit && (
            <OrganizerFaqReplyKit
              slug={campaign.slug}
              campaignTitle={campaign.title}
              campaignType={campaign.type}
              status={campaign.status}
              origin={siteOrigin()}
              isCoOrganizer={isEditor}
            />
          )}

          {showFulfillment && <FulfillmentLink campaignId={campaign.id} />}

          {showConversionFunnel && (
            <CampaignConversionFunnelCard
              campaignId={campaign.id}
              campaignType={campaign.type}
              campaignStatus={campaign.status}
              audienceCount={funnelFollowersRaw}
              intentCount={funnelIntentCount}
              verifiedCount={funnelVerifiedCount}
              showSupportersLink={isOwner && isPublicCampaign}
              showAnalyticsLink={isOwner && isPublicCampaign}
            />
          )}

          {showMoney && (
            <Panel
              id="money"
              title="Sao kê và giải trình chi"
              description={
                totals ? (
                  <p className={totals.unexplained_out_count > 0 ? "font-medium text-warning" : undefined}>
                    {totals.unexplained_out_count > 0
                      ? `${totals.unexplained_out_count} khoản chi chưa giải trình (công khai trên trang chiến dịch).`
                      : "Mọi khoản chi đã được giải trình."}
                  </p>
                ) : (
                  <p>Các khoản tiền ra từ tài khoản nhận của chiến dịch.</p>
                )
              }
            >
              <div className="flex flex-wrap gap-3">
                <ButtonLink href={`/quan-ly/chien-dich/${campaign.id}/nguoi-ung-ho`} variant="secondary">
                  {isGive ? "Danh sách người ủng hộ" : "Danh sách cam kết & ủng hộ"}
                </ButtonLink>
                <ButtonLink href={`/quan-ly/chien-dich/${campaign.id}/chua-khop`} variant="secondary">
                  Khớp tiền vào chưa có mã
                </ButtonLink>
                <ButtonLink
                  href={`/quan-ly/chien-dich/${campaign.id}/giai-ngan`}
                  variant={totals && totals.unexplained_out_count > 0 ? "primary" : "secondary"}
                >
                  Giải trình khoản chi
                </ButtonLink>
              </div>
            </Panel>
          )}

          <Panel
            id="content"
            title="Nội dung"
            description={
              editable ? undefined : (
                <p className="text-muted">Nội dung chỉ sửa được khi chiến dịch là bản nháp hoặc cần chỉnh sửa.</p>
              )
            }
          >
            {editable && (
              <div className="mb-8 max-w-160">
                <LazyCampaignPreflightAssistant
                  surface="editor"
                  campaignId={campaign.id}
                  campaignType={campaign.type}
                  isOwner={isOwner}
                  nowMs={nowMs}
                  faqCount={faqs ? faqs.length : 0}
                  initialDraft={{
                    campaignType: campaign.type,
                    title: campaign.title,
                    summary: campaign.summary ?? "",
                    story: campaign.story ?? "",
                    beneficiaryName: campaign.beneficiary_name ?? "",
                    beneficiaryRelation: campaign.beneficiary_relation ?? "",
                    goalAmountVnd: String(campaign.goal_amount),
                    startsAt: toVietnamLocalInput(campaign.starts_at),
                    endsAt: toVietnamLocalInput(campaign.ends_at),
                    milestones: milestones.map((m) => ({
                      title: m.title,
                      targetAmountVnd: String(m.target_amount),
                      description: m.description ?? undefined,
                    })),
                  }}
                />
              </div>
            )}
            <ActionForm action={saveContent.bind(null, campaign.id)}>
              <fieldset disabled={!editable} className="max-w-160 space-y-8">
                <div className="space-y-6">
                  <div>
                    <label htmlFor="title" className="label">
                      Tiêu đề
                    </label>
                    {editable ? (
                      <PublicPiiGuardedInput
                        id="title"
                        name="title"
                        warningId="title_pii_warning"
                        surfaceLabel="tiêu đề công khai của chiến dịch"
                        className="field scroll-mt-24"
                        defaultValue={campaign.title}
                        required
                        minLength={5}
                        maxLength={120}
                      />
                    ) : (
                      <input
                        id="title"
                        name="title"
                        className="field scroll-mt-24"
                        defaultValue={campaign.title}
                        required
                        minLength={5}
                        maxLength={120}
                      />
                    )}
                  </div>
                  <div>
                    <label htmlFor="category_id" className="label">
                      Danh mục
                    </label>
                    <select
                      id="category_id"
                      name="category_id"
                      className="field scroll-mt-24"
                      defaultValue={campaign.category_id ?? ""}
                    >
                      <option value="">Chọn danh mục</option>
                      {categoriesFor(categories, campaign.type).map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.icon} {category.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Field
                    htmlFor="summary"
                    label="Tóm tắt"
                    info="Tối đa 200 ký tự, hiện ở đầu phần Câu chuyện trên trang chiến dịch."
                    infoId="summary_hint"
                    infoLabel="Giải thích vị trí hiển thị tóm tắt chiến dịch"
                  >
                    {editable ? (
                      <PublicPiiGuardedTextarea
                        id="summary"
                        name="summary"
                        warningId="summary_pii_warning"
                        surfaceLabel="tóm tắt công khai của chiến dịch"
                        className="field scroll-mt-24"
                        rows={2}
                        maxLength={200}
                        aria-describedby="summary_hint"
                        defaultValue={campaign.summary ?? ""}
                      />
                    ) : (
                      <textarea
                        id="summary"
                        name="summary"
                        className="field scroll-mt-24"
                        rows={2}
                        maxLength={200}
                        aria-describedby="summary_hint"
                        defaultValue={campaign.summary ?? ""}
                      />
                    )}
                  </Field>
                  <MarkdownEditorField
                    id="story"
                    name="story"
                    label="Câu chuyện"
                    defaultValue={campaign.story ?? ""}
                    rows={12}
                    maxLength={50000}
                    hintId="story_hint"
                    hint="Ít nhất 100 ký tự. Hỗ trợ Markdown (tiêu đề, danh sách, liên kết)."
                    textareaClassName="font-mono leading-relaxed"
                    disabled={!editable}
                    piiGuard={{
                      warningId: "story_pii_warning",
                      surfaceLabel: "câu chuyện công khai của chiến dịch",
                    }}
                  />
                </div>

                {isGive && (
                  <div className="space-y-4 border-t border-border pt-6">
                    <h3 className="text-h3">Người thụ hưởng</h3>
                    <div className="grid gap-6 sm:grid-cols-2 [&>*]:min-w-0">
                      <div>
                        <label htmlFor="beneficiary_name" className="label">
                          Người thụ hưởng
                        </label>
                        {editable ? (
                          <PublicPiiGuardedInput
                            id="beneficiary_name"
                            name="beneficiary_name"
                            warningId="beneficiary_name_pii_warning"
                            surfaceLabel="tên người thụ hưởng công khai trên trang chiến dịch"
                            className="field scroll-mt-24"
                            maxLength={120}
                            defaultValue={campaign.beneficiary_name ?? ""}
                          />
                        ) : (
                          <input
                            id="beneficiary_name"
                            name="beneficiary_name"
                            className="field scroll-mt-24"
                            maxLength={120}
                            defaultValue={campaign.beneficiary_name ?? ""}
                          />
                        )}
                      </div>
                      <div>
                        <label htmlFor="beneficiary_relation" className="label">
                          Quan hệ với bạn
                        </label>
                        {editable ? (
                          <PublicPiiGuardedInput
                            id="beneficiary_relation"
                            name="beneficiary_relation"
                            warningId="beneficiary_relation_pii_warning"
                            surfaceLabel="thông tin quan hệ người thụ hưởng công khai trên trang chiến dịch"
                            className="field"
                            maxLength={120}
                            placeholder="Ví dụ: bản thân, người thân, cộng đồng…"
                            defaultValue={campaign.beneficiary_relation ?? ""}
                          />
                        ) : (
                          <input
                            id="beneficiary_relation"
                            name="beneficiary_relation"
                            className="field"
                            maxLength={120}
                            placeholder="Ví dụ: bản thân, người thân, cộng đồng…"
                            defaultValue={campaign.beneficiary_relation ?? ""}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-4 border-t border-border pt-6">
                  <h3 className="text-h3">Mục tiêu và thời gian</h3>
                  <div className="space-y-6">
                    <div>
                      <label htmlFor="goal_amount" className="label">
                        Mục tiêu (₫)
                      </label>
                      <input
                        id="goal_amount"
                        name="goal_amount"
                        className="field scroll-mt-24 tabular-nums"
                        inputMode="numeric"
                        required
                        defaultValue={String(campaign.goal_amount)}
                      />
                    </div>
                    <div className="grid gap-6 sm:grid-cols-2 [&>*]:min-w-0">
                      <Field
                        htmlFor="starts_at"
                        label="Bắt đầu (giờ Việt Nam, không bắt buộc)"
                        info="Để trống thì mở ngay khi được duyệt."
                        infoId="starts_at_hint"
                        infoLabel="Giải thích thời điểm mở chiến dịch khi để trống ngày bắt đầu"
                      >
                        <input
                          id="starts_at"
                          name="starts_at"
                          type="datetime-local"
                          className="field scroll-mt-24"
                          aria-describedby="starts_at_hint"
                          defaultValue={toVietnamLocalInput(campaign.starts_at)}
                        />
                      </Field>
                      <Field
                        htmlFor="ends_at"
                        label="Kết thúc (giờ Việt Nam)"
                        info={isGive ? undefined : "Dự án có quà tặng gây quỹ tối đa 60 ngày."}
                        infoId={isGive ? undefined : "ends_at_hint"}
                        infoLabel={isGive ? undefined : "Giải thích giới hạn thời gian gây quỹ cho dự án có quà tặng"}
                      >
                        <input
                          id="ends_at"
                          name="ends_at"
                          type="datetime-local"
                          className="field scroll-mt-24"
                          aria-describedby={isGive ? undefined : "ends_at_hint"}
                          defaultValue={toVietnamLocalInput(campaign.ends_at)}
                        />
                      </Field>
                    </div>
                    <details
                      data-content-advanced-settings
                      open={hasCustomizedAdvancedSettings}
                      className="group/advanced border-t border-border pt-4"
                    >
                      <summary className="flex min-h-11 min-w-0 cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded px-1 text-base font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
                        <span className="flex min-w-0 items-center gap-2">
                          <ChevronDownIcon
                            width={20}
                            height={20}
                            className="shrink-0 text-muted transition-transform duration-150 group-open/advanced:rotate-180 motion-reduce:transition-none"
                          />
                          <span className="break-words">Cài đặt nâng cao (không bắt buộc)</span>
                        </span>
                        <Badge tone={hasCustomizedAdvancedSettings ? "info" : "neutral"} wrap>
                          {hasCustomizedAdvancedSettings ? "Đã tùy chỉnh" : "Mặc định"}
                        </Badge>
                      </summary>
                      <div className="mt-4 grid gap-6 sm:grid-cols-2 [&>*]:min-w-0">
                        <div>
                          <label htmlFor="min_contribution" className="label">
                            Góp tối thiểu (₫)
                          </label>
                          <input
                            id="min_contribution"
                            name="min_contribution"
                            className="field scroll-mt-24 tabular-nums"
                            inputMode="numeric"
                            required
                            defaultValue={String(campaign.min_contribution)}
                          />
                        </div>
                        {!isGive && (
                          <>
                            <div>
                              <label htmlFor="stretch_goal_amount" className="label">
                                Mục tiêu mở rộng (₫, không bắt buộc)
                              </label>
                              <input
                                id="stretch_goal_amount"
                                name="stretch_goal_amount"
                                className="field scroll-mt-24 tabular-nums"
                                inputMode="numeric"
                                defaultValue={campaign.stretch_goal_amount ? String(campaign.stretch_goal_amount) : ""}
                              />
                            </div>
                            <div>
                              <label htmlFor="payment_window_days" className="label">
                                Số ngày để người ủng hộ thanh toán
                              </label>
                              <input
                                id="payment_window_days"
                                name="payment_window_days"
                                type="number"
                                min={1}
                                max={30}
                                required
                                className="field scroll-mt-24 tabular-nums"
                                defaultValue={campaign.payment_window_days}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </details>
                  </div>
                </div>

                <fieldset className="border-t border-border pt-6">
                  <legend className="float-left w-full text-h3 text-fg">Hiển thị trên trang công khai</legend>
                  <div className="clear-left flex flex-wrap gap-x-8 pt-2">
                    <label className={checkLabelClass}>
                      <input
                        type="checkbox"
                        name="show_progress_bar"
                        className={checkInputClass}
                        defaultChecked={campaign.display_options.progress_bar !== false}
                      />
                      Thanh tiến độ
                    </label>
                    <label className={checkLabelClass}>
                      <input
                        type="checkbox"
                        name="show_backers_count"
                        className={checkInputClass}
                        defaultChecked={campaign.display_options.backers_count !== false}
                      />
                      Số người ủng hộ
                    </label>
                    <label className={checkLabelClass}>
                      <input
                        type="checkbox"
                        name="show_time_remaining"
                        className={checkInputClass}
                        defaultChecked={campaign.display_options.time_remaining !== false}
                      />
                      Thời gian còn lại
                    </label>
                  </div>
                </fieldset>

                {editable && (
                  <div className="border-t border-border pt-6">
                    <SubmitButton className={buttonClass()}>Lưu nội dung</SubmitButton>
                  </div>
                )}
              </fieldset>
            </ActionForm>
          </Panel>

          <Panel id="cover-image" title="Ảnh bìa">
            <div className="grid gap-6 sm:grid-cols-2">
              <figure className="min-w-0">
                <div className="relative aspect-[16/9] overflow-hidden rounded border border-border bg-surface">
                  {campaign.cover?.storage_path ? (
                    <Image
                      src={privateCoverUrl(campaign.cover.storage_path)}
                      unoptimized
                      alt={campaign.cover.alt ?? campaign.title}
                      fill
                      sizes="(min-width: 640px) 50vw, 100vw"
                      className="object-cover"
                    />
                  ) : (
                    <CoverPlaceholder type={campaign.type} />
                  )}
                </div>
                {!campaign.cover?.storage_path && (
                  <figcaption className="mt-2 text-sm text-muted">Chưa có ảnh bìa</figcaption>
                )}
              </figure>
              {editable && (
                <ActionForm action={uploadCover.bind(null, campaign.id)} resetOnSuccess className="min-w-0 space-y-6">
                  <Field
                    htmlFor="cover"
                    label="Chọn ảnh"
                    info="JPEG, PNG hoặc WebP, tối đa 4 MB. Nên dùng tỉ lệ 16:9."
                    infoId="cover_hint"
                    infoLabel="Giải thích định dạng và kích thước ảnh bìa"
                  >
                    <input
                      id="cover"
                      name="cover"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      required
                      aria-describedby="cover_hint"
                      className={fileInputClass}
                    />
                  </Field>
                  <div>
                    <label htmlFor="alt" className="label">
                      Mô tả ảnh (không bắt buộc)
                    </label>
                    <PublicPiiGuardedInput
                      id="alt"
                      name="alt"
                      warningId="cover_alt_pii_warning"
                      surfaceLabel="mô tả ảnh bìa công khai trên trang chiến dịch"
                      className="field"
                      maxLength={200}
                    />
                  </div>
                  <SubmitButton className={buttonClass({ variant: "secondary" })}>Tải ảnh lên</SubmitButton>
                </ActionForm>
              )}
            </div>
          </Panel>

          {!isGive && (
            <RewardTiersSection
              campaignId={campaign.id}
              campaignType={campaign.type}
              status={campaign.status}
              minContribution={campaign.min_contribution}
              startsAt={campaign.starts_at}
              endsAt={campaign.ends_at}
              tiers={tiers}
            />
          )}

          {isOwner && !accounts && (
            <Panel id="receiving-account" title="Tài khoản nhận tiền">
              <Callout tone="danger">
                Không tải được tài khoản nhận tiền của chiến dịch. Hãy tải lại trang, hoặc xem tại trang{" "}
                <Link href="/quan-ly/tai-khoan" className="font-medium underline">
                  Tài khoản nhận tiền
                </Link>
                .
              </Callout>
            </Panel>
          )}

          {isOwner && accounts && (
            <ReceivingAccountSection
              campaignId={campaign.id}
              status={campaign.status}
              type={campaign.type}
              accounts={accounts}
            />
          )}

          <Panel id="status" title="Trạng thái">
            <div className="space-y-6">
              {statusEvents.length > 0 && (
                <div className="max-w-160">
                  <StatusHistory events={statusEvents} campaignTitle={campaign.title} />
                </div>
              )}
              {isOwner ? (
                <>
                  {editable && (
                    <ActionForm
                      action={submitForReview.bind(null, campaign.id)}
                      className={
                        statusEvents.length > 0
                          ? "max-w-160 space-y-4 border-t border-border pt-6"
                          : "max-w-160 space-y-4"
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                        <span>Nội dung sẽ tạm khóa trong thời gian chờ kiểm duyệt viên phản hồi.</span>
                        <InfoTip
                          id="submit_review_rules_tip"
                          variant="help"
                          label="Giải thích điều kiện trước khi gửi duyệt chiến dịch"
                        >
                          Khi gửi duyệt, bạn không sửa được nội dung cho tới khi kiểm duyệt viên trả lời. Cần có danh
                          mục, tóm tắt, câu chuyện ít nhất 100 ký tự, ngày kết thúc
                          {isGive ? ", người thụ hưởng" : ""} và tài khoản nhận tiền VietQR đã xác minh.
                        </InfoTip>
                      </div>
                      {submitBlocked && (
                        <Callout tone="warning" role="alert">
                          Chưa gửi duyệt được: chiến dịch cần gắn một tài khoản nhận tiền đã xác minh, đứng tên bạn.{" "}
                          {accounts?.bound &&
                          accounts.boundHasTransactions &&
                          !canAskSwap(campaign.status, campaign.type, accounts.boundHasTransactions) ? (
                            <>
                              Tài khoản đang gắn không còn dùng được và đã nhận giao dịch nên không nhả được: hãy liên
                              hệ đội ngũ Give qua email <ContactEmailLink /> để được hỗ trợ.
                            </>
                          ) : (
                            <>
                              {accounts?.bound
                                ? accounts.boundHasTransactions
                                  ? "Tài khoản đang gắn không còn dùng được và đã nhận giao dịch nên không nhả được: gửi yêu cầu đổi tài khoản trong mục "
                                  : "Tài khoản đang gắn không còn dùng được: nhả nó trong mục "
                                : "Chiến dịch này chưa gắn tài khoản: chọn tài khoản trong mục "}
                              <a href="#receiving-account" className="font-medium underline">
                                Tài khoản nhận tiền
                              </a>{" "}
                              {accounts?.bound
                                ? accounts.boundHasTransactions
                                  ? "ở trên để bộ phận tài chính duyệt"
                                  : "ở trên rồi gắn tài khoản khác"
                                : "ở trên"}
                              , hoặc khai báo và xác minh tài khoản tại trang{" "}
                              <Link href="/quan-ly/tai-khoan" className="font-medium underline">
                                Tài khoản nhận tiền
                              </Link>
                              .
                            </>
                          )}
                        </Callout>
                      )}
                      <SubmitButton className={buttonClass({ size: "lg" })} disabled={Boolean(submitBlocked)}>
                        Gửi duyệt
                      </SubmitButton>
                    </ActionForm>
                  )}
                  {organizerCanCancel(campaign.status) && (
                    <ActionForm
                      action={cancelCampaign.bind(null, campaign.id)}
                      className={
                        editable || statusEvents.length > 0 ? "max-w-160 border-t border-border pt-6" : "max-w-160"
                      }
                      confirm="Hủy chiến dịch là vĩnh viễn. Tiếp tục?"
                    >
                      <label htmlFor="cancel_reason" className="label">
                        Hủy chiến dịch
                      </label>
                      <div className="flex flex-col gap-3 sm:flex-row">
                        <input
                          id="cancel_reason"
                          name="reason"
                          className="field sm:flex-1"
                          placeholder="Lý do (không bắt buộc)"
                          maxLength={500}
                        />
                        <SubmitButton className={buttonClass({ variant: "danger", className: "shrink-0" })}>
                          Hủy chiến dịch
                        </SubmitButton>
                      </div>
                    </ActionForm>
                  )}
                  {campaign.status === "draft" && (
                    <ActionForm action={deleteDraft.bind(null, campaign.id)} confirm="Xóa hẳn bản nháp này?">
                      <SubmitButton className={buttonClass({ variant: "danger" })}>Xóa bản nháp</SubmitButton>
                    </ActionForm>
                  )}
                  {!editable && !organizerCanCancel(campaign.status) && statusEvents.length === 0 && (
                    <p className="text-muted">Không có thao tác nào ở trạng thái này.</p>
                  )}
                </>
              ) : (
                <p className={statusEvents.length > 0 ? "border-t border-border pt-6 text-muted" : "text-muted"}>
                  Chỉ người tổ chức chính mới có thể gửi duyệt, hủy chiến dịch hoặc xóa bản nháp.
                </p>
              )}
            </div>
          </Panel>

          <section
            id="optional-enhancements"
            aria-labelledby="optional-enhancements-title"
            className="min-w-0 scroll-mt-24 border-t border-border pt-8"
          >
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
              <div className="min-w-0 flex-1 basis-64">
                <h2 id="optional-enhancements-title" className="text-h2 break-words">
                  Mở rộng thêm cho chiến dịch (không bắt buộc)
                </h2>
                <p className="mt-2 max-w-[68ch] text-sm text-muted">
                  Video, ảnh phụ, mốc mục tiêu, câu hỏi thường gặp — mục nào đã có dữ liệu sẽ tự động mở.
                </p>
              </div>
              <Badge tone={populatedOptionalCount > 0 ? "brand" : "neutral"} wrap data-optional-enhancements-count>
                <span className="tabular-nums">
                  {populatedOptionalCount}/{visibleOptionalCount} mục đã bật
                </span>
              </Badge>
            </div>

            <div className="mt-6 divide-y divide-border border-y border-border">
              <OptionalSectionDisclosure
                sectionKey="photo-gallery"
                label="Thư viện ảnh"
                open={openGallery}
                summaryMeta={
                  galleryPhotos === null ? (
                    <Badge tone="danger" wrap>
                      Lỗi tải
                    </Badge>
                  ) : galleryPhotos.length > 0 ? (
                    <Badge tone="brand" wrap>
                      <span className="tabular-nums">{galleryPhotos.length} ảnh</span>
                    </Badge>
                  ) : (
                    <span className="text-sm font-normal text-muted tabular-nums">0 ảnh</span>
                  )
                }
              >
                <GallerySection campaignId={campaign.id} status={campaign.status} photos={galleryPhotos} />
              </OptionalSectionDisclosure>

              <OptionalSectionDisclosure
                sectionKey="pitch-video"
                label="Video giới thiệu"
                open={openVideo}
                summaryMeta={
                  youtubeState === null ? (
                    <Badge tone="danger" wrap>
                      Lỗi tải
                    </Badge>
                  ) : youtubeVideo ? (
                    <Badge tone="brand" wrap>
                      Đã gắn video
                    </Badge>
                  ) : (
                    <span className="text-sm font-normal text-muted">Chưa có</span>
                  )
                }
              >
                <Panel
                  id="pitch-video"
                  title="Video giới thiệu"
                  description="Video YouTube hiện trên trang chiến dịch và chỉ tải từ YouTube khi người xem bấm phát."
                >
                  {!youtubeState ? (
                    <Callout tone="danger">Không tải được video giới thiệu. Hãy tải lại trang.</Callout>
                  ) : (
                    <div className="max-w-160 space-y-6">
                      {youtubeVideo ? (
                        <div className="space-y-1">
                          <p className="text-fg">
                            Video hiện tại:{" "}
                            <a
                              href={`https://www.youtube.com/watch?v=${youtubeVideo.youtube_id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="link break-all"
                            >
                              https://www.youtube.com/watch?v={youtubeVideo.youtube_id}
                            </a>
                          </p>
                          {youtubeVideo.alt && (
                            <p className="text-sm break-words text-muted">Mô tả: {youtubeVideo.alt}</p>
                          )}
                        </div>
                      ) : (
                        !editable && <p className="text-muted">Chiến dịch không có video giới thiệu.</p>
                      )}

                      {editable && (
                        <ActionForm action={saveYoutubeVideo.bind(null, campaign.id)} className="space-y-6">
                          <div
                            key={youtubeVideo ? `${youtubeVideo.youtube_id}:${youtubeVideo.alt ?? ""}` : "empty"}
                            className="space-y-6"
                          >
                            <Field
                              htmlFor="youtube_id"
                              label="Liên kết hoặc mã video YouTube"
                              hintId="youtube_id_hint"
                              hint="Dán liên kết YouTube (youtu.be, youtube.com/watch, shorts, embed) hoặc mã video 11 ký tự."
                            >
                              <input
                                id="youtube_id"
                                name="youtube_id"
                                className="field"
                                required
                                aria-describedby="youtube_id_hint"
                                placeholder="https://www.youtube.com/watch?v=..."
                                defaultValue={
                                  youtubeVideo ? `https://www.youtube.com/watch?v=${youtubeVideo.youtube_id}` : ""
                                }
                              />
                            </Field>
                            <Field htmlFor="youtube_alt" label="Mô tả video (không bắt buộc)">
                              <PublicPiiGuardedInput
                                id="youtube_alt"
                                name="alt"
                                warningId="youtube_alt_pii_warning"
                                surfaceLabel="mô tả video giới thiệu công khai trên trang chiến dịch"
                                className="field"
                                maxLength={200}
                                defaultValue={youtubeVideo?.alt ?? ""}
                              />
                            </Field>
                          </div>
                          <SubmitButton className={buttonClass({ variant: "secondary" })}>Lưu video</SubmitButton>
                        </ActionForm>
                      )}

                      {editable && youtubeVideo && (
                        <ActionForm
                          action={removeYoutubeVideo.bind(null, campaign.id)}
                          confirm="Gỡ video giới thiệu khỏi chiến dịch?"
                        >
                          <SubmitButton className={buttonClass({ variant: "danger" })}>Gỡ video</SubmitButton>
                        </ActionForm>
                      )}
                    </div>
                  )}
                </Panel>
              </OptionalSectionDisclosure>

              <OptionalSectionDisclosure
                sectionKey="milestones"
                label="Các mốc mục tiêu"
                open={hasMilestonesData}
                summaryMeta={
                  milestones.length > 0 ? (
                    <Badge tone="brand" wrap>
                      <span className="tabular-nums">{milestones.length} mốc</span>
                    </Badge>
                  ) : (
                    <span className="text-sm font-normal text-muted tabular-nums">0 mốc</span>
                  )
                }
              >
                <Panel
                  id="milestones"
                  title="Các mốc mục tiêu"
                  description={milestones.length === 0 ? undefined : "Mốc giúp người ủng hộ thấy tiền sẽ làm được gì."}
                  className={milestones.length === 0 ? "[&>div:last-child]:mt-2" : undefined}
                >
                  {milestones.length > 0 ? (
                    <ol className="divide-y divide-border rounded-md border border-border">
                      {milestones.map((milestone) => (
                        <li key={milestone.id} className="min-w-0 space-y-3 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                            <div className="min-w-0 flex-1 basis-56">
                              <p className="font-semibold break-words text-fg">{milestone.title}</p>
                              {milestone.description && (
                                <p className="mt-1 max-w-[68ch] break-words whitespace-pre-line text-fg">
                                  {milestone.description}
                                </p>
                              )}
                              {milestone.unlock_note && (
                                <p className="mt-1 max-w-[68ch] text-sm break-words whitespace-pre-line text-muted">
                                  <span className="font-medium text-fg">Khi đạt mốc:</span> {milestone.unlock_note}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="figure">{formatVnd(milestone.target_amount)}</span>
                              {editable && (
                                <ActionForm
                                  action={deleteMilestone.bind(null, campaign.id, milestone.id)}
                                  confirm={`Xóa mốc “${milestone.title}”?`}
                                >
                                  <SubmitButton className={buttonClass({ variant: "danger", size: "sm" })}>
                                    Xóa<span className="sr-only"> mốc {milestone.title}</span>
                                  </SubmitButton>
                                </ActionForm>
                              )}
                            </div>
                          </div>
                          {editable && (
                            <details className="group">
                              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 link [&::-webkit-details-marker]:hidden">
                                Sửa mốc<span className="sr-only">: {milestone.title}</span>
                                <ChevronDownIcon width={20} height={20} className="group-open:rotate-180" />
                              </summary>
                              <ActionForm
                                action={updateMilestone.bind(null, campaign.id, milestone.id)}
                                className="mt-3 max-w-160 space-y-6"
                              >
                                <MilestoneFields prefix={`milestone_${milestone.id}`} milestone={milestone} />
                                <SubmitButton className={buttonClass({ variant: "secondary" })}>
                                  Lưu mốc<span className="sr-only">: {milestone.title}</span>
                                </SubmitButton>
                              </ActionForm>
                            </details>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-muted">Chưa có mốc nào. Mốc giúp người ủng hộ thấy tiền sẽ làm được gì.</p>
                  )}
                  {editable && (
                    <ActionForm
                      action={addMilestone.bind(null, campaign.id)}
                      resetOnSuccess
                      className="mt-6 max-w-160 space-y-6 border-t border-border pt-6"
                    >
                      <h3 className="text-h3">Thêm mốc</h3>
                      <MilestoneFields prefix="milestone" milestone={null} />
                      <SubmitButton className={buttonClass({ variant: "secondary" })}>Thêm mốc</SubmitButton>
                    </ActionForm>
                  )}
                </Panel>
              </OptionalSectionDisclosure>

              <OptionalSectionDisclosure
                sectionKey="faqs"
                label="Câu hỏi thường gặp"
                open={openFaqs}
                summaryMeta={
                  faqs === null ? (
                    <Badge tone="danger" wrap>
                      Lỗi tải
                    </Badge>
                  ) : faqs.length > 0 ? (
                    <Badge tone="brand" wrap>
                      <span className="tabular-nums">{faqs.length} câu hỏi</span>
                    </Badge>
                  ) : (
                    <span className="text-sm font-normal text-muted tabular-nums">0 câu hỏi</span>
                  )
                }
              >
                <FaqSection
                  campaignId={campaign.id}
                  status={campaign.status}
                  faqs={faqs}
                  campaignType={campaign.type}
                />
              </OptionalSectionDisclosure>

              {showPrelaunch && (
                <OptionalSectionDisclosure
                  sectionKey="prelaunch"
                  label="Trang giới thiệu Sắp ra mắt"
                  open={prelaunchPublic}
                  summaryMeta={
                    prelaunchPublic ? (
                      <Badge tone="info" wrap>
                        {prelaunchFollowers > 0 ? (
                          <>
                            Đang bật · <span className="tabular-nums">{COUNT_FORMAT.format(prelaunchFollowers)}</span>{" "}
                            người chờ
                          </>
                        ) : (
                          "Đang bật"
                        )}
                      </Badge>
                    ) : (
                      <span className="text-sm font-normal text-muted">Đang tắt</span>
                    )
                  }
                >
                  <PrelaunchSection
                    campaignId={campaign.id}
                    slug={campaign.slug}
                    status={campaign.status}
                    startsAt={campaign.starts_at}
                    prelaunchPublic={prelaunchPublic}
                    followerCount={prelaunchFollowers}
                  />
                </OptionalSectionDisclosure>
              )}

              {showMonthly && (
                <OptionalSectionDisclosure
                  sectionKey="monthly"
                  label="Ủng hộ hằng tháng"
                  open={allowMonthly}
                  summaryMeta={
                    allowMonthly ? (
                      planSupporters === null ? (
                        <Badge tone="danger" wrap>
                          Đang bật · Lỗi tải
                        </Badge>
                      ) : planSupporters.length > 0 ? (
                        <Badge tone="brand" wrap>
                          Đang bật · <span className="tabular-nums">{COUNT_FORMAT.format(planSupporters.length)}</span>{" "}
                          người
                        </Badge>
                      ) : (
                        <Badge tone="brand" wrap>
                          Đang bật
                        </Badge>
                      )
                    ) : (
                      <span className="text-sm font-normal text-muted">Đang tắt</span>
                    )
                  }
                >
                  <MonthlySection
                    campaignId={campaign.id}
                    status={campaign.status}
                    endsAt={campaign.ends_at}
                    allowMonthly={allowMonthly}
                    supporters={planSupporters}
                  />
                </OptionalSectionDisclosure>
              )}
            </div>
          </section>

          {showUpdates && (
            <Panel
              id="updates"
              title="Cập nhật cho người ủng hộ"
              description={
                !canUpdate
                  ? "Chiến dịch không còn nhận cập nhật mới."
                  : canPublish
                    ? "Lưu bản nháp để kiểm tra và sửa lại trước khi đăng. Cập nhật đã đăng công khai trên trang chiến dịch là hồ sơ vĩnh viễn, không thể sửa hay xóa."
                    : "Bạn có thể soạn sẵn bản nháp cập nhật; cập nhật chỉ đăng công khai được sau khi chiến dịch được duyệt và một khi đã đăng sẽ không thể sửa hay xóa."
              }
            >
              {canUpdate && (
                <div className="mb-6 max-w-160">
                  <LazyCampaignUpdateAssistant
                    campaignId={campaign.id}
                    campaignType={campaign.type}
                    canPublish={canPublish}
                    isOwner={isOwner}
                    milestones={milestones.map((m) => ({
                      title: m.title,
                      targetAmountVnd: String(m.target_amount),
                      description: m.description ?? undefined,
                    }))}
                  />
                </div>
              )}
              {canUpdate && (
                <ActionForm action={postUpdate.bind(null, campaign.id)} resetOnSuccess className="max-w-160 space-y-6">
                  <UpdateFields
                    prefix="update"
                    update={null}
                    campaignType={campaign.type}
                    bodyHint={
                      canPublish
                        ? "Hỗ trợ Markdown (tiêu đề, danh sách, liên kết). Bản nháp chỉ mình bạn thấy và có thể sửa hoặc xóa bất cứ lúc nào. Cập nhật đã đăng công khai không thể sửa hay xóa."
                        : "Hỗ trợ Markdown (tiêu đề, danh sách, liên kết). Bản nháp chỉ mình bạn thấy; sau khi chiến dịch được duyệt, bạn có thể đăng công khai."
                    }
                  />
                  <div className="flex flex-wrap gap-3">
                    <SubmitButton name="intent" value="draft" className={buttonClass({ variant: "secondary" })}>
                      Lưu bản nháp
                    </SubmitButton>
                    {canPublish && (
                      <SubmitButton name="intent" value="publish" className={buttonClass()}>
                        Đăng cập nhật
                      </SubmitButton>
                    )}
                  </div>
                </ActionForm>
              )}

              {updates.length > 0 && (
                <div className={canUpdate ? "mt-6 border-t border-border pt-6" : undefined}>
                  <h3 className="text-h3">Các cập nhật ({updates.length})</h3>
                  <ol className="mt-3 divide-y divide-border rounded-md border border-border">
                    {updates.map((update) => {
                      const isDraft = update.published_at === null
                      const isBackersOnly = update.visibility === "backers"
                      return (
                        <li key={update.id} className="min-w-0 space-y-3 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                            <div className="min-w-0 flex-1 basis-56">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                {isDraft ? (
                                  <Badge wrap>Bản nháp</Badge>
                                ) : (
                                  <span className="text-sm text-muted tabular-nums">
                                    Đã đăng {formatDate(update.published_at)}
                                  </span>
                                )}
                                {isBackersOnly ? (
                                  <Badge tone="brand" wrap icon={<LockIcon width={16} height={16} />}>
                                    Chỉ dành cho người ủng hộ
                                  </Badge>
                                ) : (
                                  <Badge tone="neutral" wrap>
                                    Công khai
                                  </Badge>
                                )}
                                {!isDraft && isPublicCampaignVisible(campaign) && (
                                  <Link
                                    href={campaignUpdatePath(campaign.slug, update.id)}
                                    className="inline-flex min-h-11 items-center text-sm link"
                                  >
                                    Xem liên kết<span className="sr-only">: {update.title}</span>
                                  </Link>
                                )}
                              </div>
                              <p className="mt-1 font-semibold break-words text-fg">{update.title}</p>
                              <p className="mt-1 max-w-[68ch] break-words whitespace-pre-line text-fg">{update.body}</p>
                            </div>
                            {isDraft && canUpdate && (
                              <div className="flex flex-wrap items-center gap-2">
                                {canPublish && (
                                  <ActionForm
                                    action={publishDraftUpdate.bind(null, campaign.id, update.id)}
                                    confirm={
                                      isBackersOnly
                                        ? `Đăng bản nháp “${update.title}” cho người ủng hộ? Chỉ người ủng hộ hợp lệ đọc được nội dung đầy đủ và cập nhật đã đăng không thể sửa hay xóa.`
                                        : `Đăng công khai bản nháp “${update.title}”? Cập nhật đã đăng sẽ hiện công khai và không thể sửa hay xóa.`
                                    }
                                  >
                                    <SubmitButton className={buttonClass({ variant: "secondary", size: "sm" })}>
                                      {isBackersOnly ? "Đăng cho người ủng hộ" : "Đăng công khai"}
                                      <span className="sr-only">: {update.title}</span>
                                    </SubmitButton>
                                  </ActionForm>
                                )}
                                <ActionForm
                                  action={deleteDraftUpdate.bind(null, campaign.id, update.id)}
                                  confirm={`Xóa bản nháp “${update.title}”?`}
                                >
                                  <SubmitButton className={buttonClass({ variant: "danger", size: "sm" })}>
                                    Xóa bản nháp<span className="sr-only">: {update.title}</span>
                                  </SubmitButton>
                                </ActionForm>
                              </div>
                            )}
                          </div>
                          {isDraft && canUpdate && (
                            <details className="group">
                              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 link [&::-webkit-details-marker]:hidden">
                                Sửa bản nháp<span className="sr-only">: {update.title}</span>
                                <ChevronDownIcon width={20} height={20} className="group-open:rotate-180" />
                              </summary>
                              <ActionForm
                                action={updateDraftUpdate.bind(null, campaign.id, update.id)}
                                className="mt-3 max-w-160 space-y-6"
                              >
                                <UpdateFields
                                  prefix={`update_${update.id}`}
                                  update={update}
                                  campaignType={campaign.type}
                                />
                                <SubmitButton
                                  name="intent"
                                  value="draft"
                                  className={buttonClass({ variant: "secondary" })}
                                >
                                  Lưu bản nháp<span className="sr-only">: {update.title}</span>
                                </SubmitButton>
                              </ActionForm>
                            </details>
                          )}
                        </li>
                      )
                    })}
                  </ol>
                </div>
              )}
            </Panel>
          )}

          {showImpactReport && (
            <Panel
              id="impact-report"
              title="Báo cáo tổng kết tác động"
              description="Tổng kết kết quả thực hiện sau khi chiến dịch kết thúc để hiển thị công khai trên trang chiến dịch và hồ sơ người tổ chức."
            >
              <ImpactReportSection
                campaignId={campaign.id}
                campaignTitle={campaign.title}
                campaignSlug={campaign.slug}
                campaignType={campaign.type}
                campaignStatus={campaign.status}
                isOwner={isOwner}
                ledgerSnapshot={closingImpactLedgerSnapshot}
                milestones={closingImpactMilestones}
                origin={siteOrigin()}
                report={impactReport}
                action={saveImpactReport.bind(null, campaign.id)}
              />
            </Panel>
          )}

          {editable && (
            <AiPrecheckCard isOwner={isOwner} action={runOrganizerAiPrecheckAction.bind(null, campaign.id)} />
          )}
          <OrganizerAssistantCard campaignId={campaign.id} isOwner={isOwner} />
        </div>
      </div>
    </MeDetail>
  )
}

const BIND_CONFIRM =
  "Gắn tài khoản này với chiến dịch? Sau khi gửi duyệt, tài khoản chỉ được nhả khi chiến dịch đã xong hẳn phần tiền, hoặc khi chiến dịch được yêu cầu chỉnh sửa mà tài khoản chưa nhận giao dịch nào."

/**
 * Native `<details>` disclosure wrapper for optional campaign enhancements
 * (DOS/Give#1051): uses dividers instead of nested bordered cards (DESIGN.md 1 & 5),
 * places the rotating chevron before the label for vertical scanning, never puts
 * headings inside `<summary>`, and opens automatically when saved data exists.
 */
function OptionalSectionDisclosure({
  sectionKey,
  label,
  summaryMeta,
  open,
  children,
}: {
  sectionKey: string
  label: string
  summaryMeta: ReactNode
  open: boolean
  children: ReactNode
}) {
  return (
    <details data-optional-section={sectionKey} open={open} className="group/optional min-w-0">
      <summary className="flex min-h-11 min-w-0 cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded px-1 py-3 text-base font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDownIcon
            width={20}
            height={20}
            className="shrink-0 text-muted transition-transform duration-150 group-open/optional:rotate-180 motion-reduce:transition-none"
          />
          <span className="break-words">{label}</span>
        </span>
        <span className="max-w-full min-w-0">{summaryMeta}</span>
      </summary>
      <div className="min-w-0 pt-2 pb-6 [&>section]:border-t-0 [&>section]:pt-0 [&>section>div:first-child_h2]:sr-only">
        {children}
      </div>
    </details>
  )
}

/** One receiving account as a row: bank and number, holder name, and what sits on the right. */
function AccountRow({ account, aside }: { account: ReceivingAccount; aside?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 gap-3">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded bg-surface text-muted">
          <BankIcon />
        </span>
        <div className="min-w-0">
          {/* The owner's own page: the full number (RLS keeps other users out). */}
          <p className="font-semibold break-words text-fg">
            {bankLabel(account.bank_bin)} · <span className="tabular-nums">{account.account_number}</span>
          </p>
          <p className="break-words text-fg">{account.account_name}</p>
        </div>
      </div>
      {aside}
    </div>
  )
}

export const SAMPLE_VIETQR_AMOUNT_VND = 200_000
export const SAMPLE_VIETQR_REF_CODE = "GVMAU2345"

export interface BoundAccountVietQrPreview {
  svg: string | null
  bankLabelText: string
  accountNumber: string
  accountName: string
  isAutomatedReceivingNumber: boolean
  sampleAmountVnd: number
  sampleRefCode: string
}

export function buildBoundAccountVietQrPreview(
  account: Pick<ReceivingAccount, "bank_bin" | "account_number" | "account_name">,
  activeTingeeLink?: Pick<OrganizerTingeeLink, "status" | "link_mode" | "va_account_number"> | null
): BoundAccountVietQrPreview {
  const isActiveLink = activeTingeeLink?.status === "active"
  const payable = resolvePayableBankAccount({
    bank_bin: account.bank_bin ?? "",
    account_number: account.account_number ?? "",
    account_name: account.account_name ?? "",
    tingee_va_account_number: isActiveLink ? activeTingeeLink.va_account_number : null,
    tingee_link_mode: isActiveLink ? activeTingeeLink.link_mode : null,
  })
  const bankBin = payable.bankBin
  const accountNumber = payable.accountNumber
  const accountName = payable.accountName
  let svg: string | null = null
  try {
    const payload = buildDonationPayload({
      bankBin,
      accountNumber,
      amount: SAMPLE_VIETQR_AMOUNT_VND,
      addInfo: SAMPLE_VIETQR_REF_CODE,
    })
    svg = renderVietQrSvg(payload)
  } catch {
    svg = null
  }
  return {
    svg,
    bankLabelText: bankBin ? formatTransferBankLabel(bankBin) : "—",
    accountNumber,
    accountName,
    isAutomatedReceivingNumber: payable.isAutomatedReceivingNumber,
    sampleAmountVnd: SAMPLE_VIETQR_AMOUNT_VND,
    sampleRefCode: SAMPLE_VIETQR_REF_CODE,
  }
}

function BoundAccountVietQrPreviewCard({
  account,
  activeTingeeLink,
}: {
  account: ReceivingAccount
  activeTingeeLink?: OrganizerTingeeLink | null
}) {
  const preview = buildBoundAccountVietQrPreview(account, activeTingeeLink)
  const trimmedAccountName = preview.accountName.trim()
  const organizerAccountPhrase = trimmedAccountName ? `tài khoản của ${trimmedAccountName}` : "tài khoản của bạn"

  return (
    <div
      data-vietqr-donor-preview
      aria-label="Xem trước thẻ chuyển khoản của nhà hảo tâm"
      className="rounded-md border border-border bg-surface p-4"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h3 className="text-h3">Xem trước thẻ chuyển khoản của nhà hảo tâm</h3>
          <InfoTip id="vietqr_preview_tip" variant="info" label="Giải thích thẻ xem trước mã VietQR của nhà hảo tâm">
            Đây là giao diện thẻ chuyển khoản mà nhà hảo tâm sẽ nhìn thấy trên trang ủng hộ. Mã QR và nội dung chuyển
            khoản bên dưới chỉ là dữ liệu minh họa để bạn kiểm tra ngân hàng, số tài khoản và tên chủ tài khoản trước
            khi gửi duyệt.
          </InfoTip>
        </div>
        <Badge tone="info" wrap>
          Xem trước nhà hảo tâm · Mã minh hoạ
        </Badge>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
        {preview.svg ? (
          <div
            data-vietqr-preview-qr
            className="mx-auto w-full max-w-44 rounded-md border border-border bg-bg p-2.5 text-fg sm:mx-0 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
            // Pure in-house geometry from server/vietqr/render.ts; title is XML-escaped.
            dangerouslySetInnerHTML={{ __html: preview.svg }}
          />
        ) : (
          <div
            data-vietqr-preview-fallback
            className="flex min-h-36 w-full max-w-44 items-center justify-center rounded-md border border-border bg-bg p-3 text-center text-sm text-muted"
          >
            Chưa tạo được mã QR minh họa cho tài khoản này.
          </div>
        )}

        <dl className="min-w-0 divide-y divide-border text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2 py-2 first:pt-0">
            <dt className="text-muted">Ngân hàng</dt>
            <dd data-vietqr-preview-bank className="font-semibold break-words text-fg">
              {preview.bankLabelText}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <dt className={preview.isAutomatedReceivingNumber ? "flex items-center gap-1.5 text-muted" : "text-muted"}>
              Số tài khoản
              {preview.isAutomatedReceivingNumber && (
                <InfoTip
                  id="vietqr_preview_automated_account_tip"
                  variant="info"
                  label="Giải thích số tài khoản nhận xác nhận tự động"
                >
                  Đây là số tài khoản nhận xác nhận tự động do ngân hàng cấp cho kết nối tự động của bạn. Tiền ủng hộ đi
                  thẳng vào {organizerAccountPhrase} tại cùng ngân hàng và được Give ghi nhận ngay — Give không giữ
                  tiền.
                </InfoTip>
              )}
            </dt>
            <dd data-vietqr-preview-account-number className="font-mono font-semibold text-fg tabular-nums">
              {preview.accountNumber}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <dt className="text-muted">Chủ tài khoản</dt>
            <dd data-vietqr-preview-account-name className="font-semibold break-words text-fg">
              {preview.accountName}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <dt className="text-muted">Số tiền minh họa</dt>
            <dd data-vietqr-preview-amount className="font-semibold text-fg tabular-nums">
              {formatVnd(preview.sampleAmountVnd)}
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-2 last:pb-0">
            <dt className="text-muted">Nội dung CK minh họa</dt>
            <dd data-vietqr-preview-ref>
              <RefCode>{preview.sampleRefCode}</RefCode>
            </dd>
          </div>
        </dl>
      </div>
    </div>
  )
}

/**
 * The campaign's receiving account: the bound one with a release, or a picker
 * (DOS/Give#32; back campaigns too since DOS/Give#85; VietQR preview in DOS/Give#732).
 */
function ReceivingAccountSection({
  campaignId,
  status,
  type,
  accounts,
}: {
  campaignId: string
  status: CampaignStatus
  type: CampaignType
  accounts: EditorAccounts
}) {
  const { bound, boundTingeeLink, boundUnusable, boundHasTransactions, hasPaymentsDue, choices, swaps } = accounts
  // A binding that recorded money is never released early; where eligible it is swapped instead (DOS/Give#55, #77, #92).
  const releasable = canAskRelease(status, type) && !(isEditableStatus(status) && boundHasTransactions)
  const canSwap = canAskSwap(status, type, boundHasTransactions, hasPaymentsDue)
  const showSwapBlock = canSwap || pendingSwap(swaps) !== null
  return (
    <Panel
      id="receiving-account"
      title="Tài khoản nhận tiền"
      description={
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted">
          <span>
            {type === "give"
              ? "Nhận chuyển khoản VietQR trực tiếp từ người ủng hộ."
              : "Nhận thanh toán cam kết VietQR khi dự án đạt mục tiêu."}
          </span>
          <InfoTip
            id="receiving_account_rules_tip"
            variant="help"
            label="Giải thích quy định về tài khoản nhận tiền của chiến dịch"
          >
            {type === "give"
              ? "Người ủng hộ chuyển khoản thẳng vào tài khoản này qua mã VietQR (Give không giữ hộ tiền)."
              : "Khi dự án gây quỹ thành công, người ủng hộ thanh toán cam kết thẳng vào tài khoản này qua mã VietQR."}{" "}
            Chiến dịch cần gắn một tài khoản đã xác minh, đứng tên bạn, trước khi gửi duyệt.
          </InfoTip>
          <span>
            Quản lý tại{" "}
            <Link href="/quan-ly/tai-khoan" className="link">
              Tài khoản nhận tiền
            </Link>
            .
          </span>
        </div>
      }
    >
      {bound ? (
        <div className="space-y-4">
          <AccountRow account={bound} aside={<AccountStatusBadge status={bound.verification_status} />} />
          {boundUnusable && (
            <Callout tone="warning">
              Tài khoản đang gắn tạm không dùng được: {boundUnusable} Chiến dịch không nhận được tiền qua tài khoản này.
            </Callout>
          )}
          <BoundAccountVietQrPreviewCard
            account={bound}
            activeTingeeLink={boundTingeeLink?.status === "active" ? boundTingeeLink : null}
          />
          {releasable ? (
            <ActionForm
              action={releaseAccount.bind(null, bound.id)}
              confirm={
                isBindableStatus(status)
                  ? "Nhả tài khoản này khỏi chiến dịch? Chiến dịch sẽ không có tài khoản nhận cho đến khi bạn gắn tài khoản khác."
                  : "Nhả tài khoản khỏi chiến dịch đã kết thúc để dùng cho chiến dịch khác? Hệ thống chỉ cho nhả khi phần tiền của chiến dịch đã xong hẳn."
              }
            >
              <SubmitButton className={buttonClass({ variant: "secondary" })}>Nhả tài khoản</SubmitButton>
            </ActionForm>
          ) : (
            <p className="text-sm text-muted">
              <ContactText
                text={
                  boundHasTransactions && isEditableStatus(status)
                    ? canSwap
                      ? "Tài khoản đã nhận giao dịch nên là lịch sử tiền của chiến dịch và không nhả sớm được; nếu nó không dùng được nữa, hãy đề nghị đổi tài khoản bên dưới."
                      : `Tài khoản đã nhận giao dịch nên là lịch sử tiền của chiến dịch và không nhả sớm được; nếu nó không dùng được nữa, hãy liên hệ đội ngũ Give ${VIA_CONTACT_EMAIL}.`
                    : "Khi chiến dịch đang chờ duyệt, đã duyệt hoặc đang chạy, tài khoản không nhả được; tài khoản được nhả khi chiến dịch đã xong hẳn phần tiền."
                }
              />
            </p>
          )}
          {showSwapBlock && (
            <AccountSwapBlock
              campaignId={campaignId}
              type={type}
              status={status}
              canRequest={canSwap}
              choices={choices}
              swaps={swaps}
            />
          )}
        </div>
      ) : !canPickAccount(status, bound) ? (
        <p className="text-muted">Chiến dịch chưa gắn tài khoản nhận tiền.</p>
      ) : choices.length === 0 ? (
        <EmptyState
          title="Bạn chưa có tài khoản nhận tiền nào."
          action={<ButtonLink href="/quan-ly/tai-khoan">Khai báo tài khoản</ButtonLink>}
        >
          Khai báo tài khoản rồi chuyển khoản xác minh; khi tài khoản đã được xác minh, quay lại đây để gắn.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {choices.map(({ account, blockedReason }) => (
            <li key={account.id} className="space-y-2 p-4">
              <AccountRow
                account={account}
                aside={
                  blockedReason ? (
                    <AccountStatusBadge status={account.verification_status} />
                  ) : (
                    <ActionForm action={bindAccount.bind(null, account.id)} confirm={BIND_CONFIRM}>
                      <input type="hidden" name="campaign_id" value={campaignId} />
                      <SubmitButton className={buttonClass({ variant: "secondary" })}>Gắn vào chiến dịch</SubmitButton>
                    </ActionForm>
                  )
                }
              />
              {blockedReason && <p className="text-warning sm:pl-13">{blockedReason}</p>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/**
 * The organizer's request to replace the bound account of a campaign (give or
 * back) that may hold money or still has backer payments due (DOS/Give#55,
 * #92): finance approves, and the old binding ends and the new one starts at
 * the same instant.
 */
function AccountSwapBlock({
  campaignId,
  type,
  status,
  canRequest,
  choices,
  swaps,
}: {
  campaignId: string
  type: CampaignType
  status: CampaignStatus
  canRequest: boolean
  choices: AccountChoice[]
  swaps: AccountSwapRequest[]
}) {
  const pending = pendingSwap(swaps)
  const last = lastDecidedSwap(swaps)
  const usable = choices.filter((c) => !c.blockedReason).map((c) => c.account)
  const requested = pending ? choices.find((c) => c.account.id === pending.new_receiving_account_id)?.account : null

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="text-h3">Đổi tài khoản nhận</h3>
        <InfoTip
          id="account_swap_rules_tip"
          variant="help"
          label="Giải thích quy trình và quy định sao kê khi đổi tài khoản nhận tiền"
        >
          Nếu tài khoản đang gắn không dùng được nữa (ngân hàng đóng tài khoản, tài khoản bị khóa khi kiểm tra gian lận,
          tên chủ tài khoản không còn trùng tên pháp lý), bạn có thể đề nghị đổi sang một tài khoản khác đã xác minh,
          đứng tên bạn. Bộ phận tài chính của Give xem xét; khi được duyệt, tài khoản cũ ngừng nhận cho chiến dịch và bị
          khóa, tài khoản mới nhận tiền từ lúc đó. Tiền đã vào tài khoản cũ trước lúc đổi vẫn thuộc chiến dịch và vẫn có
          trong sao kê. Tiền chuyển ra khỏi tài khoản cũ sau lúc đổi (kể cả khi bạn chuyển số dư sang tài khoản mới) vẫn
          ghi vào sao kê là khoản chi của chiến dịch, và bạn cần giải trình như mọi khoản chi. Trang chiến dịch công
          khai ngày đổi tài khoản.
          {type === "back" && status === "succeeded"
            ? " Với dự án có quà tặng đã đạt mục tiêu, người ủng hộ đang chờ thanh toán cam kết sẽ nhận thông báo kèm thông tin tài khoản mới, và trang thanh toán cùng mã VietQR cập nhật ngay theo tài khoản mới."
            : ""}
        </InfoTip>
      </div>
      <p className="max-w-[68ch] text-sm text-muted">
        Đề nghị bộ phận tài chính duyệt đổi sang tài khoản đã xác minh khác khi tài khoản hiện tại bị đóng hoặc khóa.
      </p>
      {last && last.status === "rejected" && !pending && (
        <Callout tone="warning" className="break-words">
          Yêu cầu gần nhất bị từ chối lúc {formatDateTime(last.decided_at)}
          {last.decision_note ? `: ${last.decision_note}` : "."}
        </Callout>
      )}
      {last && last.status === "approved" && !pending && (
        <Callout tone="success" className="break-words">
          Lần đổi tài khoản gần nhất được duyệt lúc {formatDateTime(last.decided_at)}
          {last.decision_note ? `: ${last.decision_note}` : "."}
        </Callout>
      )}
      {pending ? (
        <Callout tone="info">
          <div className="space-y-2">
            <p className="break-words">
              Đang chờ bộ phận tài chính duyệt yêu cầu gửi lúc {formatDateTime(pending.created_at)}: đổi sang{" "}
              {requested ? `${bankLabel(requested.bank_bin)} · ${requested.account_number}` : "tài khoản bạn đã chọn"}.
              Trong lúc chờ, chiến dịch vẫn dùng tài khoản đang gắn.
            </p>
            <p className="break-words whitespace-pre-line">Lý do: {pending.reason}</p>
            <ActionForm
              action={cancelAccountSwap.bind(null, pending.id, campaignId)}
              confirm="Rút yêu cầu đổi tài khoản này?"
            >
              <SubmitButton className={buttonClass({ variant: "secondary" })}>Rút yêu cầu</SubmitButton>
            </ActionForm>
          </div>
        </Callout>
      ) : !canRequest ? null : usable.length === 0 ? (
        <p className="text-muted">
          Bạn chưa có tài khoản nào khác dùng được (đã xác minh, chưa gắn với chiến dịch nào). Khai báo và xác minh tài
          khoản mới tại trang{" "}
          <Link href="/quan-ly/tai-khoan" className="link">
            Tài khoản nhận tiền
          </Link>
          , rồi quay lại đây.
        </p>
      ) : (
        <ActionForm
          action={requestAccountSwap.bind(null, campaignId)}
          confirm="Gửi yêu cầu đổi tài khoản nhận cho bộ phận tài chính?"
          className="max-w-160 space-y-6"
        >
          <div>
            <label htmlFor="swap_account" className="label">
              Tài khoản mới
            </label>
            <select id="swap_account" name="account_id" className="field" required>
              {usable.map((account) => (
                <option key={account.id} value={account.id}>
                  {bankLabel(account.bank_bin)} · {account.account_number} · {account.account_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="swap_reason" className="label">
              Vì sao tài khoản đang gắn không dùng được nữa
            </label>
            <textarea
              id="swap_reason"
              name="reason"
              className="field"
              rows={3}
              required
              maxLength={SWAP_REASON_MAX}
              placeholder="Ví dụ: ngân hàng đã đóng tài khoản ngày 01/11 sau khi kiểm tra. Bộ phận tài chính có thể liên hệ bạn để đối chiếu."
            />
          </div>
          <SubmitButton className={buttonClass()}>Gửi yêu cầu đổi tài khoản</SubmitButton>
        </ActionForm>
      )}
    </div>
  )
}

function MilestoneFields({ prefix, milestone }: { prefix: string; milestone: Milestone | null }) {
  const unlockHintId = `${prefix}_unlock_note_hint`
  const fieldKey = milestone
    ? `${milestone.title}:${milestone.target_amount}:${milestone.description ?? ""}:${milestone.unlock_note ?? ""}`
    : "new"
  return (
    <div key={fieldKey} className="space-y-6">
      <div className="grid gap-6 sm:grid-cols-2 [&>*]:min-w-0">
        <Field htmlFor={`${prefix}_title`} label="Tên mốc">
          <PublicPiiGuardedInput
            id={`${prefix}_title`}
            name="title"
            warningId={`${prefix}_title_pii_warning`}
            surfaceLabel="tên mốc công khai trên trang chiến dịch"
            className="field"
            required
            minLength={2}
            maxLength={120}
            defaultValue={milestone?.title ?? ""}
          />
        </Field>
        <Field htmlFor={`${prefix}_target`} label="Số tiền (₫)">
          <input
            id={`${prefix}_target`}
            name="target_amount"
            className="field tabular-nums"
            inputMode="numeric"
            required
            defaultValue={milestone ? String(milestone.target_amount) : ""}
          />
        </Field>
      </div>
      <Field htmlFor={`${prefix}_description`} label="Mô tả (không bắt buộc)">
        <PublicPiiGuardedInput
          id={`${prefix}_description`}
          name="description"
          warningId={`${prefix}_description_pii_warning`}
          surfaceLabel="mô tả mốc công khai trên trang chiến dịch"
          className="field"
          maxLength={2000}
          defaultValue={milestone?.description ?? ""}
        />
      </Field>
      <Field
        htmlFor={`${prefix}_unlock_note`}
        label="Ghi chú khi đạt mốc (không bắt buộc)"
        hintId={unlockHintId}
        hint="Tối đa 500 ký tự, hiện công khai trên trang chiến dịch khi đạt mốc này."
      >
        <PublicPiiGuardedTextarea
          id={`${prefix}_unlock_note`}
          name="unlock_note"
          warningId={`${prefix}_unlock_note_pii_warning`}
          surfaceLabel="ghi chú đạt mốc công khai trên trang chiến dịch"
          className="field"
          rows={2}
          maxLength={500}
          aria-describedby={unlockHintId}
          defaultValue={milestone?.unlock_note ?? ""}
        />
      </Field>
    </div>
  )
}

function UpdateFields({
  prefix,
  update,
  campaignType,
  bodyHint,
}: {
  prefix: string
  update: CampaignUpdate | null
  campaignType: CampaignType
  bodyHint?: string
}) {
  const resolvedHint = bodyHint ?? "Hỗ trợ Markdown (tiêu đề, danh sách, liên kết)."
  const bodyHintId = `${prefix}_body_hint`
  const visibility = update?.visibility ?? "public"
  const fieldKey = update ? `${update.title}:${update.body}:${update.visibility}` : "new"
  return (
    <div key={fieldKey} className="space-y-6">
      <Field htmlFor={`${prefix}_title`} label="Tiêu đề">
        <input
          id={`${prefix}_title`}
          name="title"
          className="field"
          required
          minLength={2}
          maxLength={200}
          defaultValue={update?.title ?? ""}
        />
      </Field>
      <fieldset className="space-y-2">
        <legend className="label">Phạm vi hiển thị</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-h-11 min-w-0 cursor-pointer items-start gap-3 rounded-md bg-surface p-3 text-sm transition-colors has-[:checked]:bg-primary-soft">
            <input
              type="radio"
              name="visibility"
              value="public"
              defaultChecked={visibility === "public"}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0 space-y-1">
              <span className="block font-semibold text-fg">Công khai</span>
              <span className="block text-muted">
                Mọi người đều đọc được trên trang chiến dịch; người đang theo dõi nhận thông báo trong ứng dụng.
              </span>
            </span>
          </label>
          <label className="flex min-h-11 min-w-0 cursor-pointer items-start gap-3 rounded-md bg-surface p-3 text-sm transition-colors has-[:checked]:bg-primary-soft">
            <input
              type="radio"
              name="visibility"
              value="backers"
              defaultChecked={visibility === "backers"}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0 space-y-1">
              <span className="block font-semibold text-fg">Chỉ dành cho người ủng hộ</span>
              <span className="block text-muted">
                Chỉ người đã ủng hộ hợp lệ, người tổ chức và đồng tổ chức đọc được nội dung; thông báo trong ứng dụng
                chỉ gửi tới người ủng hộ hợp lệ (không kèm nội dung bài viết).
              </span>
            </span>
          </label>
        </div>
      </fieldset>
      <MarkdownEditorField
        id={`${prefix}_body`}
        name="body"
        label="Nội dung"
        defaultValue={update?.body ?? ""}
        rows={5}
        required
        maxLength={50000}
        hintId={bodyHintId}
        hint={resolvedHint}
      />
      <UpdateQuickAssist
        prefix={prefix}
        campaignType={campaignType}
        showTemplates={update === null}
        initialTitle={update?.title ?? ""}
        initialBody={update?.body ?? ""}
      />
    </div>
  )
}

function StatusNotice({
  status,
  reviewNote,
  accountBlock,
  ended,
  paymentsStopped,
  isEditor = false,
}: {
  status: CampaignStatus
  reviewNote: string | null
  /** Why the campaign has no usable receiving account (an approved one does not open), or null. */
  accountBlock: "no_account" | "unusable" | null
  ended: boolean
  paymentsStopped?: boolean
  isEditor?: boolean
}) {
  const blockedApproval = !accountBlock
    ? null
    : ended
      ? "Đã duyệt, nhưng chiến dịch đã quá ngày kết thúc mà chưa mở được vì không có tài khoản nhận tiền dùng được. Kiểm duyệt viên có thể yêu cầu chỉnh sửa để bạn sửa ngày (và đổi tài khoản nếu được), hoặc bạn có thể hủy chiến dịch."
      : accountBlock === "no_account"
        ? `Đã duyệt, nhưng chiến dịch chưa mở được vì chưa gắn tài khoản nhận tiền. Gắn một tài khoản đã xác minh ở mục Tài khoản nhận tiền bên dưới; chiến dịch tự mở khi tới ngày bắt đầu. Nếu không gắn được, hãy liên hệ đội ngũ Give ${VIA_CONTACT_EMAIL}.`
        : `Đã duyệt, nhưng chiến dịch chưa mở được vì tài khoản nhận tiền đang gắn không dùng được. Chiến dịch tự mở nếu tài khoản dùng được trở lại; nếu không, kiểm duyệt viên có thể yêu cầu chỉnh sửa để bạn đổi tài khoản. Cần hỗ trợ, hãy liên hệ đội ngũ Give ${VIA_CONTACT_EMAIL}.`
  const notices: Record<CampaignStatus, { tone: CalloutTone; text: string }> = {
    draft: {
      tone: "neutral",
      text: isEditor
        ? "Bản nháp: chỉ người tổ chức và đội ngũ thấy. Hoàn thiện nội dung rồi báo người tổ chức chính gửi duyệt."
        : "Bản nháp: chỉ bạn thấy. Hoàn thiện nội dung rồi gửi duyệt.",
    },
    in_review: { tone: "warning", text: "Đang chờ kiểm duyệt. Nội dung tạm khóa." },
    changes_requested: {
      tone: "warning",
      text: isEditor
        ? `Kiểm duyệt viên yêu cầu chỉnh sửa${reviewNote ? `: ${reviewNote}` : "."} Sửa xong thì báo người tổ chức chính gửi duyệt lại.`
        : `Kiểm duyệt viên yêu cầu chỉnh sửa${reviewNote ? `: ${reviewNote}` : "."} Sửa xong thì gửi duyệt lại.`,
    },
    approved: blockedApproval
      ? { tone: "warning", text: blockedApproval }
      : { tone: "info", text: "Đã duyệt. Chiến dịch tự mở khi tới ngày bắt đầu." },
    live: { tone: "success", text: "Chiến dịch đang công khai." },
    settling: {
      tone: "info",
      text: "Dự án đã hết thời gian nhận cam kết và đang tất toán kết quả.",
    },
    succeeded: {
      tone: "success",
      text: isEditor
        ? "Dự án đã gây quỹ thành công. Bạn vẫn đăng cập nhật cho người ủng hộ được."
        : paymentsStopped
          ? "Dự án đã gây quỹ thành công. Bạn vẫn đăng cập nhật, giải trình chi và cập nhật giao quà cho người đã thanh toán được."
          : "Dự án đã gây quỹ thành công. Người ủng hộ đang thanh toán cam kết; bạn vẫn đăng cập nhật, giải trình chi và cập nhật giao quà được.",
    },
    failed: {
      tone: "neutral",
      text: "Dự án đã kết thúc mà chưa đạt mục tiêu. Các cam kết đã được hủy; người ủng hộ không phải thanh toán.",
    },
    closed: {
      tone: "neutral",
      text: isEditor
        ? "Chiến dịch đã kết thúc nhận ủng hộ. Bạn vẫn đăng cập nhật cho người ủng hộ được."
        : "Chiến dịch đã kết thúc nhận ủng hộ. Sao kê vẫn công khai; bạn vẫn đăng cập nhật và giải trình chi được.",
    },
    suspended: {
      tone: "danger",
      text: `Chiến dịch đang tạm dừng${reviewNote ? `: ${reviewNote}` : "."}`,
    },
    cancelled: { tone: "neutral", text: "Chiến dịch đã hủy." },
  }
  const notice = notices[status]
  if (!notice) return null
  return (
    <Callout tone={notice.tone} className="break-words">
      <ContactText text={notice.text} />
    </Callout>
  )
}
