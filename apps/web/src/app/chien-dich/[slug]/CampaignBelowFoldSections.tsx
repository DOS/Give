import "server-only"

import { AccountChanges } from "@/components/AccountChanges"
import { AmbassadorLeaderboard } from "@/components/campaign/AmbassadorLeaderboard"
import { CampaignDisclosure } from "@/components/campaign/CampaignDisclosure"
import { CampaignFaqAccordion } from "@/components/campaign/CampaignFaqAccordion"
import { CampaignTeam } from "@/components/campaign/CampaignTeam"
import { CampaignUpdatesList } from "@/components/campaign/CampaignUpdatesList"
import { ClosingImpactReport } from "@/components/campaign/ClosingImpactReport"
import { FundingRailSupporters, sanitizePublicDonationRows } from "@/components/campaign/FundingRailSupporters"
import { MilestoneList } from "@/components/campaign/MilestoneList"
import { RelatedCampaignsSection } from "@/components/campaign/RelatedCampaignsSection"
import { StatementPreview } from "@/components/campaign/StatementPreview"
import { TransparencySummaryBox } from "@/components/campaign/TransparencySummaryBox"
import { Skeleton, SkeletonList } from "@/components/ui/Skeleton"
import { TabNav, type TabItem } from "@/components/ui/Tabs"
import { listPublicAccountChanges } from "@/lib/account-swaps"
import {
  AMBASSADOR_LEADERBOARD_DEFAULT_LIMIT,
  listCampaignAmbassadorLeaderboard,
  type AmbassadorLeaderboardRow,
} from "@/lib/ambassadors"
import { COMMENTS_PAGE_SIZE, listCampaignComments, type CampaignCommentsPage } from "@/lib/campaign-comments"
import { listCampaignFaqs, sortFaqs, type CampaignFaq } from "@/lib/campaign-faqs"
import { getMyCampaignRole, listCampaignPublicTeam, type PublicTeamMember } from "@/lib/campaign-members"
import {
  listCampaignWishes,
  listHiddenCampaignWishes,
  WISHES_PAGE_SIZE,
  type CampaignWishesPage,
  type HiddenCampaignWishRow,
} from "@/lib/donor-wishes"
import {
  isStaff,
  listViewerCampaignUpdates,
  type Db,
  type Milestone,
  type PublicCampaign,
  type ViewerCampaignUpdate,
} from "@/lib/campaigns"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"
import { loadRelatedLiveCampaigns, type RelatedCampaignItem } from "@/lib/related-campaigns"
import { listStatement, statementHref, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"
import {
  getCampaignImpactReport,
  getCampaignTransparencySummary,
  type CampaignImpactReport,
  type CampaignTransparencySummary,
} from "@/lib/transparency"

import { CampaignComments } from "./CampaignComments"
import { DonorWishesWall } from "./DonorWishesWall"

type StatementRows = Awaited<ReturnType<typeof listStatement>>["rows"]
type AccountChangeRows = Awaited<ReturnType<typeof listPublicAccountChanges>>
type CampaignRole = Awaited<ReturnType<typeof getMyCampaignRole>>

function memoizeAsync<T>(factory: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined
  return () => {
    pending ??= factory()
    return pending
  }
}

async function loadPublicComments(
  campaignId: string,
  token: string | undefined,
  page: number,
  includeHidden: boolean
): Promise<CampaignCommentsPage> {
  const offset = (page - 1) * COMMENTS_PAGE_SIZE
  if (token) {
    try {
      return await listCampaignComments(dbAs(token), campaignId, {
        limit: COMMENTS_PAGE_SIZE,
        offset,
        includeHidden,
      })
    } catch (error: unknown) {
      const code = (error as { code?: string } | null)?.code
      if (typeof code === "string" && code.startsWith("PGRST30")) {
        return listCampaignComments(dbAs(), campaignId, {
          limit: COMMENTS_PAGE_SIZE,
          offset,
          includeHidden: false,
        })
      }
      throw error
    }
  }
  return listCampaignComments(dbAs(), campaignId, {
    limit: COMMENTS_PAGE_SIZE,
    offset,
    includeHidden: false,
  })
}

async function loadPublicWishes(
  campaignId: string,
  token: string | undefined,
  page: number
): Promise<CampaignWishesPage> {
  const offset = (page - 1) * WISHES_PAGE_SIZE
  if (token) {
    try {
      return await listCampaignWishes(dbAs(token), campaignId, {
        limit: WISHES_PAGE_SIZE,
        offset,
      })
    } catch (error: unknown) {
      const code = (error as { code?: string } | null)?.code
      if (typeof code === "string" && code.startsWith("PGRST30")) {
        return listCampaignWishes(dbAs(), campaignId, {
          limit: WISHES_PAGE_SIZE,
          offset,
        })
      }
      throw error
    }
  }
  return listCampaignWishes(dbAs(), campaignId, {
    limit: WISHES_PAGE_SIZE,
    offset,
  })
}

async function loadViewerUpdates(
  campaignId: string,
  preview: boolean,
  previewDb: Db,
  token: string | undefined
): Promise<{ updates: ViewerCampaignUpdate[]; authenticated: boolean }> {
  if (preview) {
    return {
      updates: await listViewerCampaignUpdates(previewDb, campaignId),
      authenticated: true,
    }
  }
  if (token) {
    try {
      return {
        updates: await listViewerCampaignUpdates(dbAs(token), campaignId),
        authenticated: true,
      }
    } catch (error: unknown) {
      const code = (error as { code?: string } | null)?.code
      if (typeof code === "string" && code.startsWith("PGRST30")) {
        return {
          updates: await listViewerCampaignUpdates(dbAs(), campaignId),
          authenticated: false,
        }
      }
      throw error
    }
  }
  return {
    updates: await listViewerCampaignUpdates(dbAs(), campaignId),
    authenticated: false,
  }
}

export interface CreateCampaignSecondaryLoadersInput {
  campaign: PublicCampaign
  db: Db
  preview: boolean
  isPublicLiveOrEnded: boolean
  accessToken: string | undefined
  ownCampaign: boolean
  commentsPage: number
  requestedShowHidden: boolean
  wishesPage: number
  requestedShowHiddenWishes: boolean
  canQueryRelated: boolean
}

export interface CampaignSecondaryLoaders {
  getTransparencySummary: () => Promise<CampaignTransparencySummary | null>
  getImpactReport: () => Promise<CampaignImpactReport | null>
  getStatementRows: () => Promise<StatementRows | null>
  getAccountChanges: () => Promise<AccountChangeRows>
  getFaqs: () => Promise<CampaignFaq[]>
  getUpdates: () => Promise<{ updates: ViewerCampaignUpdate[]; authenticated: boolean }>
  getAmbassadorLeaderboard: () => Promise<AmbassadorLeaderboardRow[]>
  getPublicTeam: () => Promise<PublicTeamMember[]>
  getIsModerator: () => Promise<boolean>
  getCampaignRole: () => Promise<CampaignRole>
  getWishes: () => Promise<CampaignWishesPage | null>
  getHiddenWishes: () => Promise<HiddenCampaignWishRow[]>
  getComments: () => Promise<CampaignCommentsPage | null>
  getRelatedCampaigns: () => Promise<RelatedCampaignItem[]>
}

/**
 * Lazily memoized secondary / below-the-fold readers for `/chien-dich/[slug]`
 * (DOS/Give#758). None of these queries start or block during `CampaignPage`'s
 * above-the-fold render; each starts inside its `<Suspense>` Server Component
 * boundary and shares a single request-scoped promise when read by multiple
 * sections (e.g. `TabNav` counts + section body). `accessToken` stays strictly
 * inside these server-only closures and never enters JSX props.
 */
export function createCampaignSecondaryLoaders({
  campaign,
  db,
  preview,
  isPublicLiveOrEnded,
  accessToken,
  ownCampaign,
  commentsPage,
  requestedShowHidden,
  wishesPage,
  requestedShowHiddenWishes,
  canQueryRelated,
}: CreateCampaignSecondaryLoadersInput): CampaignSecondaryLoaders {
  const getIsModerator = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded || !accessToken) return false
    return isStaff(dbAs(accessToken), MODERATION_ROLES).catch(() => false)
  })

  const getCampaignRole = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded || !accessToken) return null
    return getMyCampaignRole(dbAs(accessToken), campaign.id).catch(() => null)
  })

  const getTransparencySummary = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded) return null
    return getCampaignTransparencySummary(dbAs(), campaign.id).catch((error: unknown) => {
      console.error("campaign page: transparency summary lookup failed", error)
      return null
    })
  })

  const getImpactReport = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded) return null
    return getCampaignImpactReport(dbAs(), campaign.id).catch((error: unknown) => {
      console.error("campaign page: impact report lookup failed", error)
      return null
    })
  })

  const getStatementRows = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded) return null
    return listStatement(dbAs(), campaign.id, "all", 1)
      .then(({ rows }) => rows)
      .catch((error: unknown) => {
        console.error("campaign page: statement lookup failed", error)
        return null
      })
  })

  const getAccountChanges = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded) return [] as AccountChangeRows
    return listPublicAccountChanges(dbAs(), campaign.id).catch(() => [] as AccountChangeRows)
  })

  const getFaqs = memoizeAsync(async () => {
    return listCampaignFaqs(db, campaign.id).catch((error: unknown) => {
      console.error("campaign page: faqs lookup failed", error)
      return [] as CampaignFaq[]
    })
  })

  const getUpdates = memoizeAsync(async () => {
    const token = preview ? undefined : accessToken
    return loadViewerUpdates(campaign.id, preview, db, token).catch((error: unknown) => {
      console.error("campaign page: updates lookup failed", error)
      return { updates: [] as ViewerCampaignUpdate[], authenticated: false }
    })
  })

  const getAmbassadorLeaderboard = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded) return [] as AmbassadorLeaderboardRow[]
    return listCampaignAmbassadorLeaderboard(dbAs(), campaign.id, AMBASSADOR_LEADERBOARD_DEFAULT_LIMIT).catch(
      (error: unknown) => {
        console.error("campaign page: ambassador leaderboard lookup failed", error)
        return [] as AmbassadorLeaderboardRow[]
      }
    )
  })

  const getPublicTeam = memoizeAsync(async () => {
    if (preview) return [] as PublicTeamMember[]
    return listCampaignPublicTeam(dbAs(), campaign.id).catch((error: unknown) => {
      console.error("campaign page: public team lookup failed", error)
      return [] as PublicTeamMember[]
    })
  })

  const getWishes = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded) return null
    return loadPublicWishes(campaign.id, accessToken, wishesPage).catch((error: unknown) => {
      console.error("campaign page: donor wishes lookup failed", error)
      return null
    })
  })

  const getHiddenWishes = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded || !requestedShowHiddenWishes || !accessToken) {
      return [] as HiddenCampaignWishRow[]
    }
    const [role, mod] = await Promise.all([getCampaignRole(), getIsModerator()])
    if (!(ownCampaign || role === "owner" || role === "editor" || mod)) {
      return [] as HiddenCampaignWishRow[]
    }
    return listHiddenCampaignWishes(dbAs(accessToken), campaign.id).catch((error: unknown) => {
      console.error("campaign page: hidden wishes lookup failed", error)
      return [] as HiddenCampaignWishRow[]
    })
  })

  const getComments = memoizeAsync(async () => {
    if (!isPublicLiveOrEnded) return null
    const includeHidden = requestedShowHidden ? await getIsModerator() : false
    return loadPublicComments(campaign.id, accessToken, commentsPage, includeHidden).catch((error: unknown) => {
      console.error("campaign page: comments lookup failed", error)
      return null
    })
  })

  const getRelatedCampaigns = memoizeAsync(async () => {
    if (!canQueryRelated) return [] as RelatedCampaignItem[]
    return loadRelatedLiveCampaigns({
      id: campaign.id,
      slug: campaign.slug,
      type: campaign.type,
      categoryId: campaign.category_id,
    }).catch((error: unknown) => {
      console.error("campaign page: related campaigns lookup failed", error)
      return [] as RelatedCampaignItem[]
    })
  })

  return {
    getTransparencySummary,
    getImpactReport,
    getStatementRows,
    getAccountChanges,
    getFaqs,
    getUpdates,
    getAmbassadorLeaderboard,
    getPublicTeam,
    getIsModerator,
    getCampaignRole,
    getWishes,
    getHiddenWishes,
    getComments,
    getRelatedCampaigns,
  }
}

