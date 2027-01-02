import clsx from "clsx"
import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache, Suspense, ViewTransition, type ReactNode } from "react"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { CampaignCalendarReminderButton } from "@/components/campaign/CampaignCalendarReminderButton"
import { CampaignDisclosure } from "@/components/campaign/CampaignDisclosure"
import { CampaignEmailAlertBox } from "@/components/campaign/CampaignEmailAlertBox"
import { CampaignGallery } from "@/components/campaign/CampaignGallery"
import { CampaignMomentumStrip } from "@/components/campaign/CampaignMomentumStrip"
import { CampaignPrelaunchVipPanel } from "@/components/campaign/CampaignPrelaunchVipPanel"
import { CampaignShareSheet, CampaignShareSheetTrigger } from "@/components/campaign/CampaignShareSheet"
import { CampaignVideo, isValidYoutubeId } from "@/components/campaign/CampaignVideo"
import { CampaignViewBeacon } from "@/components/campaign/CampaignViewBeacon"
import { DonateSheet, DonateSheetTrigger, MONTHLY_PLAIN_COPY } from "@/components/campaign/DonateSheet"
import { MilestoneList } from "@/components/campaign/MilestoneList"
import { ProductionTimelineCard } from "@/components/campaign/ProductionTimelineCard"
import { RewardTierComparisonMatrix } from "@/components/campaign/RewardTierComparisonMatrix"
import { SponsorMatchCard } from "@/components/campaign/SponsorMatchCard"
import { StickyAside } from "@/components/campaign/StickyAside"
import { StoryWithToc } from "@/components/campaign/StoryWithToc"
import { TransparentProductionTrustBlock } from "@/components/campaign/TransparentProductionTrustBlock"
import { campaignCoverTransitionName } from "@/components/CampaignCard"
import { FollowButton } from "@/components/FollowButton"
import { ProgressBar } from "@/components/ProgressBar"
import { RewardTiers } from "@/components/RewardTiers"
import { StretchGoalProgressCard } from "@/components/StretchGoalProgressCard"
import { Badge } from "@/components/ui/Badge"
import { Button, ButtonLink, buttonClass } from "@/components/ui/Button"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { EmptyState } from "@/components/ui/EmptyState"
import { CheckIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { Money } from "@/components/ui/Money"
import { Skeleton } from "@/components/ui/Skeleton"
import {
  ambassadorLinkPath,
  campaignPledgeHref,
  canCreateAmbassadorLink,
  getMyCampaignAmbassador,
  getPublicAmbassadorRef,
  sanitizeAmbassadorRef,
  type MyCampaignAmbassador,
  type PublicAmbassadorRef,
} from "@/lib/ambassadors"
import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import { resolveCampaignCalendarEvent } from "@/lib/campaign-calendar-ics"
import { parseCommentsPage, parseShowHiddenComments } from "@/lib/campaign-comments"
import { canSubscribeCampaignEmail } from "@/lib/campaign-email-alerts"
import { listCampaignGallery, type CampaignGalleryPhoto } from "@/lib/campaign-gallery"
import {
  discoveryHref,
  getCampaignBySlug,
  getPublicOrganizer,
  isPublicCampaignVisible,
  isPublicStatus,
  listMilestones,
  VERIFICATION_LABELS,
  type Db,
  type PublicCampaign,
} from "@/lib/campaigns"
import { MAX_DONATION } from "@/lib/contributions"
import { privateCoverUrl, publicCoverUrl } from "@/lib/cover-urls"
import { parseShowHiddenWishes, parseWishesPage } from "@/lib/donor-wishes"
import { getCampaignFollowerCount, isFollowingCampaign } from "@/lib/follows"
import { daysLeft, formatDate, formatVnd, progressPercent } from "@/lib/format"
import { buildCampaignJsonLd, safeJsonLd } from "@/lib/jsonld"
import { isNavigableOrganizerHandle, organizerProfileHref } from "@/lib/organizer-handle"
import { buildCampaignCsrProposalHref } from "@/lib/organizer-launch-kit"
import { acceptsPledges, isSoldOut, isTierExpired } from "@/lib/pledges"
import { parsePreviewQueryParam, shouldShowRelatedCampaigns } from "@/lib/related-campaigns"
import { listCampaignTiers, previewTiers } from "@/lib/reward-tiers"
import { SLUG_PATTERN } from "@/lib/slug"
import { formatSponsorMatchRatio, isSponsorMatchOpen, type PublicCampaignSponsorMatch } from "@/lib/sponsor-matching"
import { fetchPublicCampaignSponsorMatchesStrict } from "@/lib/sponsor-matching.server"
import { getMoneyTotals, raisedAmount } from "@/lib/statement"
import { dbAs, dbService } from "@/lib/supabase"
import { canEditImpactReport } from "@/lib/transparency"
import { isTingeeConfigured } from "@/server/channels/tingee/config"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"
import { acceptsDonations, paymentAccount } from "@/server/contributions"
import { listPublicTiers, organizesCampaign } from "@/server/pledges"
import { buildServerPosterData } from "@/server/viral-sharing"

import { saveMyCampaignAmbassador } from "./ambassador-actions"
import {
  CampaignCommentsSection,
  CampaignCommunityExtrasSection,
  CampaignFaqSection,
  CampaignImpactReportSection,
  CampaignMilestonesRollupSection,
  CampaignRecentSupportersSection,
  CampaignRelatedSection,
  CampaignStatementPreviewSection,
  CampaignTabNavSection,
  CampaignTabNavSkeleton,
  CampaignTransparencySection,
  CampaignUpdatesSection,
  CampaignWishesSection,
  CommentsSectionSkeleton,
  CommunityExtrasSkeleton,
  createCampaignSecondaryLoaders,
  FaqSectionSkeleton,
  MilestonesSkeleton,
  RecentSupportersSkeleton,
  RelatedCampaignsSkeleton,
  StatementPreviewSkeleton,
  TransparencySummarySkeleton,
  UpdatesSectionSkeleton,
  WishesWallSkeleton,
} from "./CampaignBelowFoldSections"
import { DonateForm, parseDonateAmountParam } from "./DonateForm"
import { subscribeCampaignEmailAlert } from "./email-alert-actions"
import { toggleCampaignFollow } from "./follow-actions"
import { MonthlyForm } from "./MonthlyForm"
import { ReportCampaign } from "./ReportCampaign"

/**
 * Public campaigns (including opted-in future pre-launch teasers) load as an
 * anonymous visitor. If that finds nothing and someone is signed in, retry as
 * them: the organizer and staff may preview a campaign that is not public yet
 * (RLS decides).
 */
const loadCampaign = cache(
  async (slug: string): Promise<{ campaign: PublicCampaign; db: Db; preview: boolean } | null> => {
    if (!SLUG_PATTERN.test(slug) || slug.length > 80) return null
    const anon = dbAs()
    const published = await getCampaignBySlug(anon, slug)
    if (published && isPublicCampaignVisible(published)) return { campaign: published, db: anon, preview: false }

    const session = await getSession()
    if (!session) return null
    const db = dbAs(session.accessToken)
    const own = await getCampaignBySlug(db, slug).catch(() => null)
    return own ? { campaign: own, db, preview: !isPublicCampaignVisible(own) } : null
  }
)

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const loaded = await loadCampaign((await params).slug)
  if (!loaded) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }
  const { campaign, preview } = loaded
  const description = campaign.summary || undefined
  const unindexed = preview || campaign.status === "suspended"
  if (unindexed) {
    return {
      title: campaign.title,
      ...(description ? { description } : {}),
      robots: { index: false, follow: false },
    }
  }
  const canonicalPath = `/chien-dich/${encodeURIComponent(campaign.slug)}`
  const ogImageUrl = `${canonicalPath}/opengraph-image`
  return {
    title: campaign.title,
    ...(description ? { description } : {}),
    alternates: { canonical: canonicalPath },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: campaign.title,
      ...(description ? { description } : {}),
      url: canonicalPath,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: campaign.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: campaign.title,
      ...(description ? { description } : {}),
      images: [ogImageUrl],
    },
  }
}

