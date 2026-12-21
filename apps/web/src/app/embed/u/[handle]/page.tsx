import clsx from "clsx"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { VerificationBadge } from "@/components/badges"
import { OrganizerAvatar } from "@/components/OrganizerAvatar"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { siteOrigin } from "@/lib/auth/origin"
import { isPublicStatus } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { buildOrganizerOutboundUrl, parseOrganizerEmbedOptions } from "@/lib/organizer-embed"
import { organizerProfileHref } from "@/lib/organizer-handle"
import {
  getPublicOrganizerProfile,
  listOrganizerPublicCampaigns,
  ORGANIZER_KIND_LABELS,
  type PublicOrganizerProfile,
} from "@/lib/organizer-profile"
import { computeOrganizerScorecard, ORGANIZER_SCORECARD_CAMPAIGN_LIMIT } from "@/lib/organizer-scorecard"
import { listMoneyTotals, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"
import { listPublishedImpactReportCampaignIds } from "@/lib/transparency"

export const dynamic = "force-dynamic"

const loadPublicEmbedOrganizer = cache(async (rawHandle: string): Promise<PublicOrganizerProfile | null> => {
  // Reject URLs containing leading/trailing or internal whitespace (e.g., %20).
  if (rawHandle !== rawHandle.trim() || /\s/.test(rawHandle)) return null
  return getPublicOrganizerProfile(dbAs(), rawHandle)
})

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const profile = await loadPublicEmbedOrganizer((await params).handle)
  if (!profile) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }
  return {
    title: `Hồ sơ minh bạch ${profile.display_name}`,
    description: `Hồ sơ minh bạch của ${profile.display_name} trên Give.`,
    alternates: { canonical: organizerProfileHref(profile.handle) },
    robots: { index: false, follow: false },
  }
}

/**
 * Clickjacking-safe, chrome-free, strictly read-only Verified Organizer
 * Transparency Widget for third-party `<iframe>` embeds
 * (`/embed/u/[handle]`, DOS/Give#418).
 *
 * Security & privacy invariants:
 * - Uses anonymous `dbAs()` ONLY (zero `getSession()`, zero cookies, zero `dbService()`).
 * - Zero `<form>` mutations and zero PII (`legal_name`, `phone`, `email`,
 *   `user_id`, or receiving accounts never reach this page).
 * - Matches `computeOrganizerScorecard` math (excludes pre-launch/non-public
 *   campaigns, excludes `other_in`, caps explained % at 99% whenever any
 *   unexplained outflow remains).
 */