// ---------------------------------------------------------------------------
// Semantic shimmer Skeleton fallbacks (Wave 1A <Skeleton>, DESIGN.md tokens)
// ---------------------------------------------------------------------------

export function RecentSupportersSkeleton() {
  return (
    <div data-slot="campaign-supporters-skeleton" role="status" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <span className="sr-only">Đang tải người ủng hộ gần đây…</span>
      <Skeleton className="h-6 w-40" />
      <div className="space-y-3">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-5/6" />
        <Skeleton className="h-5 w-3/4" />
      </div>
    </div>
  )
}

export function TransparencySummarySkeleton() {
  return (
    <div data-slot="campaign-transparency-skeleton" role="status" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <span className="sr-only">Đang tải tóm tắt minh bạch…</span>
      <Skeleton className="h-6 w-52" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  )
}

export function CampaignTabNavSkeleton() {
  return (
    <div
      data-slot="campaign-tabs-skeleton"
      role="status"
      className="sticky top-16 z-20 flex min-h-11 min-w-0 items-center gap-6 border-b border-border bg-bg/95 py-2 backdrop-blur-sm print:hidden"
    >
      <span className="sr-only">Đang tải mục lục chiến dịch…</span>
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-5 w-16" />
      <Skeleton className="h-5 w-20" />
      <Skeleton className="hidden h-5 w-24 sm:block" />
    </div>
  )
}