interface PublicMonthly {
  allow_monthly: boolean
  monthly_supporters: number
}

/**
 * Whether a public give campaign takes monthly plans and how many donors
 * have an active one (give.public_campaign_monthly, DOS/Give#276). Pledged
 * monthly amounts are intentions, never summed or shown.
 */
async function publicMonthly(db: Db, campaignId: string): Promise<PublicMonthly | null> {
  const { data, error } = await db
    .from("public_campaign_monthly")
    .select("allow_monthly, monthly_supporters")
    .eq("campaign_id", campaignId)
    .maybeSingle()
  if (error) throw error
  const row = data as { allow_monthly: boolean | null; monthly_supporters: number | string | null } | null
  return row
    ? { allow_monthly: row.allow_monthly === true, monthly_supporters: Number(row.monthly_supporters) || 0 }
    : null
}

/** "Từ thiện" for give, "Dự án sáng tạo" for back, as discovery names them. */
const TYPE_NAMES = { give: "Từ thiện", back: "Dự án sáng tạo" } as const

interface BreadcrumbCrumb {
  name: string
  href?: string
}

function buildBreadcrumbJsonLd(campaign: PublicCampaign, origin: string | undefined) {
  const toUrl = (path: string) => (origin ? new URL(path, origin).toString() : path)
  const crumbs: BreadcrumbCrumb[] = [
    { name: "Trang chủ", href: "/" },
    { name: "Khám phá", href: "/chien-dich" },
    { name: TYPE_NAMES[campaign.type], href: discoveryHref({ type: campaign.type }) },
    ...(campaign.category
      ? [
          {
            name: campaign.category.name,
            href: discoveryHref({ type: campaign.type, category: campaign.category.slug }),
          },
        ]
      : []),
    { name: campaign.title },
  ]
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      ...(crumb.href ? { item: toUrl(crumb.href) } : {}),
    })),
  }
}

interface YoutubeMediaRow {
  id: string
  youtube_id: string | null
  alt: string | null
  sort_order: number
}

async function listYoutubeMedia(db: Db, campaignId: string): Promise<YoutubeMediaRow[]> {
  const { data, error } = await db
    .from("campaign_media")
    .select("id, youtube_id, alt, sort_order")
    .eq("campaign_id", campaignId)
    .eq("kind", "youtube")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(1)
  if (error) throw error
  return (data ?? []) as YoutubeMediaRow[]
}

/**
 * The campaign page (DESIGN.md 8): breadcrumb, H1 and the organizer line,
 * then an 8/4 grid from 1024px: cover, tabs, story, statement and updates in
 * the main column; the funding box and either recent supporters (give) or
 * the reward tiers (back) in the sticky sidebar. Below 1024px the funding
 * box follows the title, and a bar at the bottom of the screen keeps the
 * main action in reach.
 */