export default async function EmbedOrganizerPage({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const profile = await loadPublicEmbedOrganizer((await params).handle)
  if (!profile) notFound()

  const options = parseOrganizerEmbedOptions(searchParams ? await searchParams : {})
  const db = dbAs()
  const campaigns = await listOrganizerPublicCampaigns(db, profile.handle)
  const publicCampaignIds = campaigns.filter((c) => isPublicStatus(c.status)).map((c) => c.id)

  const [totals, impactReportIds] =
    publicCampaignIds.length > 0
      ? await Promise.all([
          listMoneyTotals(db, publicCampaignIds),
          listPublishedImpactReportCampaignIds(db, publicCampaignIds).catch(() => new Set<string>()),
        ])
      : [new Map<string, MoneyTotals>(), new Set<string>()]

  const scorecard = computeOrganizerScorecard(campaigns, totals, impactReportIds, {
    campaignLimitReached: campaigns.length >= ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
  })

  const outboundUrl = buildOrganizerOutboundUrl(profile.handle, { origin: siteOrigin() })
  const explainedPercent = scorecard.disbursementsExplainedPercent
  const explainedLabel = explainedPercent !== null ? `${explainedPercent}%` : "—"
  const explainedValueClass =
    explainedPercent === null ? "text-muted" : explainedPercent === 100 ? "text-primary" : "text-warning"

  const footerNote =
    scorecard.totalUnexplainedOutCount > 0
      ? `Còn ${scorecard.totalUnexplainedOutCount} khoản chưa giải trình`
      : scorecard.publicCampaignCount === 0
        ? "Chưa có chiến dịch mở gây quỹ"
        : scorecard.isTruncated
          ? `Tổng hợp từ ${ORGANIZER_SCORECARD_CAMPAIGN_LIMIT} chiến dịch gần nhất`
          : "Số liệu cập nhật từ sao kê công khai trên Give"

  return (
    <article
      data-embed-theme={options.theme}
      className={clsx(
        "@container/card",
        "flex min-h-screen w-full flex-col overflow-hidden rounded-md border border-border bg-raised text-fg"
      )}
    >
      <div className={clsx("flex min-w-0 flex-1 flex-col justify-between p-3", "@xs/card:p-4")}>
        <div className={clsx("flex min-w-0 gap-3", options.compact ? "items-center" : "items-start")}>
          <OrganizerAvatar displayName={profile.display_name} avatarUrl={profile.avatar_url} size="md" />
          <div className="min-w-0 flex-1">
            <div className={clsx("flex items-center justify-between", options.compact ? "gap-1" : "gap-2")}>
              <div
                className={clsx(
                  "flex min-w-0 items-center",
                  options.compact ? "gap-1 overflow-hidden" : "flex-wrap gap-1 @xs/card:gap-2"
                )}
              >
                <VerificationBadge status={profile.verification_status} />
                <Badge tone="neutral">{ORGANIZER_KIND_LABELS[profile.kind]}</Badge>
              </div>
              <span className="shrink-0 text-sm font-bold text-primary">Give</span>
            </div>

            {options.compact ? (
              <div className="mt-1 flex min-w-0 items-baseline gap-2">
                <h1 className="truncate text-base font-semibold text-fg">{profile.display_name}</h1>
                <span className="hidden shrink-0 text-sm text-muted @sm/card:inline">@{profile.handle}</span>
              </div>
            ) : (
              <>
                <h1 className="mt-1 truncate text-base font-semibold text-fg @sm/card:text-h3">
                  {profile.display_name}
                </h1>
                <p className="truncate text-sm text-muted">@{profile.handle}</p>
              </>
            )}
          </div>
        </div>

        {options.compact ? (
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 @xs/card:gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate">
                <span className="text-base figure" data-embed-metric="verified-raised">
                  {formatVnd(scorecard.totalVerifiedRaisedVnd)}
                </span>{" "}
                <span className="text-sm text-muted">qua sao kê</span>
              </p>
              <p className="truncate text-sm text-muted tabular-nums">
                Giải trình{" "}
                <span
                  className={clsx("font-semibold", explainedValueClass)}
                  data-embed-metric="disbursements-explained"
                >
                  {explainedLabel}
                </span>
                {" · "}
                <span data-embed-metric="public-campaigns">{scorecard.publicCampaignCount}</span> chiến dịch
                {" · "}
                <span data-embed-metric="impact-reports">{scorecard.publishedImpactReportCount}</span> báo cáo
              </p>
            </div>
            <a
              href={outboundUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass({
                variant: "primary",
                size: "sm",
                className: "shrink-0 whitespace-nowrap",
              })}
            >
              Xem hồ sơ
              <span className="sr-only"> (mở thẻ mới)</span>
            </a>
          </div>
        ) : (
          <>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border pt-2 @xs/card:gap-x-4 @sm/card:mt-3 @sm/card:gap-y-2 @sm/card:pt-3 @md/card:grid-cols-4">
              <div className="min-w-0">
                <dt className="truncate text-sm text-muted">Tổng qua sao kê</dt>
                <dd className="truncate text-base font-bold text-fg tabular-nums" data-embed-metric="verified-raised">
                  {formatVnd(scorecard.totalVerifiedRaisedVnd)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="truncate text-sm text-muted">Chi đã giải trình</dt>
                <dd
                  className={clsx("truncate text-base font-bold tabular-nums", explainedValueClass)}
                  data-embed-metric="disbursements-explained"
                >
                  {explainedLabel}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="truncate text-sm text-muted">Chiến dịch công khai</dt>
                <dd className="truncate text-base font-bold text-fg tabular-nums" data-embed-metric="public-campaigns">
                  {scorecard.publicCampaignCount}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="truncate text-sm text-muted">Báo cáo tổng kết</dt>
                <dd className="truncate text-base font-bold text-fg tabular-nums" data-embed-metric="impact-reports">
                  {scorecard.publishedImpactReportCount}
                </dd>
              </div>
            </dl>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 @sm/card:mt-3 @sm/card:gap-3 @sm/card:pt-3">
              <p
                className={clsx(
                  "min-w-0 flex-1 truncate text-sm",
                  scorecard.totalUnexplainedOutCount > 0 ? "font-medium text-warning" : "text-muted"
                )}
              >
                {footerNote}
              </p>
              <a
                href={outboundUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass({
                  variant: "primary",
                  size: "sm",
                  className: "shrink-0 whitespace-nowrap",
                })}
              >
                Xem hồ sơ minh bạch
                <span className="sr-only"> (mở thẻ mới)</span>
              </a>
            </div>
          </>
        )}
      </div>
    </article>
  )
}