export function MilestonesSkeleton() {
  return (
    <div data-slot="campaign-milestones-skeleton" className="min-w-0 space-y-4">
      <Skeleton className="h-7 w-44" />
      <SkeletonList rows={2} label="Đang tải các mốc mục tiêu…" />
    </div>
  )
}

export function FaqSectionSkeleton() {
  return (
    <div data-slot="campaign-faq-skeleton" role="status" className="min-w-0 space-y-4">
      <span className="sr-only">Đang tải câu hỏi thường gặp…</span>
      <Skeleton className="h-7 w-48" />
      <div className="divide-y divide-border card">
        <div className="p-4 sm:p-6">
          <Skeleton className="h-5 w-3/4" />
        </div>
        <div className="p-4 sm:p-6">
          <Skeleton className="h-5 w-2/3" />
        </div>
      </div>
    </div>
  )
}

export function StatementPreviewSkeleton() {
  return (
    <div data-slot="campaign-statement-skeleton" className="min-w-0 space-y-4">
      <Skeleton className="h-7 w-44" />
      <SkeletonList rows={3} label="Đang tải sao kê gần đây…" />
    </div>
  )
}

export function CommunityExtrasSkeleton() {
  return (
    <div data-slot="campaign-community-skeleton" role="status" className="min-w-0 space-y-3 card p-4 sm:p-6">
      <span className="sr-only">Đang tải đội ngũ và người đồng hành…</span>
      <Skeleton className="h-6 w-44" />
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-5 w-1/2" />
    </div>
  )
}

