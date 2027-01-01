import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { StatusBadge, TypeBadge, VerificationBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { OrganizerAvatar } from "@/components/OrganizerAvatar"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { EmptyState } from "@/components/ui/EmptyState"
import { CheckIcon, ClockIcon, DownloadIcon } from "@/components/ui/icons"
import { PageHeader } from "@/components/ui/PageHeader"
import { SkeletonList } from "@/components/ui/Skeleton"
import { requireSession, type Session } from "@/lib/auth/session"
import { isPublicPrelaunch, isPublicStatus } from "@/lib/campaigns"
import { publicCoverUrl } from "@/lib/cover-urls"
import {
  countFollowingWorkbenchByStatus,
  filterAndSortFollowedCampaigns,
  filterFollowedOrganizers,
  FOLLOWING_WORKBENCH_STATUS_LABELS,
  followingExportFilename,
  followingExportHref,
  followingWorkbenchHref,
  hasActiveFollowingFilters,
  isClosingSoon,
  loadFollowingWorkbenchData,
  parseFollowingWorkbenchFilters,
  type FollowingWorkbenchData,
  type FollowingWorkbenchFilters,
} from "@/lib/following-workbench"
import { daysLeft, formatDate, formatVnd, progressPercent } from "@/lib/format"
import { isNavigableOrganizerHandle, organizerProfileHref } from "@/lib/organizer-handle"
import { ORGANIZER_KIND_LABELS } from "@/lib/organizer-profile"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"

import { unfollowFollowedCampaign, unfollowFollowedOrganizer } from "./actions"
import { FollowingFilterBar } from "./FollowingFilterBar"
import { FollowingSummaryStrip } from "./FollowingSummaryStrip"
import { FollowingUpdatesStream } from "./FollowingUpdatesStream"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Đang theo dõi",
  robots: { index: false, follow: false },
}

const PAGE_DESCRIPTION = "Theo dõi tiến độ, hạn đóng và cập nhật mới nhất từ chiến dịch bạn quan tâm."

/**
 * Supporter Followed Organizers & Campaign Watchlist Command Center 2.0
 * (`/quan-ly/theo-doi`, DOS/Give#478).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Sanitizes allowlisted query params before passing `returnPath` to `requireSession`
 *   and redirects rejected/expired JWTs (`isSessionRejected`) to `/auth/login?return_path=...`.
 * - Enforces `isNavigableOrganizerHandle` everywhere (KPI counts, search, links, unfollow).
 * - Quick links to `/chien-dich/[slug]/cap-nhat` and `/chien-dich/[slug]/bao-cao` render ONLY
 *   for `isPublicStatus` campaigns (never pre-launch teasers, drafts, suspended, or cancelled).
 */
export default async function MyFollowingPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseFollowingWorkbenchFilters(searchParams ? await searchParams : {})
  const returnPath = followingWorkbenchHref(filters)
  const session = await requireSession(returnPath)

  return (
    <MePage section="following">
      <Suspense
        fallback={
          <>
            <PageHeader title="Đang theo dõi">{PAGE_DESCRIPTION}</PageHeader>
            <SkeletonList label="Đang tải danh sách đang theo dõi…" />
          </>
        }
      >
        <FollowingCommandCenter session={session} filters={filters} returnPath={returnPath} />
      </Suspense>
    </MePage>
  )
}

