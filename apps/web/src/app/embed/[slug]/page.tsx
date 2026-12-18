import clsx from "clsx"
import type { Metadata } from "next"
import Image from "next/image"
import { notFound } from "next/navigation"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, LedgerIcon, SparkIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import {
  getCampaignBySlug,
  getPublicOrganizer,
  isPublicCampaignVisible,
  isPublicStatus,
  type DisplayOptions,
} from "@/lib/campaigns"
import { publicCoverUrl } from "@/lib/cover-urls"
import { buildCampaignOutboundUrl, parseEmbedOptions } from "@/lib/embed"
import { daysLeft, formatDate, formatVnd, progressPercent } from "@/lib/format"
import { SLUG_PATTERN } from "@/lib/slug"
import {
  formatSponsorMatchRatio,
  listPublicCampaignSponsorMatches,
  type PublicCampaignSponsorMatch,
} from "@/lib/sponsor-matching"
import { getMoneyTotals, raisedAmount } from "@/lib/statement"
import { dbAs, dbService } from "@/lib/supabase"
import { isTingeeConfigured } from "@/server/channels/tingee/config"
import { hasCampaignRealtimeReconcile } from "@/server/channels/tingee/public-status"

export const dynamic = "force-dynamic"

async function loadPublicEmbedCampaign(slug: string) {
  if (!SLUG_PATTERN.test(slug) || slug.length > 80) return null
  const db = dbAs()
  const campaign = await getCampaignBySlug(db, slug)
  if (!campaign || !isPublicCampaignVisible(campaign)) return null
  return { campaign, db }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const loaded = await loadPublicEmbedCampaign((await params).slug)
  if (!loaded) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }
  const { campaign } = loaded
  return {
    title: campaign.title,
    ...(campaign.summary ? { description: campaign.summary } : {}),
    alternates: { canonical: `/chien-dich/${encodeURIComponent(campaign.slug)}` },
    robots: { index: false, follow: false },
  }
}

async function loadCampaignRealtimeReconcile(publicCampaignId: string): Promise<boolean> {
  if (!isTingeeConfigured()) return false
  try {
    return await hasCampaignRealtimeReconcile(dbService(), publicCampaignId)
  } catch (error: unknown) {
    console.error("embed page: realtime reconciliation status lookup failed", error)
    return false
  }
}

/**
 * Clickjacking-safe, chrome-free, strictly read-only campaign widget for
 * third-party `<iframe>` embeds (`/embed/[slug]`, DOS/Give#335 & DOS/Give#903).
 *
 * Security invariants:
 * - Zero `getSession()`, zero cookie reads, zero GA4/analytics cookies.
 * - Campaign, organizer, totals, and public sponsor match reads use anonymous
 *   `dbAs()` ONLY.
 * - Safe-Mode-gated realtime (`<60s`) status calls `hasCampaignRealtimeReconcile`
 *   via `dbService()` ONLY after verifying `isPublicStatus` and
 *   `isTingeeConfigured()`, returning a boolean only and failing closed on error.
 * - Zero `<form>` mutations, zero inline VietQR / bank transfer details.
 * - Pre-launch (`approved`) teasers NEVER call `getMoneyTotals`,
 *   `hasCampaignRealtimeReconcile`, or `listPublicCampaignSponsorMatches`, and
 *   NEVER render raised/goal amounts, progress bars, or `/sao-ke` links.
 */