export function UpdatesSectionSkeleton() {
  return (
    <div data-slot="campaign-updates-skeleton" className="min-w-0 space-y-4">
      <Skeleton className="h-7 w-32" />
      <SkeletonList rows={2} label="Đang tải cập nhật chiến dịch…" />
    </div>
  )
}

export function WishesWallSkeleton() {
  return (
    <div data-slot="campaign-wishes-skeleton" className="min-w-0 space-y-4">
      <Skeleton className="h-7 w-40" />
      <SkeletonList rows={3} label="Đang tải tường lời chúc…" />
    </div>
  )
}

export function CommentsSectionSkeleton() {
  return (
    <div data-slot="campaign-comments-skeleton" className="min-w-0 space-y-4">
      <Skeleton className="h-7 w-36" />
      <SkeletonList rows={3} label="Đang tải bình luận…" />
    </div>
  )
}

export function RelatedCampaignsSkeleton() {
  return (
    <div data-slot="campaign-related-skeleton" role="status" className="border-t border-border print:hidden">
      <div className="container-page py-16 lg:py-24">
        <span className="sr-only">Đang tải chiến dịch liên quan…</span>
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-5 w-80 max-w-full" />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="min-w-0 overflow-hidden card">
              <Skeleton className="aspect-video w-full rounded-none" />
              <div className="space-y-3 p-4">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-6 w-4/5" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-2 w-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Modular async Server Components streamed behind <Suspense>
// ---------------------------------------------------------------------------

export async function CampaignRecentSupportersSection({
  slug,
  supportersCount,
  loaders,
}: {
  slug: string
  supportersCount: number | null
  loaders: CampaignSecondaryLoaders
}) {
  const statementRows = await loaders.getStatementRows()
  if (!statementRows) return null
  const donations = sanitizePublicDonationRows(statementRows)
  if (donations.length === 0) return null
  return (
    <FundingRailSupporters slug={slug} rows={donations} count={supportersCount} nowIso={new Date().toISOString()} />
  )
}

export async function CampaignTransparencySection({
  slug,
  loaders,
  isRealtimeReconciled = false,
}: {
  slug: string
  loaders: CampaignSecondaryLoaders
  isRealtimeReconciled?: boolean
}) {
  const [transparencySummary, impactReport] = await Promise.all([
    loaders.getTransparencySummary(),
    loaders.getImpactReport(),
  ])
  if (!transparencySummary) return null
  const publishedImpactReport = impactReport?.published_at ? impactReport : null
  return (
    <TransparencySummaryBox
      slug={slug}
      summary={transparencySummary}
      showImpactReportLink={Boolean(publishedImpactReport)}
      isRealtimeReconciled={isRealtimeReconciled}
    />
  )
}

export async function CampaignTabNavSection({
  slug,
  isGive,
  isPublicLiveOrEnded,
  rewardTiersCount = 0,
  people,
  loaders,
}: {
  slug: string
  isGive: boolean
  isPublicLiveOrEnded: boolean
  rewardTiersCount?: number
  people: number | null
  loaders: CampaignSecondaryLoaders
}) {
  const [faqs, updatesResult] = await Promise.all([
    !isPublicLiveOrEnded ? loaders.getFaqs() : Promise.resolve([] as CampaignFaq[]),
    loaders.getUpdates(),
  ])
  const { updates } = updatesResult

  const tabs: TabItem[] = [
    { href: `/chien-dich/${slug}`, label: "Câu chuyện", current: true },
    ...(!isGive && rewardTiersCount > 0
      ? [{ href: "#reward-tiers", label: "Phần thưởng", current: false, count: rewardTiersCount }]
      : []),
    ...(isPublicLiveOrEnded ? [{ href: statementHref(slug, "all"), label: "Sao kê", current: false }] : []),
    ...(updates.length > 0 ? [{ href: "#cap-nhat", label: "Cập nhật", current: false, count: updates.length }] : []),
  ]

  if (tabs.length < 4 && isPublicLiveOrEnded) {
    tabs.push({
      href: statementHref(slug, "in"),
      label: isGive ? "Người ủng hộ" : "Người đồng hành",
      current: false,
      count: people ?? undefined,
    })
  } else if (tabs.length < 4 && !isPublicLiveOrEnded && faqs.length > 0) {
    tabs.push({ href: "#hoi-dap", label: "Hỏi đáp", current: false, count: faqs.length })
  }

  return (
    <TabNav
      label="Nội dung chiến dịch"
      items={tabs.slice(0, 4)}
      className="sticky top-16 z-20 border-b border-border bg-bg/95 backdrop-blur-sm print:hidden"
    />
  )
}

export async function CampaignMilestonesRollupSection({
  slug,
  milestones,
  raisedAmount,
  canDonate = false,
  minContribution,
  loaders,
}: {
  slug: string
  milestones: readonly Milestone[]
  raisedAmount: number | null
  canDonate?: boolean
  minContribution?: number
  loaders: CampaignSecondaryLoaders
}) {
  const transparencySummary = await loaders.getTransparencySummary()
  return (
    <CampaignDisclosure slot="milestones" title="Các mốc mục tiêu" count={milestones.length}>
      <section aria-labelledby="milestones-heading">
        <h2 id="milestones-heading" className="sr-only">
          Các mốc mục tiêu
        </h2>
        <MilestoneList
          milestones={milestones}
          raisedAmount={raisedAmount}
          preview={false}
          canDonate={canDonate}
          minContribution={minContribution}
          rollups={transparencySummary?.milestone_rollups}
          statementUrl={statementHref(slug, "out")}
        />
      </section>
    </CampaignDisclosure>
  )
}

export async function CampaignFaqSection({
  preview,
  halted,
  loaders,
}: {
  preview: boolean
  halted: boolean
  loaders: CampaignSecondaryLoaders
}) {
  const faqs = await loaders.getFaqs()
  if (faqs.length === 0) return null
  const faqJsonLd = !preview && !halted ? buildFaqPageJsonLd(sortFaqs(faqs)) : null
  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}
      <CampaignDisclosure slot="faq" title="Câu hỏi thường gặp" count={faqs.length}>
        <CampaignFaqAccordion faqs={faqs} srOnlyHeading />
      </CampaignDisclosure>
    </>
  )
}