export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const loaded = await loadCampaign((await params).slug)
  if (!loaded) notFound()
  const { campaign, db, preview } = loaded
  const queryParams = searchParams ? await searchParams : {}
  const commentsPage = parseCommentsPage(queryParams)
  const requestedShowHidden = parseShowHiddenComments(queryParams)
  const wishesPage = parseWishesPage(queryParams)
  const requestedShowHiddenWishes = parseShowHiddenWishes(queryParams)

  const isGive = campaign.type === "give"
  const halted = campaign.status === "suspended" || campaign.status === "cancelled"
  const isPublicLiveOrEnded = !preview && isPublicStatus(campaign.status)
  const publicPrelaunch = !preview && !isPublicLiveOrEnded
  const preLaunch = (preview && !halted) || publicPrelaunch
  const now = new Date()
  const emailAlertEligible = canSubscribeCampaignEmail(campaign, preview, now)
  const donationsOpen = isPublicLiveOrEnded && acceptsDonations(campaign)
  const pledgesOpen = isPublicLiveOrEnded && acceptsPledges(campaign)
  const rawAmbassadorRef = sanitizeAmbassadorRef(queryParams.ref)
  const ambassadorLinkEligible = canCreateAmbassadorLink(campaign, preview)
  const previewParam = parsePreviewQueryParam(queryParams)
  const relatedCampaignsEligible = shouldShowRelatedCampaigns(campaign, preview || previewParam)
  const sessionPromise = getSession()
  // Public views only: a preview or pre-launch teaser has no public money totals yet.
  const totalsPromise = !isPublicLiveOrEnded ? Promise.resolve(null) : getMoneyTotals(dbAs(), campaign.id)
  const ownCampaignPromise = !isPublicLiveOrEnded
    ? Promise.resolve(false)
    : sessionPromise.then((s) =>
        s ? organizesCampaign(dbAs(s.accessToken), campaign.id, s.user.id).catch(() => false) : false
      )
  const [
    milestones,
    youtubeMedia,
    galleryPhotos,
    organizer,
    account,
    session,
    ownCampaign,
    totals,
    tiers,
    monthly,
    followerCount,
    following,
    activeAmbassadorRef,
    myAmbassador,
    sponsorMatchesResult,
  ] = await Promise.all([
    listMilestones(db, campaign.id),
    listYoutubeMedia(db, campaign.id).catch(() => [] as YoutubeMediaRow[]),
    listCampaignGallery(db, campaign.id, campaign.cover_media_id).catch((error: unknown) => {
      console.error("campaign page: gallery lookup failed", error)
      return [] as CampaignGalleryPhoto[]
    }),
    preview
      ? Promise.resolve(null)
      : getPublicOrganizer(db, campaign.id).catch((error: unknown) => {
          console.error("campaign page: public organizer lookup failed", error)
          return null
        }),
    donationsOpen
      ? paymentAccount(dbService(), campaign.id).catch((error: unknown) => {
          // The page still renders, without the donate form.
          console.error("campaign page: payment account lookup failed", error)
          return null
        })
      : Promise.resolve(null),
    sessionPromise,
    // The organizer cannot back or report their own campaign (the database refuses both).
    ownCampaignPromise,
    // Public views only: a preview or pre-launch teaser has no public money totals yet.
    totalsPromise,
    // Reward tiers (DOS/Give#83): the public view (live/ended or pre-launch `back` read-only preview),
    // or the organizer's own active tiers in a preview. Pre-launch `give` campaigns never query tiers.
    isGive
      ? Promise.resolve([])
      : (preview ? listCampaignTiers(db, campaign.id).then(previewTiers) : listPublicTiers(dbAs(), campaign.id)).catch(
          (error: unknown) => {
            console.error("campaign page: reward tiers lookup failed", error)
            return []
          }
        ),
    // Monthly giving (DOS/Give#276): public live/ended give campaigns only. A failed read hides it.
    isGive && isPublicLiveOrEnded
      ? publicMonthly(dbAs(), campaign.id).catch((error: unknown) => {
          console.error("campaign page: monthly giving lookup failed", error)
          return null
        })
      : Promise.resolve(null),
    // Campaign follower count & viewer follow state (DOS/Give#315).
    preview ? Promise.resolve(0) : getCampaignFollowerCount(dbAs(), campaign.id).catch(() => 0),
    preview
      ? Promise.resolve(false)
      : sessionPromise.then((s) =>
          s ? isFollowingCampaign(dbAs(s.accessToken), s.user.id, campaign.id).catch(() => false) : false
        ),
    // Fail-open ?ref= ambassador display lookup (DOS/Give#319): public campaigns & pre-launch only.
    !preview && rawAmbassadorRef
      ? getPublicAmbassadorRef(dbAs(), campaign.id, rawAmbassadorRef).catch(() => null)
      : Promise.resolve<PublicAmbassadorRef | null>(null),
    // Signed-in user's own ambassador record & stats (DOS/Give#319): live & public pre-launch only, under user JWT.
    !ambassadorLinkEligible
      ? Promise.resolve<MyCampaignAmbassador | null>(null)
      : sessionPromise.then((s) =>
          s ? getMyCampaignAmbassador(dbAs(s.accessToken), campaign.id).catch(() => null) : null
        ),
    // Public corporate sponsor matching rounds (DOS/Give#490): public live/ended `give` campaigns only via anonymous db.
    // Keep lookup errors distinct (`null`) from empty (`[]`) so CSR bridge links fail closed on transient RPC errors.
    isGive && isPublicLiveOrEnded
      ? fetchPublicCampaignSponsorMatchesStrict(db, campaign.id).catch((error: unknown) => {
          const code =
            typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
              ? error.code
              : "UNKNOWN"
          console.error("sponsor-matching: list_public_campaign_sponsor_matches failed", { code })
          return null
        })
      : Promise.resolve([] as PublicCampaignSponsorMatch[]),
  ])
  const sponsorMatches = sponsorMatchesResult ?? []
  const pitchVideo =
    youtubeMedia.find((m): m is YoutubeMediaRow & { youtube_id: string } => isValidYoutubeId(m.youtube_id)) ?? null
  const canDonate = donationsOpen && account !== null
  const realtimeSummary = getPublicTingeeRealtimeSummary()
  const enabledRealtimeBins = new Set(realtimeSummary.enabledBanks.map((bank) => bank.bankBin))
  const accountBankBin = typeof account?.bank_bin === "string" ? account.bank_bin.trim() : ""
  const isRealtimeReconciled =
    Boolean(account?.tingee_link_mode) &&
    isTingeeConfigured() &&
    realtimeSummary.isRealtimeEnabled &&
    accountBankBin !== "" &&
    enabledRealtimeBins.has(accountBankBin)
  const paymentsStopped = Boolean(campaign.payments_stopped_at || totals?.payments_stopped_at)
  const calendarReminderEvent = resolveCampaignCalendarEvent(
    {
      slug: campaign.slug,
      title: campaign.title,
      type: campaign.type,
      status: campaign.status,
      startsAt: campaign.starts_at,
      endsAt: campaign.ends_at,
      prelaunchPublic: publicPrelaunch,
      paymentsStopped,
      preview,
    },
    now
  )
  const ownProject = pledgesOpen && ownCampaign
  const canPledge = pledgesOpen && !ownProject
  // create_donation_plan also needs an end date and the usable account canDonate checked.
  const monthlyOpen = canDonate && monthly?.allow_monthly === true && campaign.ends_at !== null
  const monthlySupporters = monthly?.monthly_supporters ?? 0
  const validAmbassadorRef = activeAmbassadorRef?.ref_code ?? null
  const returnPath = validAmbassadorRef
    ? ambassadorLinkPath(campaign.slug, validAmbassadorRef)
    : `/chien-dich/${campaign.slug}`
  const loginHref = `/auth/login?return_path=${encodeURIComponent(returnPath)}`
  const closedNote =
    campaign.status === "suspended"
      ? isGive
        ? "Chiến dịch đang tạm dừng nên không nhận ủng hộ."
        : "Dự án đang tạm dừng nên không nhận cam kết."
      : campaign.status === "cancelled"
        ? isGive
          ? "Chiến dịch đã hủy nên không nhận ủng hộ."
          : "Dự án đã hủy nên không nhận cam kết."
        : preLaunch
          ? `Give sắp mở nhận ${isGive ? "ủng hộ" : "cam kết"}. Tiền sẽ đi thẳng vào tài khoản nhận của chiến dịch.`
          : !isGive
            ? campaign.status === "live" && campaign.starts_at && new Date(campaign.starts_at) > new Date()
              ? "Dự án chưa tới ngày nhận cam kết."
              : "Dự án không còn nhận cam kết."
            : donationsOpen
              ? "Chiến dịch chưa sẵn sàng nhận chuyển khoản. Hãy quay lại sau."
              : "Chiến dịch không còn nhận ủng hộ."

  const raised = raisedAmount(totals, campaign.type)
  const percent = progressPercent(raised, campaign.goal_amount)
  const stretchGoalAmount =
    !isGive &&
    typeof campaign.stretch_goal_amount === "number" &&
    Number.isSafeInteger(campaign.stretch_goal_amount) &&
    campaign.stretch_goal_amount > campaign.goal_amount
      ? campaign.stretch_goal_amount
      : null
  const showStretchGoalCard =
    stretchGoalAmount !== null &&
    !halted &&
    campaign.status !== "failed" &&
    (preLaunch || pledgesOpen || raised >= stretchGoalAmount)
  const showStaticStretchGoal =
    stretchGoalAmount !== null && !showStretchGoalCard && !halted && campaign.status === "succeeded"
  const days = daysLeft(campaign.ends_at, now)
  const options = campaign.display_options
  const people = totals ? (isGive ? totals.supporters_count : totals.backers_count) : null
  const pledgePath = campaignPledgeHref(campaign.slug, { refCode: validAmbassadorRef })
  const ctaLabel = isGive ? "Ủng hộ" : "Ủng hộ dự án"
  const coverSrc = campaign.cover?.storage_path
    ? preview
      ? privateCoverUrl(campaign.cover.storage_path)
      : publicCoverUrl(campaign.cover.storage_path)
    : null
  const galleryItems = galleryPhotos.map((photo) => ({
    id: photo.id,
    src: preview ? privateCoverUrl(photo.storage_path) : publicCoverUrl(photo.storage_path),
    alt: photo.alt,
  }))

  const organizerInitial = organizer ? (Array.from(organizer.display_name.trim())[0]?.toUpperCase() ?? "") : ""
  const stats = [
    options.backers_count !== false && people !== null
      ? { value: String(people), label: isGive ? "người ủng hộ" : "người đồng hành" }
      : null,
    options.time_remaining !== false && days !== null
      ? { value: String(Math.max(0, days)), label: days > 0 ? "ngày còn lại" : "đã hết hạn" }
      : null,
    options.progress_bar !== false ? { value: `${percent}%`, label: "mục tiêu" } : null,
  ].filter((stat) => stat !== null)
  const origin = siteOrigin()
  const breadcrumbJsonLd = !preview && !halted ? buildBreadcrumbJsonLd(campaign, origin) : null
  const campaignJsonLd =
    !preview && !halted
      ? buildCampaignJsonLd({
          origin,
          slug: campaign.slug,
          title: campaign.title,
          summary: campaign.summary,
          imageUrl: campaign.cover?.storage_path ? publicCoverUrl(campaign.cover.storage_path) : null,
          organizer: organizer
            ? {
                displayName: organizer.display_name,
                kind: organizer.kind,
                handle: organizer.handle,
              }
            : null,
          campaignType: campaign.type,
          startsAt: campaign.starts_at,
          endsAt: campaign.ends_at,
          goalAmount: campaign.goal_amount,
          asset: campaign.asset,
          acceptsActions: !paymentsStopped && (canDonate || pledgesOpen),
        })
      : null
  const heroCoverTransitionName = !preview && !halted ? campaignCoverTransitionName(campaign.slug) : null
  const canHaveImpactReport = isPublicLiveOrEnded && canEditImpactReport(campaign.status)
  const posterData = isPublicLiveOrEnded
    ? buildServerPosterData({ campaign, totals, organizer, account, origin })
    : null
  const canQueryRelated =
    relatedCampaignsEligible && (!isPublicLiveOrEnded || (totals !== null && !totals.payments_stopped_at))
  const loaders = createCampaignSecondaryLoaders({
    campaign,
    db,
    preview,
    isPublicLiveOrEnded,
    accessToken: session?.accessToken,
    ownCampaign,
    commentsPage,
    requestedShowHidden,
    wishesPage,
    requestedShowHiddenWishes,
    canQueryRelated,
  })
  const activeSponsorMatch = sponsorMatches.find((match) => isSponsorMatchOpen(match, now)) ?? null
  const shareSheetCsrProposalHref =
    donationsOpen &&
    !campaign.payments_stopped_at &&
    !totals?.payments_stopped_at &&
    sponsorMatchesResult !== null &&
    activeSponsorMatch === null
      ? buildCampaignCsrProposalHref({
          title: campaign.title,
          goal_amount: campaign.goal_amount,
          starts_at: campaign.starts_at,
          ends_at: campaign.ends_at,
        })
      : null
  const shareSheetCampaignCaption =
    (canDonate || pledgesOpen) && !campaign.payments_stopped_at && !totals?.payments_stopped_at
      ? {
          title: campaign.title,
          slug: campaign.slug,
          campaignType: campaign.type,
          isDemo: false,
          goalVnd: campaign.goal_amount,
          raisedVnd: raised,
          showProgress: options.progress_bar !== false,
          origin,
        }
      : null
  const shareSheetGroupBuy =
    !isGive && pledgesOpen && !campaign.payments_stopped_at && !totals?.payments_stopped_at
      ? {
          title: campaign.title,
          slug: campaign.slug,
          campaignType: campaign.type,
          ambassadorRef: validAmbassadorRef,
          origin,
          earlyBirdAvailable: tiers.some((tier) => tier.is_early_bird && !isSoldOut(tier) && !isTierExpired(tier, now)),
        }
      : null
  const prefilledDonateAmount = canDonate
    ? parseDonateAmountParam(queryParams.amount, { minAmount: campaign.min_contribution, maxAmount: MAX_DONATION })
    : undefined
  const donateSponsorMatch = activeSponsorMatch
    ? {
        sponsorName: activeSponsorMatch.sponsor_name,
        ratioNum: activeSponsorMatch.ratio_num,
        ratioDen: activeSponsorMatch.ratio_den,
        matchCapVnd: activeSponsorMatch.match_cap_vnd,
        remainingCapVnd: activeSponsorMatch.remaining_cap_vnd,
      }
    : null
  const donateMilestones =
    canDonate && milestones.length > 0
      ? milestones.map((milestone) => ({
          id: milestone.id,
          title: milestone.title,
          target_amount: milestone.target_amount,
          sort_order: milestone.sort_order,
        }))
      : undefined
  const heroCoverMedia = (
    <div
      data-view-transition={heroCoverTransitionName ?? undefined}
      className="relative -mx-4 aspect-video overflow-hidden bg-surface sm:mx-0 sm:rounded-md"
    >
      {coverSrc ? (
        <Image
          src={coverSrc}
          unoptimized={preview}
          alt={campaign.cover?.alt ?? campaign.title}
          fill
          priority
          fetchPriority="high"
          sizes="(min-width: 1024px) 792px, 100vw"
          className="object-cover"
        />
      ) : (
        <CoverPlaceholder type={campaign.type} />
      )}
    </div>
  )

  return (
    <>
      <article>
        {isPublicLiveOrEnded && <CampaignViewBeacon campaignId={campaign.id} />}
        {breadcrumbJsonLd && (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
        )}
        {campaignJsonLd && (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(campaignJsonLd) }} />
        )}
        {preview && (
          <div className="bg-warning-soft py-3">
            <p className="container-page">
              {halted ? (
                <>
                  Chiến dịch đang ở trạng thái <StatusBadge status={campaign.status} /> và không hiển thị công khai.
                </>
              ) : (
                <>
                  Bản xem trước: chiến dịch đang ở trạng thái <StatusBadge status={campaign.status} /> và chưa công
                  khai.
                </>
              )}
            </p>
          </div>
        )}

        <div className="container-page pb-16 sm:pt-8 lg:pb-24">
          <nav aria-label="Đường dẫn" className="hidden text-sm text-muted sm:block">
            <ol className="flex flex-wrap items-center gap-2">
              <li>
                <Link href="/chien-dich" className="hover:text-fg hover:underline">
                  Khám phá
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li>
                <Link href={discoveryHref({ type: campaign.type })} className="hover:text-fg hover:underline">
                  {TYPE_NAMES[campaign.type]}
                </Link>
              </li>
              {campaign.category && (
                <>
                  <li aria-hidden>/</li>
                  <li>
                    <Link
                      href={discoveryHref({ type: campaign.type, category: campaign.category.slug })}
                      className="hover:text-fg hover:underline"
                    >
                      {campaign.category.name}
                    </Link>
                  </li>
                </>
              )}
            </ol>
          </nav>

          {/* Phones stack the parts in reading order; from 1024px they sit on the 8/4 grid. */}
          <div className="flex flex-col gap-6 sm:mt-4 lg:grid lg:grid-cols-12 lg:grid-rows-[auto_auto_auto_1fr] lg:gap-x-6">
            <header className="min-w-0 max-lg:order-2 lg:col-span-8 lg:row-start-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <TypeBadge type={campaign.type} size="md" />
                {campaign.category && (
                  <Link
                    href={discoveryHref({ type: campaign.type, category: campaign.category.slug })}
                    className="inline-flex min-h-11 items-center text-sm text-muted hover:text-fg hover:underline sm:hidden"
                  >
                    {campaign.category.name}
                  </Link>
                )}
                {publicPrelaunch ? (
                  <Badge tone="info">Sắp ra mắt</Badge>
                ) : (
                  !preview && campaign.status !== "live" && <StatusBadge status={campaign.status} />
                )}
              </div>
              <h1 className="mt-3 text-h1-phone tracking-tight text-balance break-words sm:text-h1">
                {campaign.title}
              </h1>
              {(organizer || (isGive && campaign.beneficiary_name)) && (
                <div className="mt-4 flex items-start gap-3 text-sm">
                  {organizer && organizerInitial && (
                    <span
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded bg-surface font-bold text-muted"
                      aria-hidden
                    >
                      {organizerInitial}
                    </span>
                  )}
                  <div className="min-w-0">
                    {organizer && (
                      <>
                        <p className="flex items-center gap-2 font-semibold break-words">
                          {isNavigableOrganizerHandle(organizer.handle) ? (
                            <Link
                              href={organizerProfileHref(organizer.handle)}
                              className="min-w-0 rounded text-fg underline-offset-4 hover:text-primary hover:underline"
                            >
                              {organizer.display_name}
                            </Link>
                          ) : (
                            organizer.display_name
                          )}
                          {organizer.verification_status === "verified" && (
                            <CheckIcon
                              width={16}
                              height={16}
                              className="shrink-0 text-primary"
                              role="img"
                              aria-hidden={false}
                              aria-label="Đã xác minh"
                            />
                          )}
                        </p>
                        <p className="text-muted">
                          {organizer.kind === "organization" ? "Tổ chức gây quỹ" : "Người gây quỹ"}
                          {organizer.verification_status !== "verified"
                            ? ` · ${VERIFICATION_LABELS[organizer.verification_status]}`
                            : null}
                        </p>
                      </>
                    )}
                    {isGive && campaign.beneficiary_name && (
                      <p className="text-muted">
                        Người thụ hưởng: <span className="text-fg">{campaign.beneficiary_name}</span>
                        {campaign.beneficiary_relation && ` (${campaign.beneficiary_relation})`}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </header>

            <div className="max-lg:order-1 lg:col-span-8 lg:row-start-2">
              {heroCoverTransitionName ? (
                <ViewTransition name={heroCoverTransitionName} share="give-cover-morph" default="none">
                  {heroCoverMedia}
                </ViewTransition>
              ) : (
                heroCoverMedia
              )}
            </div>

            <StickyAside className="max-lg:contents lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-span-4 lg:row-start-1 lg:space-y-6 lg:self-start">
              <section
                aria-label={publicPrelaunch ? "Sắp ra mắt" : isGive ? "Ủng hộ chiến dịch" : "Ủng hộ dự án"}
                className="min-w-0 card p-4 max-lg:order-3 sm:p-6 lg:shadow-float"
              >
                {publicPrelaunch ? (
                  !isGive ? (
                    <CampaignPrelaunchVipPanel
                      slug={campaign.slug}
                      title={campaign.title}
                      status={campaign.status}
                      goalAmount={campaign.goal_amount}
                      startsAt={campaign.starts_at}
                      endsAt={campaign.ends_at}
                      nowMs={now.getTime()}
                      origin={origin}
                      showTimeRemaining={options.time_remaining !== false}
                      ambassadorDisplayName={activeAmbassadorRef?.display_name ?? null}
                      tiers={tiers}
                      showCalendarReminder={Boolean(calendarReminderEvent && calendarReminderEvent.kind === "launch")}
                      emailAlertAction={emailAlertEligible ? subscribeCampaignEmailAlert.bind(null, campaign.id) : null}
                      stretchGoalCard={
                        showStretchGoalCard ? (
                          <StretchGoalProgressCard
                            goalAmount={campaign.goal_amount}
                            stretchGoalAmount={stretchGoalAmount}
                            committedAmount={0}
                            className="mt-3"
                          />
                        ) : undefined
                      }
                      secondaryActions={
                        <>
                          <FollowButton
                            following={following}
                            count={followerCount}
                            signedIn={!!session}
                            loginHref={loginHref}
                            action={toggleCampaignFollow.bind(null, campaign.id, campaign.slug)}
                            followLabel="Nhận thông báo khi mở"
                            followingLabel="Đã đăng ký nhận thông báo"
                            countNoun="người đang chờ"
                            full
                          />
                          <CampaignShareSheet
                            slug={campaign.slug}
                            title={campaign.title}
                            path={`/chien-dich/${campaign.slug}`}
                            origin={origin}
                            ambassadorRef={validAmbassadorRef}
                            campaignCaption={null}
                            groupBuy={null}
                            showEmbed={true}
                            showBadge={false}
                            ambassador={
                              ambassadorLinkEligible
                                ? {
                                    eligible: true,
                                    signedIn: !!session,
                                    loginHref,
                                    defaultName: session?.user.name ?? "",
                                    initialAmbassador: myAmbassador,
                                    action: session
                                      ? saveMyCampaignAmbassador.bind(null, campaign.id, campaign.slug)
                                      : undefined,
                                  }
                                : undefined
                            }
                          />
                        </>
                      }
                    />
                  ) : (
                    <>
                      <Badge tone="info">Sắp ra mắt</Badge>
                      {activeAmbassadorRef && (
                        <p className="mt-3 rounded-md bg-primary-soft px-3 py-2 text-sm text-fg">
                          Bạn đang xem chiến dịch qua lời kêu gọi của{" "}
                          <span className="font-semibold">{activeAmbassadorRef.display_name}</span>.
                        </p>
                      )}
                      <p className="mt-3 text-sm text-muted">Mục tiêu gây quỹ</p>
                      <p className="mt-1">
                        <Money amount={campaign.goal_amount} size="xl" />
                      </p>
                      <CampaignMomentumStrip
                        status={campaign.status}
                        type={campaign.type}
                        raisedAmount={0}
                        goalAmount={campaign.goal_amount}
                        startsAt={campaign.starts_at}
                        endsAt={campaign.ends_at}
                        nowIso={now.toISOString()}
                        showProgress={false}
                        showTimeRemaining={options.time_remaining !== false}
                        isPrelaunch
                        className="mt-3"
                      />
                      {calendarReminderEvent && (
                        <CampaignCalendarReminderButton
                          slug={campaign.slug}
                          title={campaign.title}
                          type={campaign.type}
                          status={campaign.status}
                          kind={calendarReminderEvent.kind}
                          startsAt={campaign.starts_at}
                          endsAt={campaign.ends_at}
                          prelaunchPublic={publicPrelaunch}
                          paymentsStopped={paymentsStopped}
                          className="mt-2"
                        />
                      )}
                      {showStretchGoalCard && (
                        <StretchGoalProgressCard
                          goalAmount={campaign.goal_amount}
                          stretchGoalAmount={stretchGoalAmount}
                          committedAmount={0}
                          className="mt-3"
                        />
                      )}
                      <p className="mt-3 text-sm text-muted">
                        Chiến dịch đã được duyệt và sắp mở nhận ủng hộ. Đăng ký để nhận thông báo ngay khi mở.
                      </p>
                      <div className="mt-6 space-y-3">
                        <FollowButton
                          following={following}
                          count={followerCount}
                          signedIn={!!session}
                          loginHref={loginHref}
                          action={toggleCampaignFollow.bind(null, campaign.id, campaign.slug)}
                          followLabel="Nhận thông báo khi mở"
                          followingLabel="Đã đăng ký nhận thông báo"
                          countNoun="người đang chờ"
                          primary
                          full
                          size="lg"
                        />
                        <CampaignShareSheet
                          slug={campaign.slug}
                          title={campaign.title}
                          path={`/chien-dich/${campaign.slug}`}
                          origin={origin}
                          ambassadorRef={validAmbassadorRef}
                          campaignCaption={null}
                          groupBuy={null}
                          showEmbed={true}
                          showBadge={false}
                          ambassador={
                            ambassadorLinkEligible
                              ? {
                                  eligible: true,
                                  signedIn: !!session,
                                  loginHref,
                                  defaultName: session?.user.name ?? "",
                                  initialAmbassador: myAmbassador,
                                  action: session
                                    ? saveMyCampaignAmbassador.bind(null, campaign.id, campaign.slug)
                                    : undefined,
                                }
                              : undefined
                          }
                        />
                      </div>
                      {emailAlertEligible && (
                        <CampaignEmailAlertBox
                          variant="prelaunch"
                          action={subscribeCampaignEmailAlert.bind(null, campaign.id)}
                          startsAt={campaign.starts_at}
                          nowMs={now.getTime()}
                          campaignTitle={campaign.title}
                          campaignSlug={campaign.slug}
                          origin={origin}
                        />
                      )}
                    </>
                  )
                ) : (
                  <>
                    {!preview && activeAmbassadorRef && (
                      <p className="mb-4 rounded-md bg-primary-soft px-3 py-2 text-sm text-fg">
                        {canDonate || canPledge
                          ? "Bạn đang ủng hộ qua lời kêu gọi của "
                          : "Bạn đang xem chiến dịch qua lời kêu gọi của "}
                        <span className="font-semibold">{activeAmbassadorRef.display_name}</span>.
                      </p>
                    )}
                    <p>
                      <Money amount={raised} size="xl" />
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {isGive ? "Đã nhận" : "Đã cam kết"} trên mục tiêu{" "}
                      <span className="font-semibold text-fg tabular-nums">{formatVnd(campaign.goal_amount)}</span>
                    </p>
                    {options.progress_bar !== false && <ProgressBar percent={percent} className="mt-4" />}
                    {stats.length > 0 && (
                      <dl
                        className={clsx(
                          "mt-4 grid gap-4",
                          stats.length === 1
                            ? "grid-cols-[auto]"
                            : stats.length === 2
                              ? "grid-cols-[auto_auto] justify-between"
                              : "grid-cols-[auto_auto_auto] justify-between"
                        )}
                      >
                        {stats.map((stat) => (
                          <div key={stat.label} className="flex min-w-0 flex-col-reverse justify-end">
                            <dt className="text-sm text-muted">{stat.label}</dt>
                            <dd className="text-lg font-bold tabular-nums">{stat.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {options.backers_count !== false && monthlySupporters > 0 && (
                      <p className="mt-3 text-sm text-fg">
                        <span className="font-semibold tabular-nums">{monthlySupporters}</span> người ủng hộ hằng tháng
                      </p>
                    )}
                    <CampaignMomentumStrip
                      status={campaign.status}
                      type={campaign.type}
                      raisedAmount={raised}
                      goalAmount={campaign.goal_amount}
                      startsAt={campaign.starts_at}
                      endsAt={campaign.ends_at}
                      nowIso={now.toISOString()}
                      showProgress={options.progress_bar !== false && totals !== null}
                      showTimeRemaining={options.time_remaining !== false}
                      isPrelaunch={preLaunch}
                      paymentsStopped={paymentsStopped}
                      isAccepting={isGive ? canDonate : pledgesOpen}
                      className="mt-3"
                    />
                    {calendarReminderEvent && (
                      <CampaignCalendarReminderButton
                        slug={campaign.slug}
                        title={campaign.title}
                        type={campaign.type}
                        status={campaign.status}
                        kind={calendarReminderEvent.kind}
                        startsAt={campaign.starts_at}
                        endsAt={campaign.ends_at}
                        paymentsStopped={paymentsStopped}
                        className="mt-2"
                      />
                    )}
                    {showStretchGoalCard ? (
                      <StretchGoalProgressCard
                        goalAmount={campaign.goal_amount}
                        stretchGoalAmount={stretchGoalAmount}
                        committedAmount={raised}
                        className="mt-3"
                      />
                    ) : (
                      showStaticStretchGoal && (
                        <p className="mt-2 text-sm text-muted">
                          Mục tiêu mở rộng:{" "}
                          <span className="font-semibold text-fg tabular-nums">{formatVnd(stretchGoalAmount)}</span>
                        </p>
                      )
                    )}
                    {activeSponsorMatch && (
                      <a
                        href="#tai-tro-doi-ung"
                        data-sponsor-match-pill
                        className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded bg-primary-soft px-2.5 py-1.5 text-xs font-semibold text-primary hover:underline"
                      >
                        <SparkIcon width={14} height={14} className="shrink-0" />
                        <span className="truncate tabular-nums">
                          Đang có tài trợ đối ứng{" "}
                          {formatSponsorMatchRatio(activeSponsorMatch.ratio_num, activeSponsorMatch.ratio_den)} · còn{" "}
                          {formatVnd(activeSponsorMatch.remaining_cap_vnd)}
                        </span>
                      </a>
                    )}

                    <div className="mt-6 space-y-3">
                      {canDonate ? (
                        <DonateSheetTrigger href="#ung-ho" label={ctaLabel} size="lg" full />
                      ) : canPledge ? (
                        <>
                          <ButtonLink href={pledgePath} size="lg" full>
                            {ctaLabel}
                          </ButtonLink>
                          {!session && (
                            <p className="text-center text-sm text-muted">Cần đăng nhập để cam kết ủng hộ.</p>
                          )}
                        </>
                      ) : (
                        <>
                          <Button disabled size="lg" full>
                            {ctaLabel}
                          </Button>
                          <p className="text-center text-sm text-muted">
                            {ownProject ? "Đây là dự án của bạn nên bạn không cam kết ủng hộ được." : closedNote}
                          </p>
                        </>
                      )}
                      {isPublicLiveOrEnded && (
                        <div className="flex flex-wrap items-start gap-2">
                          <div className="min-w-[8.5rem] flex-1">
                            <CampaignShareSheet
                              slug={campaign.slug}
                              title={campaign.title}
                              path={`/chien-dich/${campaign.slug}`}
                              origin={origin}
                              campaignId={campaign.id}
                              ambassadorRef={validAmbassadorRef}
                              posterData={posterData}
                              campaignCaption={shareSheetCampaignCaption}
                              groupBuy={shareSheetGroupBuy}
                              showEmbed={true}
                              showBadge={
                                isPublicStatus(campaign.status) &&
                                (campaign.asset ?? "VND").trim().toUpperCase() === "VND"
                              }
                              csrProposalHref={shareSheetCsrProposalHref}
                              ambassador={
                                ambassadorLinkEligible
                                  ? {
                                      eligible: true,
                                      signedIn: !!session,
                                      loginHref,
                                      defaultName: session?.user.name ?? "",
                                      initialAmbassador: myAmbassador,
                                      action: session
                                        ? saveMyCampaignAmbassador.bind(null, campaign.id, campaign.slug)
                                        : undefined,
                                    }
                                  : undefined
                              }
                            />
                          </div>
                          <div className="min-w-[8.5rem] flex-1">
                            <FollowButton
                              following={following}
                              count={followerCount}
                              signedIn={!!session}
                              loginHref={loginHref}
                              action={toggleCampaignFollow.bind(null, campaign.id, campaign.slug)}
                              full
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                <div className="mt-4 flex gap-3 border-t border-border pt-4 text-sm">
                  <ShieldIcon className="mt-0.5 shrink-0 text-primary" />
                  <p>
                    <span className="font-semibold">
                      {isGive ? "Tiền vào thẳng tài khoản của chiến dịch" : "Chỉ chuyển tiền khi dự án đạt mục tiêu"}
                    </span>
                    <br />
                    <span className="text-muted">
                      {isGive
                        ? "Mỗi khoản ủng hộ chuyển thẳng vào tài khoản nhận của chiến dịch. Give không giữ tiền."
                        : `Bạn cam kết trước. Nếu dự án không đạt ${formatVnd(campaign.goal_amount)}${campaign.ends_at ? ` trước ${formatDate(campaign.ends_at)}` : ""}, không ai phải trả. Đạt mục tiêu thì bạn thanh toán trong vòng ${campaign.payment_window_days} ngày.`}
                    </span>
                  </p>
                </div>
              </section>

              {!publicPrelaunch && (
                <div className="min-w-0 space-y-6 max-lg:order-5">
                  {isGive ? (
                    isPublicLiveOrEnded && (
                      <Suspense fallback={<RecentSupportersSkeleton />}>
                        <CampaignRecentSupportersSection
                          slug={campaign.slug}
                          supportersCount={options.backers_count !== false ? (totals?.supporters_count ?? 0) : null}
                          loaders={loaders}
                        />
                      </Suspense>
                    )
                  ) : (
                    <>
                      <RewardTiers
                        tiers={tiers}
                        slug={campaign.slug}
                        open={canPledge}
                        ambassadorRef={validAmbassadorRef}
                        closedNote={
                          ownProject
                            ? "Đây là dự án của bạn nên bạn không chọn mức được."
                            : preLaunch
                              ? "Bản xem trước: người ủng hộ chọn được mức khi dự án mở gây quỹ."
                              : closedNote
                        }
                      />
                      {isPublicLiveOrEnded && totals && totals.paid_amount > 0 && (
                        <Suspense fallback={null}>
                          <CampaignRecentSupportersSection
                            slug={campaign.slug}
                            supportersCount={options.backers_count !== false ? totals.supporters_count : null}
                            loaders={loaders}
                          />
                        </Suspense>
                      )}
                    </>
                  )}
                  {emailAlertEligible && (
                    <CampaignEmailAlertBox
                      variant="live"
                      action={subscribeCampaignEmailAlert.bind(null, campaign.id)}
                    />
                  )}
                </div>
              )}
            </StickyAside>

            <div className="min-w-0 space-y-8 max-lg:order-4 lg:col-span-8 lg:row-start-3 lg:pt-2">
              {isPublicLiveOrEnded && (
                <Suspense fallback={<TransparencySummarySkeleton />}>
                  <CampaignTransparencySection
                    slug={campaign.slug}
                    loaders={loaders}
                    isRealtimeReconciled={isRealtimeReconciled}
                  />
                </Suspense>
              )}
              {sponsorMatches.length > 0 && (
                <SponsorMatchCard
                  matches={sponsorMatches}
                  campaignSlug={campaign.slug}
                  canDonate={canDonate}
                  ambassadorRef={validAmbassadorRef}
                  nowMs={now.getTime()}
                />
              )}
              <Suspense fallback={<CampaignTabNavSkeleton />}>
                <CampaignTabNavSection
                  slug={campaign.slug}
                  isGive={isGive}
                  isPublicLiveOrEnded={isPublicLiveOrEnded}
                  rewardTiersCount={publicPrelaunch ? 0 : tiers.length}
                  people={people}
                  loaders={loaders}
                />
              </Suspense>

              <section aria-labelledby="story-heading">
                <h2 id="story-heading" className="sr-only">
                  Câu chuyện
                </h2>
                <div className="space-y-6">
                  {pitchVideo && (
                    <CampaignVideo youtubeId={pitchVideo.youtube_id} title={campaign.title} alt={pitchVideo.alt} />
                  )}
                  {campaign.story || campaign.summary ? (
                    <StoryWithToc summary={campaign.summary} story={campaign.story} />
                  ) : (
                    <EmptyState title="Chưa có câu chuyện">
                      Người tổ chức chưa viết nội dung cho chiến dịch này.
                    </EmptyState>
                  )}
                </div>
                {galleryItems.length > 0 && (
                  <div className="mt-8">
                    <CampaignGallery photos={galleryItems} campaignTitle={campaign.title} preview={preview} />
                  </div>
                )}
                {isPublicLiveOrEnded && !ownCampaign && (
                  <div className="mt-8 border-t border-border pt-4 print:hidden">
                    <ReportCampaign campaignId={campaign.id} slug={campaign.slug} signedIn={!!session} />
                  </div>
                )}
              </section>
            </div>

            <div className="min-w-0 space-y-12 max-lg:order-6 lg:col-span-8 lg:row-start-4 lg:pt-6">
              {!isGive && !halted && (
                <div className="space-y-8">
                  {campaign.status !== "failed" && (
                    <ProductionTimelineCard tiers={tiers} campaignStatus={campaign.status} />
                  )}
                  {!publicPrelaunch && tiers.length > 0 && (
                    <RewardTierComparisonMatrix
                      tiers={tiers}
                      slug={campaign.slug}
                      open={canPledge}
                      now={now}
                      ambassadorRef={validAmbassadorRef}
                      closedNote={
                        ownProject
                          ? "Đây là dự án của bạn nên bạn không chọn mức được."
                          : preLaunch
                            ? "Bản xem trước: người ủng hộ chọn được mức khi dự án mở gây quỹ."
                            : closedNote
                      }
                    />
                  )}
                  <TransparentProductionTrustBlock
                    goalAmount={campaign.goal_amount}
                    endsAt={campaign.ends_at}
                    paymentWindowDays={campaign.payment_window_days}
                  />
                </div>
              )}
              {canHaveImpactReport && (
                <Suspense fallback={<ImpactReportSkeleton />}>
                  <CampaignImpactReportSection loaders={loaders} />
                </Suspense>
              )}
              {isPublicLiveOrEnded && (
                <Suspense fallback={<StatementPreviewSkeleton />}>
                  <CampaignStatementPreviewSection slug={campaign.slug} totals={totals} loaders={loaders} />
                </Suspense>
              )}

              <Suspense fallback={<UpdatesSectionSkeleton />}>
                <CampaignUpdatesSection
                  slug={campaign.slug}
                  campaignType={campaign.type}
                  origin={origin}
                  loginHref={loginHref}
                  supportHref={canDonate ? "#ung-ho" : canPledge ? pledgePath : null}
                  preview={preview}
                  loaders={loaders}
                />
              </Suspense>

              <div className="space-y-4">
                {milestones.length > 0 &&
                  (isPublicLiveOrEnded ? (
                    <Suspense fallback={<MilestonesSkeleton />}>
                      <CampaignMilestonesRollupSection
                        slug={campaign.slug}
                        milestones={milestones}
                        raisedAmount={!totals ? null : raised}
                        canDonate={canDonate}
                        minContribution={campaign.min_contribution}
                        loaders={loaders}
                      />
                    </Suspense>
                  ) : (
                    <CampaignDisclosure slot="milestones" title="Các mốc mục tiêu" count={milestones.length}>
                      <section aria-labelledby="milestones-heading">
                        <h2 id="milestones-heading" className="sr-only">
                          Các mốc mục tiêu
                        </h2>
                        <MilestoneList milestones={milestones} raisedAmount={null} preview={true} />
                      </section>
                    </CampaignDisclosure>
                  ))}

                <Suspense fallback={<FaqSectionSkeleton />}>
                  <CampaignFaqSection preview={preview} halted={halted} loaders={loaders} />
                </Suspense>

                {isPublicLiveOrEnded && (
                  <Suspense fallback={<WishesWallSkeleton />}>
                    <CampaignWishesSection
                      slug={campaign.slug}
                      wishesPage={wishesPage}
                      signedIn={!!session}
                      loginHref={loginHref}
                      ownCampaign={ownCampaign}
                      requestedShowHiddenWishes={requestedShowHiddenWishes}
                      loaders={loaders}
                    />
                  </Suspense>
                )}

                {isPublicLiveOrEnded && (
                  <Suspense fallback={<CommentsSectionSkeleton />}>
                    <CampaignCommentsSection
                      campaignId={campaign.id}
                      slug={campaign.slug}
                      commentsPage={commentsPage}
                      signedIn={!!session}
                      ownCampaign={ownCampaign}
                      requestedShowHidden={requestedShowHidden}
                      loaders={loaders}
                    />
                  </Suspense>
                )}

                {!preview && (
                  <Suspense fallback={<CommunityExtrasSkeleton />}>
                    <CampaignCommunityExtrasSection isPublicLiveOrEnded={isPublicLiveOrEnded} loaders={loaders} />
                  </Suspense>
                )}

                {canDonate && (
                  <section
                    id="ung-ho"
                    aria-labelledby="donate-heading"
                    className="max-w-[640px] scroll-mt-24 print:hidden"
                  >
                    <h2 id="donate-heading" className="sr-only">
                      Ủng hộ chiến dịch
                    </h2>
                    <CampaignDisclosure
                      slot="donate-fallback"
                      title="Ủng hộ trực tiếp trên trang"
                      defaultOpen={Boolean(prefilledDonateAmount)}
                    >
                      <p className="mb-4 text-sm text-muted">
                        Góp từ {formatVnd(campaign.min_contribution)}. Tiền chuyển thẳng vào tài khoản nhận của chiến
                        dịch.
                      </p>
                      <DonateForm
                        campaignId={campaign.id}
                        defaultName={session?.user.name ?? ""}
                        signedIn={!!session}
                        ambassadorRef={validAmbassadorRef}
                        ambassadorDisplayName={activeAmbassadorRef?.display_name ?? null}
                        minAmount={campaign.min_contribution}
                        defaultAmount={prefilledDonateAmount}
                        activeSponsorMatch={donateSponsorMatch}
                        milestones={donateMilestones}
                        raised={totals ? raised : null}
                      />
                      {monthlyOpen && (
                        <div id="hang-thang" className="mt-8 scroll-mt-24 border-t border-border pt-6">
                          <h3 className="text-h3 text-fg">Ủng hộ hằng tháng</h3>
                          <p className="mt-2 max-w-[68ch] text-sm text-muted">
                            {MONTHLY_PLAIN_COPY} Lời nhắc tự dừng khi chiến dịch kết thúc (
                            {formatDate(campaign.ends_at)}).
                          </p>
                          <div className="mt-4">
                            {session ? (
                              <MonthlyForm campaignId={campaign.id} defaultName={session.user.name ?? ""} />
                            ) : (
                              <div className="space-y-3">
                                <p className="text-fg">
                                  Cần đăng nhập để Give gửi lời nhắc và mã ủng hộ cho bạn mỗi tháng.
                                </p>
                                <a
                                  href={loginHref}
                                  className={buttonClass({ variant: "secondary", size: "lg", full: true })}
                                >
                                  Đăng nhập để ủng hộ hằng tháng
                                </a>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </CampaignDisclosure>
                  </section>
                )}
              </div>
            </div>
          </div>
        </div>

        {canDonate && (
          <DonateSheet
            campaignTitle={campaign.title}
            minContributionLabel={formatVnd(campaign.min_contribution)}
            monthlyEndDateLabel={monthlyOpen && campaign.ends_at ? formatDate(campaign.ends_at) : null}
            oneTimeForm={
              <DonateForm
                campaignId={campaign.id}
                defaultName={session?.user.name ?? ""}
                signedIn={!!session}
                ambassadorRef={validAmbassadorRef}
                ambassadorDisplayName={activeAmbassadorRef?.display_name ?? null}
                minAmount={campaign.min_contribution}
                defaultAmount={prefilledDonateAmount}
                activeSponsorMatch={donateSponsorMatch}
                milestones={donateMilestones}
                raised={totals ? raised : null}
                idPrefix="sheet-"
              />
            }
            monthlyForm={
              monthlyOpen ? (
                session ? (
                  <MonthlyForm campaignId={campaign.id} defaultName={session.user.name ?? ""} idPrefix="sheet-" />
                ) : (
                  <div className="space-y-3">
                    <p className="text-fg">Cần đăng nhập để Give gửi lời nhắc và mã ủng hộ cho bạn mỗi tháng.</p>
                    <a href={loginHref} className={buttonClass({ variant: "secondary", size: "lg", full: true })}>
                      Đăng nhập để ủng hộ hằng tháng
                    </a>
                  </div>
                )
              ) : undefined
            }
          />
        )}

        {(canDonate || canPledge) && (
          <MobileActionBar
            progressStrip={
              totals !== null ? (
                <div
                  data-mobile-progress-strip
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs leading-5 tabular-nums"
                >
                  <p className="min-w-0 truncate text-muted">
                    {isGive ? "Đã nhận" : "Đã cam kết"}{" "}
                    <span className="font-semibold text-fg">{formatVnd(raised)}</span>
                    {options.progress_bar !== false && (
                      <>
                        {" · "}
                        <span className="font-semibold text-primary">{percent}%</span>
                      </>
                    )}
                  </p>
                  {activeSponsorMatch && (
                    <span
                      data-mobile-sponsor-pill
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary"
                    >
                      <SparkIcon width={12} height={12} className="shrink-0" />
                      <span>
                        Đối ứng {formatSponsorMatchRatio(activeSponsorMatch.ratio_num, activeSponsorMatch.ratio_den)}
                      </span>
                    </span>
                  )}
                </div>
              ) : undefined
            }
          >
            <CampaignShareSheetTrigger />
            {canDonate ? (
              <DonateSheetTrigger href="#ung-ho" label={ctaLabel} size="lg" className="min-w-0 flex-1" />
            ) : (
              <ButtonLink href={pledgePath} size="lg" className="min-w-0 flex-1">
                {ctaLabel}
              </ButtonLink>
            )}
          </MobileActionBar>
        )}
      </article>

      {canQueryRelated && (
        <Suspense fallback={<RelatedCampaignsSkeleton />}>
          <CampaignRelatedSection
            currentStatus={campaign.status}
            currentType={campaign.type}
            categoryName={campaign.category?.name ?? null}
            loaders={loaders}
          />
        </Suspense>
      )}
    </>
  )
}

/**
 * Below 1024px the main action stays at the bottom of the screen (sticky, so
 * it settles above the footer at the end of the page). While it shows, a
 * control focused from the keyboard is scrolled clear of it with its ring
 * (`data-action-bar`, globals.css; DESIGN.md 6, Focus ring).
 */
function ImpactReportSkeleton() {
  return (
    <div data-slot="campaign-impact-report-skeleton" role="status" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <span className="sr-only">Đang tải báo cáo tổng kết tác động…</span>
      <div className="space-y-2">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-7 w-72 max-w-full" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </div>
    </div>
  )
}

function MobileActionBar({ progressStrip, children }: { progressStrip?: ReactNode; children: ReactNode }) {
  return (
    <div data-action-bar className="sticky bottom-0 z-30 border-t border-border bg-bg lg:hidden print:hidden">
      <div
        className={clsx("container-page pb-[max(12px,env(safe-area-inset-bottom))]", progressStrip ? "pt-2" : "pt-3")}
      >
        {progressStrip}
        <div className="flex gap-2">{children}</div>
      </div>
    </div>
  )
}