export default async function EmbedCampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const loaded = await loadPublicEmbedCampaign((await params).slug)
  if (!loaded) notFound()
  const { campaign, db } = loaded

  const options = parseEmbedOptions(searchParams ? await searchParams : {})
  const publicStatus = isPublicStatus(campaign.status)
  const isGive = campaign.type === "give"

  const [organizer, totals, isRealtimeReconciled, sponsorMatches] = await Promise.all([
    getPublicOrganizer(db, campaign.id).catch(() => null),
    publicStatus ? getMoneyTotals(db, campaign.id).catch(() => null) : Promise.resolve(null),
    publicStatus ? loadCampaignRealtimeReconcile(campaign.id) : Promise.resolve(false),
    publicStatus && isGive
      ? listPublicCampaignSponsorMatches(db, campaign.id).catch(() => [] as PublicCampaignSponsorMatch[])
      : Promise.resolve([] as PublicCampaignSponsorMatch[]),
  ])

  const origin = siteOrigin() ?? ""
  const outboundUrl = buildCampaignOutboundUrl(campaign.slug, {
    origin,
    ref: options.ref,
  })
  const statementOutboundUrl = publicStatus ? `${origin}/chien-dich/${encodeURIComponent(campaign.slug)}/sao-ke` : null
  const coverSrc = campaign.cover?.storage_path ? publicCoverUrl(campaign.cover.storage_path) : null
  const displayOptions: Partial<DisplayOptions> = campaign.display_options ?? {}
  const showProgress = displayOptions.progress_bar !== false
  const showBackers = displayOptions.backers_count !== false
  const showTime = displayOptions.time_remaining !== false

  const hasTotals = publicStatus && totals !== null
  const raised = hasTotals ? raisedAmount(totals, campaign.type) : 0
  const percent = hasTotals ? progressPercent(raised, campaign.goal_amount) : 0
  const people = hasTotals ? (isGive ? totals.supporters_count : totals.backers_count) : null
  const now = new Date()
  const days = publicStatus ? daysLeft(campaign.ends_at, now) : null
  const notStarted =
    campaign.starts_at !== null &&
    !Number.isNaN(Date.parse(campaign.starts_at)) &&
    new Date(campaign.starts_at).getTime() > now.getTime()
  const expired = days !== null && days <= 0
  const canSupportNow = publicStatus && campaign.status === "live" && !expired && !notStarted
  const paymentsStopped = totals?.payments_stopped_at != null
  const activeSponsorMatch =
    canSupportNow && !paymentsStopped
      ? (sponsorMatches.find((match) => match.status === "active" && match.remaining_cap_vnd > 0) ?? null)
      : null
  const validStartsAt = campaign.starts_at && !Number.isNaN(Date.parse(campaign.starts_at)) ? campaign.starts_at : null

  const metaParts = publicStatus
    ? options.compact
      ? []
      : [
          hasTotals ? `Mục tiêu ${formatVnd(campaign.goal_amount)}` : null,
          hasTotals && showBackers && people !== null
            ? `${people} ${isGive ? "người ủng hộ" : "người đồng hành"}`
            : null,
          campaign.status === "live" && showTime && days !== null
            ? days > 0
              ? `Còn ${days} ngày`
              : "Đã hết hạn"
            : null,
        ].filter(Boolean)
    : []

  const ctaLabel = canSupportNow ? "Ủng hộ ngay" : "Xem chi tiết"

  return (
    <article
      data-embed-theme={options.theme}
      className={clsx(
        "@container/card",
        "flex min-h-screen w-full flex-col overflow-hidden rounded-md border border-border bg-raised text-fg"
      )}
    >
      <div className={clsx("flex min-w-0 flex-1 flex-col justify-between p-3", "@xs/card:p-4")}>
        <div className="flex min-w-0 items-start gap-3">
          {coverSrc && (
            <div
              className={clsx(
                "relative hidden shrink-0 overflow-hidden rounded bg-surface",
                "@sm/card:block",
                options.compact ? "aspect-video w-24" : ["aspect-video w-28", "@md/card:w-36"]
              )}
            >
              <Image
                src={coverSrc}
                alt={campaign.cover?.alt ?? campaign.title}
                fill
                sizes={options.compact ? "96px" : "144px"}
                className="object-cover"
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className={clsx("flex items-center justify-between", options.compact ? "gap-1" : "gap-2")}>
              <div
                className={clsx(
                  "flex min-w-0 items-center",
                  options.compact ? "gap-1 overflow-hidden" : "flex-wrap gap-1 @xs/card:gap-2"
                )}
              >
                <TypeBadge type={campaign.type} />
                {publicStatus ? <StatusBadge status={campaign.status} /> : <Badge tone="info">Sắp ra mắt</Badge>}
                {isRealtimeReconciled && (
                  <RealtimeReconcileBadge className={options.compact ? "hidden @sm/card:inline-flex" : undefined} />
                )}
                {activeSponsorMatch && (
                  <Badge
                    tone="brand"
                    size="sm"
                    icon={<SparkIcon width={16} height={16} className="shrink-0" />}
                    data-sponsor-match-badge
                    className={options.compact ? "hidden @sm/card:inline-flex" : undefined}
                  >
                    Đối ứng {formatSponsorMatchRatio(activeSponsorMatch.ratio_num, activeSponsorMatch.ratio_den)}
                  </Badge>
                )}
              </div>
              <span className="shrink-0 text-sm font-bold text-primary">Give</span>
            </div>
            <h1
              className={clsx(
                "mt-2 font-semibold break-words text-fg",
                options.compact ? "truncate text-base" : ["line-clamp-2 text-base", "@2xs/card:text-h3"]
              )}
            >
              {campaign.title}
            </h1>
            {organizer && (
              <p className="mt-1 flex min-w-0 items-center gap-1 text-sm text-muted">
                <span className="truncate">{organizer.display_name}</span>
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
            )}
          </div>
        </div>

        <div className={clsx("mt-auto", options.compact ? "pt-2" : "pt-3")}>
          {publicStatus ? (
            <>
              {hasTotals && showProgress && <ProgressBar percent={percent} size="sm" />}
              <div
                className={clsx(
                  "flex flex-wrap items-center justify-between",
                  options.compact ? "gap-2" : "gap-3",
                  hasTotals && showProgress && "mt-2"
                )}
              >
                <div className="min-w-0 flex-1">
                  {hasTotals ? (
                    <p className="truncate">
                      <span className={clsx("figure", options.compact ? "text-base" : "text-lg")}>
                        {formatVnd(raised)}
                      </span>{" "}
                      <span className="text-sm text-muted tabular-nums">
                        {isGive ? "đã nhận" : "đã cam kết"}
                        {showProgress && ` · ${percent}%`}
                      </span>
                    </p>
                  ) : (
                    <p className="truncate text-sm font-semibold text-fg tabular-nums">
                      Mục tiêu {formatVnd(campaign.goal_amount)}
                    </p>
                  )}
                  {metaParts.length > 0 && (
                    <p className="truncate text-sm text-muted tabular-nums">{metaParts.join(" · ")}</p>
                  )}
                </div>
                <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
                  {statementOutboundUrl && (
                    <a
                      href={statementOutboundUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-embed-statement-link
                      className={buttonClass({
                        variant: "secondary",
                        size: options.compact ? "sm" : "md",
                        className: clsx(
                          "shrink-0 whitespace-nowrap",
                          !options.compact && "px-3 text-sm @sm/card:px-4 @sm/card:text-base"
                        ),
                      })}
                    >
                      {!options.compact && <LedgerIcon width={20} height={20} className="hidden @sm/card:inline" />}
                      Sao kê công khai
                      <span className="sr-only"> (mở thẻ mới)</span>
                    </a>
                  )}
                  <a
                    href={outboundUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-embed-cta-link
                    className={buttonClass({
                      variant: "primary",
                      size: options.compact ? "sm" : "md",
                      className: clsx(
                        "shrink-0 whitespace-nowrap",
                        !options.compact && "px-3 text-sm @sm/card:px-4 @sm/card:text-base"
                      ),
                    })}
                  >
                    {ctaLabel}
                    <span className="sr-only"> (mở thẻ mới)</span>
                  </a>
                </div>
              </div>
            </>
          ) : (
            <div className={clsx("flex items-center justify-between gap-3", !options.compact && "flex-wrap")}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-fg">Sắp ra mắt</p>
                <p className="truncate text-sm text-muted">
                  {validStartsAt ? `Dự kiến mở ngày ${formatDate(validStartsAt)}` : "Chiến dịch sắp mở nhận ủng hộ"}
                </p>
              </div>
              <a
                href={outboundUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-embed-cta-link
                className={buttonClass({
                  variant: "primary",
                  size: options.compact ? "sm" : "md",
                  className: "shrink-0 whitespace-nowrap",
                })}
              >
                {ctaLabel}
                <span className="sr-only"> (mở thẻ mới)</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </article>
  )
}