export async function CampaignImpactReportSection({ loaders }: { loaders: CampaignSecondaryLoaders }) {
  const impactReport = await loaders.getImpactReport()
  const publishedImpactReport = impactReport?.published_at ? impactReport : null
  if (!publishedImpactReport) return null
  return <ClosingImpactReport report={publishedImpactReport} />
}

export async function CampaignStatementPreviewSection({
  slug,
  totals,
  loaders,
}: {
  slug: string
  totals: MoneyTotals | null
  loaders: CampaignSecondaryLoaders
}) {
  const [statementRows, accountChanges] = await Promise.all([loaders.getStatementRows(), loaders.getAccountChanges()])
  return (
    <>
      {totals && <StatementPreview slug={slug} totals={totals} rows={statementRows} />}
      <AccountChanges changes={accountChanges} />
    </>
  )
}

export async function CampaignCommunityExtrasSection({
  isPublicLiveOrEnded,
  loaders,
}: {
  isPublicLiveOrEnded: boolean
  loaders: CampaignSecondaryLoaders
}) {
  const [ambassadorLeaderboard, publicTeam] = await Promise.all([
    isPublicLiveOrEnded ? loaders.getAmbassadorLeaderboard() : Promise.resolve([] as AmbassadorLeaderboardRow[]),
    loaders.getPublicTeam(),
  ])
  const visibleAmbassadors = isPublicLiveOrEnded ? ambassadorLeaderboard : []
  // CampaignTeam only renders when at least one accepted editor exists (solo [owner] returns null).
  const visibleTeam = publicTeam.some((member) => member.member_role === "editor") ? publicTeam : []
  const totalCount = visibleAmbassadors.length + visibleTeam.length
  if (totalCount === 0) return null
  return (
    <CampaignDisclosure slot="community" title="Đội ngũ & Đại sứ kêu gọi" count={totalCount}>
      <div className="space-y-8">
        {visibleAmbassadors.length > 0 && <AmbassadorLeaderboard rows={visibleAmbassadors} />}
        {visibleTeam.length > 0 && <CampaignTeam members={visibleTeam} />}
      </div>
    </CampaignDisclosure>
  )
}

