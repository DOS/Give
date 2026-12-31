import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"
import { cache } from "react"

import { VerificationBadge } from "@/components/badges"
import { CampaignCard } from "@/components/CampaignCard"
import { FollowButton } from "@/components/FollowButton"
import { OrganizerAvatar } from "@/components/OrganizerAvatar"
import { OrganizerEmbedDisclosure } from "@/components/OrganizerEmbedDisclosure"
import { OrganizerTransparencyScorecard } from "@/components/OrganizerTransparencyScorecard"
import { ShareButtons } from "@/components/ShareButtons"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ChevronDownIcon, DownloadIcon, LedgerIcon, ShareIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import { isPublicStatus, type CardCampaign } from "@/lib/campaigns"
import { getOrganizerFollowerCountByHandle, isFollowingOrganizerByHandle } from "@/lib/follows"
import { formatDate } from "@/lib/format"
import { buildBreadcrumbListJsonLd, buildProfilePageJsonLd, canonicalJsonLdOrigin, safeJsonLd } from "@/lib/jsonld"
import { organizerLedgerCsvFilename, organizerLedgerCsvHref, organizerReportHref } from "@/lib/organizer-dossier"
import { organizerProfileHref } from "@/lib/organizer-handle"
import {
  getPublicOrganizerProfile,
  listOrganizerPublicCampaigns,
  ORGANIZER_KIND_LABELS,
  type PublicOrganizerProfile,
} from "@/lib/organizer-profile"
import {
  buildOrganizerProfileShareText,
  computeOrganizerScorecard,
  ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
} from "@/lib/organizer-scorecard"
import type { PublicSponsorMatchBadge } from "@/lib/sponsor-matching"
import { filterSponsorMatchCandidateIds, listPublicSponsorMatchBadges } from "@/lib/sponsor-matching.server"
import { listMoneyTotals, raisedAmount, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"
import { listPublishedImpactReportCampaignIds } from "@/lib/transparency"

import { isActiveLiveCampaign } from "../../chien-dich/explore-filters"
import { toggleOrganizerFollow } from "./actions"

const loadOrganizerProfile = cache(async (rawHandle: string): Promise<PublicOrganizerProfile | null> => {
  // Reject URLs containing leading/trailing or internal whitespace (e.g., %20).
  if (rawHandle !== rawHandle.trim() || /\s/.test(rawHandle)) return null
  return getPublicOrganizerProfile(dbAs(), rawHandle)
})

function metaDescription(profile: PublicOrganizerProfile): string {
  const bio = profile.bio?.trim().replace(/\s+/g, " ")
  if (bio) return bio.length > 160 ? `${bio.slice(0, 159).trimEnd()}…` : bio
  return `Các chiến dịch gây quỹ minh bạch của ${profile.display_name} trên Give.`
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const profile = await loadOrganizerProfile((await params).handle)
  if (!profile) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }
  const description = metaDescription(profile)
  const canonicalPath = organizerProfileHref(profile.handle)
  const ogImageUrl = `${canonicalPath}/opengraph-image`
  return {
    title: profile.display_name,
    description,
    alternates: { canonical: canonicalPath },
    openGraph: {
      type: "profile",
      siteName: "Give",
      locale: "vi_VN",
      title: profile.display_name,
      description,
      url: canonicalPath,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: profile.display_name,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: profile.display_name,
      description,
      images: [ogImageUrl],
    },
  }
}

function CampaignGrid({
  id,
  heading,
  campaigns,
  totals,
  impactReportIds,
  sponsorMatches,
  prioritizeFirst = false,
}: {
  id: string
  heading: string
  campaigns: readonly CardCampaign[]
  totals: ReadonlyMap<string, MoneyTotals>
  impactReportIds: ReadonlySet<string>
  sponsorMatches?: ReadonlyMap<string, PublicSponsorMatchBadge>
  prioritizeFirst?: boolean
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-h2">
        {heading} <span className="font-normal text-muted">({campaigns.length})</span>
      </h2>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
        {campaigns.map((campaign, index) => {
          const t = totals.get(campaign.id)
          return (
            <CampaignCard
              key={campaign.id}
              campaign={{ ...campaign, organizer: null }}
              raised={raisedAmount(t, campaign.type)}
              people={t ? (campaign.type === "give" ? t.supporters_count : t.backers_count) : undefined}
              priority={prioritizeFirst && index === 0}
              headingLevel={3}
              hasImpactReport={impactReportIds.has(campaign.id)}
              sponsorMatch={sponsorMatches?.get(campaign.id) ?? null}
            />
          )
        })}
      </div>
    </section>
  )
}

/**
 * Public organizer profile page (/u/[handle], DOS/Give#251).
 *
 * Reads only through `give.public_organizer_profile` and
 * `give.list_organizer_public_campaigns` on the anonymous client (`dbAs()`),
 * plus ledger totals from `give.public_campaigns`. Never exposes legal name,
 * phone, email, user_id, or receiving accounts.
 */