async function FollowingCommandCenter({
  session,
  filters,
  returnPath,
}: {
  session: Session
  filters: FollowingWorkbenchFilters
  returnPath: string
}) {
  const db = dbAs(session.accessToken)
  const now = new Date()
  let data: FollowingWorkbenchData
  try {
    data = await loadFollowingWorkbenchData(db, { now })
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const { campaigns, visibleOrganizers, updatesStream, impactReportCampaignIds, summary } = data

  if (campaigns.length === 0 && visibleOrganizers.length === 0) {
    return (
      <>
        <PageHeader title="Đang theo dõi">{PAGE_DESCRIPTION}</PageHeader>
        <EmptyState
          level={2}
          title="Bạn chưa theo dõi chiến dịch hay người tổ chức nào."
          action={<ButtonLink href="/chien-dich">Khám phá chiến dịch</ButtonLink>}
        >
          Theo dõi chiến dịch sắp mở, chiến dịch đang gây quỹ hoặc người tổ chức yêu thích để cập nhật kịp thời tại đây.
        </EmptyState>
      </>
    )
  }

  const activeFilters = hasActiveFollowingFilters(filters)
  const exportHref = followingExportHref(filters)
  const exportFilename = followingExportFilename(filters, now)

  const campaignsForStatusCounts = filterAndSortFollowedCampaigns(campaigns, { ...filters, status: "all" }, now)
  const statusCounts = countFollowingWorkbenchByStatus(campaignsForStatusCounts, now)
  const filteredCampaigns = filterAndSortFollowedCampaigns(campaigns, filters, now)
  const filteredOrganizers = filterFollowedOrganizers(visibleOrganizers, filters.q)

  const maskedQuery = filters.q ? maskPrintableCampaignQuery(filters.q).trim() : ""
  const emptyCampaignTitle = maskedQuery
    ? `Không tìm thấy chiến dịch khớp “${maskedQuery}”.`
    : filters.status !== "all"
      ? `Không có chiến dịch nào ở mục “${FOLLOWING_WORKBENCH_STATUS_LABELS[filters.status]}”.`
      : "Không có chiến dịch nào khớp bộ lọc hiện tại."

  return (
    <>
      <PageHeader
        title="Đang theo dõi"
        actions={
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>{activeFilters ? "Tải CSV đang lọc" : "Tải CSV đang theo dõi"}</span>
          </a>
        }
      >
        {PAGE_DESCRIPTION}
      </PageHeader>

      <div className="min-w-0 space-y-6 sm:space-y-8">
        <FollowingSummaryStrip summary={summary} filters={filters} />

        <section aria-label="Bộ lọc và tìm kiếm danh sách đang theo dõi" className="min-w-0">
          <FollowingFilterBar filters={filters} statusCounts={statusCounts} hasCampaigns={campaigns.length > 0} />
        </section>

        {campaigns.length > 0 && (
          <section aria-labelledby="followed-campaigns-heading" className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="followed-campaigns-heading" className="text-h2">
                Chiến dịch đang theo dõi{" "}
                <span className="font-normal text-muted tabular-nums">
                  ({activeFilters ? `${filteredCampaigns.length}/${campaigns.length}` : campaigns.length})
                </span>
              </h2>
              {campaigns.length >= 100 && (
                <p className="text-sm text-muted">Hiển thị 100 chiến dịch theo dõi mới nhất.</p>
              )}
            </div>

            {filteredCampaigns.length === 0 ? (
              <EmptyState
                level={3}
                title={emptyCampaignTitle}
                action={
                  <ButtonLink href="/quan-ly/theo-doi" variant="secondary">
                    Xem tất cả chiến dịch
                  </ButtonLink>
                }
              >
                Thử từ khóa khác, chọn trạng thái khác hoặc xóa bộ lọc để xem toàn bộ chiến dịch bạn đang theo dõi.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-border card">
                {filteredCampaigns.map((campaign) => {
                  const publicLiveOrEnded = isPublicStatus(campaign.status)
                  const publicPrelaunch = isPublicPrelaunch(campaign, now)
                  const prelaunch = publicPrelaunch || campaign.status === "approved"
                  const canShowPublicCover = Boolean(
                    campaign.cover_storage_path && (publicLiveOrEnded || publicPrelaunch)
                  )
                  const percent = publicLiveOrEnded
                    ? progressPercent(campaign.received_amount, campaign.goal_amount)
                    : 0
                  const validEndsAt =
                    campaign.ends_at && !Number.isNaN(Date.parse(campaign.ends_at)) ? campaign.ends_at : null
                  const validStartsAt =
                    campaign.starts_at && !Number.isNaN(Date.parse(campaign.starts_at)) ? campaign.starts_at : null
                  const days = campaign.status === "live" && validEndsAt ? daysLeft(validEndsAt, now) : null
                  const closingSoon = isClosingSoon(campaign, now)
                  const hasImpactReport = publicLiveOrEnded && impactReportCampaignIds.has(campaign.campaign_id)
                  const validHandle = isNavigableOrganizerHandle(campaign.organizer_handle)
                    ? campaign.organizer_handle
                    : null

                  return (
                    <li
                      key={campaign.campaign_id}
                      className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-6"
                    >
                      <div className="flex min-w-0 flex-1 gap-4">
                        <div className="relative hidden aspect-[16/9] w-32 shrink-0 overflow-hidden rounded bg-surface sm:block">
                          {canShowPublicCover && campaign.cover_storage_path ? (
                            <Image
                              src={publicCoverUrl(campaign.cover_storage_path)}
                              alt=""
                              fill
                              sizes="128px"
                              className="object-cover"
                            />
                          ) : (
                            <CoverPlaceholder type={campaign.type} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <TypeBadge type={campaign.type} />
                            {publicPrelaunch ? (
                              <Badge tone="info" wrap>
                                Sắp ra mắt
                              </Badge>
                            ) : (
                              <StatusBadge status={campaign.status} />
                            )}
                            {campaign.has_supported && (
                              <Badge tone="brand" wrap>
                                Đã ủng hộ
                              </Badge>
                            )}
                            {closingSoon && (
                              <Badge tone="warning" wrap icon={<ClockIcon width={16} height={16} />}>
                                Sắp hết hạn
                              </Badge>
                            )}
                            {hasImpactReport && (
                              <Badge tone="brand" wrap>
                                Có báo cáo tổng kết
                              </Badge>
                            )}
                          </div>
                          <h3 className="mt-2 text-h3 break-words">
                            <Link
                              href={`/chien-dich/${campaign.slug}`}
                              className="relative z-10 text-fg hover:text-primary hover:underline"
                            >
                              {campaign.title}
                            </Link>
                          </h3>
                          {(campaign.organizer_display_name || validHandle) && (
                            <p className="mt-3 flex min-w-0 items-center gap-2 text-sm text-muted">
                              {validHandle ? (
                                <Link
                                  href={organizerProfileHref(validHandle)}
                                  className="hit-area min-w-0 text-muted underline-offset-4 hover:text-fg hover:underline"
                                >
                                  <span className="block truncate">
                                    {campaign.organizer_display_name ?? `@${validHandle}`}
                                  </span>
                                </Link>
                              ) : (
                                <span className="truncate">{campaign.organizer_display_name}</span>
                              )}
                              {campaign.organizer_verification_status === "verified" && (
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
                          )}
                          {publicLiveOrEnded ? (
                            <div className="mt-3 max-w-md space-y-2">
                              <ProgressBar percent={percent} size="sm" />
                              <p className="text-sm">
                                <span className="font-semibold text-fg tabular-nums">
                                  {formatVnd(campaign.received_amount)}
                                </span>{" "}
                                <span className="text-muted">
                                  {campaign.type === "give" ? "đã nhận" : "đã cam kết"} / mục tiêu{" "}
                                  <span className="tabular-nums">{formatVnd(campaign.goal_amount)}</span> · {percent}%
                                </span>
                              </p>
                              {days !== null && (
                                <p className="text-sm text-muted">{days > 0 ? `Còn ${days} ngày` : "Đã hết hạn"}</p>
                              )}
                            </div>
                          ) : prelaunch ? (
                            <p className="mt-2 text-sm text-muted">
                              Mục tiêu{" "}
                              <span className="font-semibold text-fg tabular-nums">
                                {formatVnd(campaign.goal_amount)}
                              </span>
                              {validStartsAt && ` · Mở ngày ${formatDate(validStartsAt)}`}
                            </p>
                          ) : null}

                          {publicLiveOrEnded && (
                            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                              <Link
                                href={`/chien-dich/${campaign.slug}/cap-nhat`}
                                className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
                              >
                                Cập nhật<span className="sr-only">{`: ${campaign.title}`}</span>
                              </Link>
                              <Link
                                href={`/chien-dich/${campaign.slug}/bao-cao`}
                                className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
                              >
                                {hasImpactReport ? "Báo cáo tổng kết" : "Báo cáo minh bạch"}
                                <span className="sr-only">{`: ${campaign.title}`}</span>
                              </Link>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-3">
                        <ActionForm action={unfollowFollowedCampaign}>
                          <input type="hidden" name="campaign_id" value={campaign.campaign_id} />
                          <input type="hidden" name="campaign_slug" value={campaign.slug} />
                          <SubmitButton className={buttonClass({ variant: "secondary" })}>
                            Bỏ theo dõi<span className="sr-only">{`: ${campaign.title}`}</span>
                          </SubmitButton>
                        </ActionForm>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        <FollowingUpdatesStream stream={updatesStream} />

        {visibleOrganizers.length > 0 && (
          <section aria-labelledby="followed-organizers-heading" className="space-y-4">
            <h2 id="followed-organizers-heading" className="text-h2">
              Người tổ chức đang theo dõi{" "}
              <span className="font-normal text-muted tabular-nums">
                ({filters.q ? `${filteredOrganizers.length}/${visibleOrganizers.length}` : visibleOrganizers.length})
              </span>
            </h2>
            {filteredOrganizers.length === 0 ? (
              <EmptyState
                level={3}
                title={
                  maskedQuery
                    ? `Không tìm thấy người tổ chức khớp “${maskedQuery}”.`
                    : "Không tìm thấy người tổ chức nào khớp bộ lọc hiện tại."
                }
                action={
                  <ButtonLink
                    href={followingWorkbenchHref({
                      status: filters.status,
                      type: filters.type,
                      supported: filters.supported,
                      sort: filters.sort,
                    })}
                    variant="secondary"
                  >
                    Xóa từ khóa tìm kiếm
                  </ButtonLink>
                }
              >
                Thử tìm bằng tên hiển thị hoặc handle khác của người tổ chức bạn đang theo dõi.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-border card">
                {filteredOrganizers.map((organizer) => (
                  <li
                    key={organizer.handle}
                    className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-4">
                      <OrganizerAvatar
                        displayName={organizer.display_name}
                        avatarUrl={organizer.avatar_url}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <VerificationBadge status={organizer.verification_status} />
                          <Badge tone="neutral" wrap>
                            {ORGANIZER_KIND_LABELS[organizer.kind]}
                          </Badge>
                        </div>
                        <h3 className="mt-2 text-h3 break-words">
                          <Link
                            href={organizerProfileHref(organizer.handle)}
                            className="text-fg hover:text-primary hover:underline"
                          >
                            {organizer.display_name}
                          </Link>
                        </h3>
                        <p className="mt-1 text-sm text-muted">
                          @{organizer.handle}
                          {organizer.followed_at &&
                            !Number.isNaN(Date.parse(organizer.followed_at)) &&
                            ` · Theo dõi từ ${formatDate(organizer.followed_at)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-3">
                      <ActionForm action={unfollowFollowedOrganizer}>
                        <input type="hidden" name="handle" value={organizer.handle} />
                        <SubmitButton className={buttonClass({ variant: "secondary" })}>
                          Bỏ theo dõi<span className="sr-only">{`: ${organizer.display_name}`}</span>
                        </SubmitButton>
                      </ActionForm>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </>
  )
}