export async function CampaignUpdatesSection({
  slug,
  campaignType,
  origin,
  loginHref,
  supportHref,
  preview,
  loaders,
}: {
  slug: string
  campaignType: PublicCampaign["type"]
  origin: string | undefined
  loginHref: string
  supportHref: string | null
  preview: boolean
  loaders: CampaignSecondaryLoaders
}) {
  const { updates, authenticated: updatesAuthenticated } = await loaders.getUpdates()
  return (
    <section id="cap-nhat" aria-labelledby="updates-heading" className="scroll-mt-24">
      <h2 id="updates-heading" className="text-h2">
        Cập nhật
      </h2>
      <CampaignUpdatesList
        updates={updates}
        slug={slug}
        campaignType={campaignType}
        origin={origin}
        signedIn={updatesAuthenticated}
        loginHref={loginHref}
        supportHref={supportHref}
        preview={preview}
      />
    </section>
  )
}

export async function CampaignWishesSection({
  slug,
  wishesPage,
  signedIn,
  loginHref,
  ownCampaign,
  requestedShowHiddenWishes,
  loaders,
}: {
  slug: string
  wishesPage: number
  signedIn: boolean
  loginHref: string
  ownCampaign: boolean
  requestedShowHiddenWishes: boolean
  loaders: CampaignSecondaryLoaders
}) {
  const [wishes, isModerator, campaignRole, hiddenWishes] = await Promise.all([
    loaders.getWishes(),
    signedIn ? loaders.getIsModerator() : Promise.resolve(false),
    signedIn ? loaders.getCampaignRole() : Promise.resolve(null),
    requestedShowHiddenWishes && signedIn ? loaders.getHiddenWishes() : Promise.resolve([] as HiddenCampaignWishRow[]),
  ])
  if (!wishes) return null

  const isCampaignOwnerOrEditor = ownCampaign || campaignRole === "owner" || campaignRole === "editor"
  const canViewHiddenWishes = signedIn && (isCampaignOwnerOrEditor || isModerator)
  // Staff cannot moderate their own/editor campaign (GIVE_SELF_REVIEW); owners/editors who are not staff can hide.
  const canHideWishes = signedIn && (isModerator ? !isCampaignOwnerOrEditor : isCampaignOwnerOrEditor)
  const showHiddenWishes = canViewHiddenWishes && requestedShowHiddenWishes

  return (
    <CampaignDisclosure
      slot="wishes"
      title="Tường lời chúc"
      count={wishes.totalCount}
      defaultOpen={wishesPage > 1 || showHiddenWishes}
    >
      <DonorWishesWall
        slug={slug}
        wishes={wishes.wishes}
        totalCount={wishes.totalCount}
        page={wishesPage}
        signedIn={signedIn}
        loginHref={loginHref}
        canHideWishes={canHideWishes}
        canViewHiddenWishes={canViewHiddenWishes}
        showHidden={showHiddenWishes}
        hiddenWishes={hiddenWishes}
        srOnlyHeading
      />
    </CampaignDisclosure>
  )
}