export default async function OrganizerProfilePage({ params }: { params: Promise<{ handle: string }> }) {
  const rawHandle = (await params).handle
  const profile = await loadOrganizerProfile(rawHandle)
  if (!profile) notFound()
  if (rawHandle !== profile.handle) permanentRedirect(organizerProfileHref(profile.handle))

  const db = dbAs()
  const sessionPromise = getSession().catch(() => null)
  const [campaigns, followerCount, session, following] = await Promise.all([
    listOrganizerPublicCampaigns(db, profile.handle),
    getOrganizerFollowerCountByHandle(db, profile.handle).catch(() => 0),
    sessionPromise,
    sessionPromise.then((s) =>
      s ? isFollowingOrganizerByHandle(dbAs(s.accessToken), profile.handle).catch(() => false) : false
    ),
  ])
  // A campaign past `ends_at` keeps `status = 'live'` until the finalize cron runs. It no longer takes
  // donations, so it belongs under "Đã kết thúc".
  const liveCampaigns = campaigns.filter((c) => isActiveLiveCampaign(c))
  const liveIds = new Set(liveCampaigns.map((c) => c.id))
  const prelaunchCampaigns = campaigns.filter((c) => c.status === "approved")
  const pastCampaigns = campaigns.filter((c) => isPublicStatus(c.status) && !liveIds.has(c.id))

  const liveAndEndedIds = campaigns.filter((c) => isPublicStatus(c.status)).map((c) => c.id)
  const sponsorMatchCandidateIds = filterSponsorMatchCandidateIds(liveCampaigns)
  const [totals, impactReportIds, sponsorMatches] = await Promise.all([
    liveAndEndedIds.length > 0 ? listMoneyTotals(db, liveAndEndedIds) : Promise.resolve(new Map<string, MoneyTotals>()),
    liveAndEndedIds.length > 0
      ? listPublishedImpactReportCampaignIds(db, liveAndEndedIds).catch(() => new Set<string>())
      : Promise.resolve(new Set<string>()),
    sponsorMatchCandidateIds.length > 0
      ? listPublicSponsorMatchBadges(db, sponsorMatchCandidateIds).catch(
          () => new Map<string, PublicSponsorMatchBadge>()
        )
      : Promise.resolve(new Map<string, PublicSponsorMatchBadge>()),
  ])
  const scorecard = {
    ...computeOrganizerScorecard(campaigns, totals, impactReportIds, {
      campaignLimitReached: campaigns.length >= ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
    }),
    // The scorecard counts by status only; keep its "đang gây quỹ" figure equal to the section below.
    liveCampaignCount: liveCampaigns.length,
  }
  const bio = profile.bio?.trim() || null
  const loginHref = `/auth/login?return_path=${encodeURIComponent(organizerProfileHref(profile.handle))}`
  const origin = siteOrigin()
  const canonicalOrigin = canonicalJsonLdOrigin(origin)
  const profileJsonLd = canonicalOrigin
    ? buildProfilePageJsonLd({
        origin: canonicalOrigin,
        handle: profile.handle,
        displayName: profile.display_name,
        kind: profile.kind,
        bio,
        avatarUrl: profile.avatar_url,
        dateCreated: profile.created_at,
      })
    : null
  const breadcrumbJsonLd = canonicalOrigin
    ? buildBreadcrumbListJsonLd(canonicalOrigin, [
        { name: "Trang chủ", path: "/" },
        { name: "Người tổ chức minh bạch", path: "/to-chuc" },
        { name: profile.display_name, path: organizerProfileHref(profile.handle) },
      ])
    : null

  return (
    <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
      {profileJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(profileJsonLd) }} />
      )}
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
        <div className="flex min-w-0 flex-1 items-start gap-4 sm:gap-6">
          <OrganizerAvatar displayName={profile.display_name} avatarUrl={profile.avatar_url} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <VerificationBadge status={profile.verification_status} />
              <Badge tone="neutral">{ORGANIZER_KIND_LABELS[profile.kind]}</Badge>
              {scorecard.publishedImpactReportCount > 0 && (
                <Badge tone="brand">{scorecard.publishedImpactReportCount} báo cáo tổng kết</Badge>
              )}
            </div>
            <h1 className="mt-2 text-h1-phone tracking-tight break-words sm:text-h1">{profile.display_name}</h1>
            <p className="mt-2 text-sm break-words text-muted">
              @{profile.handle} · Tham gia từ {formatDate(profile.created_at)}
            </p>
            {bio && <p className="mt-4 max-w-[68ch] break-words whitespace-pre-line text-fg">{bio}</p>}
          </div>
        </div>
        <FollowButton
          following={following}
          count={followerCount}
          signedIn={!!session}
          loginHref={loginHref}
          action={toggleOrganizerFollow.bind(null, profile.handle)}
          className="shrink-0 sm:items-end"
        />
      </header>

      <OrganizerTransparencyScorecard scorecard={scorecard} className="mt-6 sm:mt-8" />

      <div data-organizer-utility-strip className="mt-4 flex flex-wrap items-start gap-2">
        <div data-organizer-dossier-actions className="flex flex-wrap items-center gap-2">
          <ButtonLink
            href={organizerReportHref(profile.handle)}
            variant="secondary"
            size="sm"
            className="max-sm:min-h-11"
          >
            <LedgerIcon aria-hidden />
            <span>Hồ sơ minh bạch A4</span>
          </ButtonLink>
          <a
            href={organizerLedgerCsvHref(profile.handle)}
            download={organizerLedgerCsvFilename(profile.handle)}
            className={buttonClass({ variant: "secondary", size: "sm", className: "max-sm:min-h-11" })}
          >
            <DownloadIcon aria-hidden />
            <span>Tải CSV sổ cái</span>
          </a>
        </div>

        <details
          data-organizer-share-disclosure
          name="organizer-utility-tools"
          className="group/share min-w-0 open:w-full"
        >
          <summary
            className={buttonClass({
              variant: "secondary",
              size: "sm",
              className: "cursor-pointer list-none max-sm:min-h-11 [&::-webkit-details-marker]:hidden",
            })}
          >
            <ShareIcon aria-hidden />
            <span>Chia sẻ</span>
            <ChevronDownIcon
              width={16}
              height={16}
              className="shrink-0 transition-transform duration-150 group-open/share:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="mt-3 border-t border-border pt-4">
            <ShareButtons
              path={organizerProfileHref(profile.handle)}
              title={profile.display_name}
              origin={origin}
              shareText={buildOrganizerProfileShareText(scorecard)}
              surface="organizer_profile"
              organizerCaption={{
                displayName: profile.display_name,
                handle: profile.handle,
                isVerified: profile.verification_status === "verified",
                publicCampaignCount: scorecard.publicCampaignCount,
                liveCampaignCount: scorecard.liveCampaignCount,
                completedCampaignCount: scorecard.completedCampaignCount,
                publishedImpactReportCount: scorecard.publishedImpactReportCount,
                totalVerifiedRaisedVnd: scorecard.totalVerifiedRaisedVnd,
                totalDisbursedVnd: scorecard.totalDisbursedVnd,
                totalUnexplainedOutCount: scorecard.totalUnexplainedOutCount,
                totalUnexplainedOutVnd: Math.max(0, scorecard.totalDisbursedVnd - scorecard.totalExplainedOutVnd),
                disbursementsExplainedPercent: scorecard.disbursementsExplainedPercent,
                excludedNonVndCampaignCount: scorecard.excludedNonVndCampaignCount,
                isTruncated: scorecard.isTruncated,
                limit: ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
                variant: "profile",
                origin,
              }}
              className="max-w-[560px]"
            />
          </div>
        </details>

        <OrganizerEmbedDisclosure
          handle={profile.handle}
          displayName={profile.display_name}
          origin={origin}
          name="organizer-utility-tools"
          className="open:w-full"
        />
      </div>

      {campaigns.length === 0 ? (
        <section className="mt-8 sm:mt-12" aria-label="Chiến dịch công khai">
          <EmptyState
            level={2}
            title="Chưa có chiến dịch công khai nào."
            action={
              <ButtonLink href="/chien-dich" variant="secondary">
                Khám phá chiến dịch
              </ButtonLink>
            }
          >
            Các chiến dịch đã được duyệt của {profile.display_name} sẽ hiển thị tại đây.
          </EmptyState>
        </section>
      ) : (
        <div data-organizer-campaigns className="mt-8 space-y-12 sm:mt-12 lg:space-y-16">
          {liveCampaigns.length > 0 && (
            <CampaignGrid
              id="live-campaigns"
              heading="Đang gây quỹ"
              campaigns={liveCampaigns}
              totals={totals}
              impactReportIds={impactReportIds}
              sponsorMatches={sponsorMatches}
              prioritizeFirst
            />
          )}
          {prelaunchCampaigns.length > 0 && (
            <CampaignGrid
              id="prelaunch-campaigns"
              heading="Sắp ra mắt"
              campaigns={prelaunchCampaigns}
              totals={totals}
              impactReportIds={new Set<string>()}
              prioritizeFirst={liveCampaigns.length === 0}
            />
          )}
          {pastCampaigns.length > 0 && (
            <CampaignGrid
              id="past-campaigns"
              heading="Đã kết thúc"
              campaigns={pastCampaigns}
              totals={totals}
              impactReportIds={impactReportIds}
              prioritizeFirst={liveCampaigns.length === 0 && prelaunchCampaigns.length === 0}
            />
          )}
        </div>
      )}
    </div>
  )
}