export async function CampaignCommentsSection({
  campaignId,
  slug,
  commentsPage,
  signedIn,
  ownCampaign,
  requestedShowHidden,
  loaders,
}: {
  campaignId: string
  slug: string
  commentsPage: number
  signedIn: boolean
  ownCampaign: boolean
  requestedShowHidden: boolean
  loaders: CampaignSecondaryLoaders
}) {
  const [comments, isModerator] = await Promise.all([
    loaders.getComments(),
    signedIn ? loaders.getIsModerator() : Promise.resolve(false),
  ])
  if (!comments) return null
  const showHiddenComments = isModerator && requestedShowHidden

  return (
    <CampaignDisclosure
      slot="comments"
      title="Bình luận"
      count={comments.totalTopLevel}
      defaultOpen={commentsPage > 1 || showHiddenComments}
    >
      <CampaignComments
        campaignId={campaignId}
        slug={slug}
        threads={comments.threads}
        totalTopLevel={comments.totalTopLevel}
        page={commentsPage}
        signedIn={signedIn}
        ownCampaign={ownCampaign}
        isModerator={isModerator}
        showHidden={showHiddenComments}
        srOnlyHeading
      />
    </CampaignDisclosure>
  )
}

export async function CampaignRelatedSection({
  currentStatus,
  currentType,
  categoryName,
  loaders,
}: {
  currentStatus: PublicCampaign["status"]
  currentType: PublicCampaign["type"]
  categoryName: string | null
  loaders: CampaignSecondaryLoaders
}) {
  const relatedCampaigns = await loaders.getRelatedCampaigns()
  if (relatedCampaigns.length === 0) return null
  return (
    <RelatedCampaignsSection
      items={relatedCampaigns}
      currentStatus={currentStatus}
      currentType={currentType}
      categoryName={categoryName}
    />
  )
}
