import clsx from "clsx"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { getCampaignBySlug, getPublicOrganizer, isPublicStatus, type PublicCampaign } from "@/lib/campaigns"
import { DECREE_93_MAX_SLUG_LENGTH, formatVndBigInt, parseNonNegativeBigInt } from "@/lib/decree-93-report"
import { parseEmbedOptions } from "@/lib/embed"
import { daysLeft } from "@/lib/format"
import { SLUG_PATTERN } from "@/lib/slug"
import {
  formatSponsorMatchRatio,
  sponsorMatchStatusMeta,
  type PublicCampaignSponsorMatch,
} from "@/lib/sponsor-matching"
import { fetchPublicCampaignSponsorMatchesStrict } from "@/lib/sponsor-matching.server"
import { getMoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const COUNT = new Intl.NumberFormat("vi-VN")

interface CsrEmbedSummary {
  campaignSlug: string
  safeTitle: string
  organizerName: string | null
  organizerVerified: boolean
  sponsorNames: string[]
  roundCount: number
  sharedRatioLabel: string | null
  headlineStatusLabel: string
  headlineStatusTone: BadgeTone
  totalCapVnd: bigint
  verifiedSettledVnd: bigint
  pendingCommitmentVnd: bigint
  totalRemainingCapVnd: bigint
  settledCount: number
  openAccruingCount: number
  awaitingTransferCount: number
  utilizationPercent: number
}

function computeUtilizationPercent(utilizedVnd: bigint, capVnd: bigint): number {
  if (capVnd <= 0n || utilizedVnd <= 0n) return 0
  if (utilizedVnd >= capVnd) return 100
  return Number((utilizedVnd * 100n) / capVnd)
}

function getCampaignTimingState(campaign: PublicCampaign, paymentsStopped: boolean, now: Date) {
  const days = daysLeft(campaign.ends_at, now)
  const expired = days !== null && days <= 0
  const endedOrStopped = campaign.status !== "live" || paymentsStopped || expired
  const notStarted =
    !endedOrStopped &&
    campaign.starts_at !== null &&
    !Number.isNaN(Date.parse(campaign.starts_at)) &&
    new Date(campaign.starts_at).getTime() > now.getTime()
  return { endedOrStopped, notStarted }
}

function summarizeSponsorMatches(
  campaign: PublicCampaign,
  paymentsStopped: boolean,
  organizer: { display_name: string; verification_status: string } | null,
  sponsorMatches: readonly PublicCampaignSponsorMatch[],
  now: Date = new Date()
): CsrEmbedSummary {
  const { endedOrStopped: campaignEndedOrStopped, notStarted: campaignNotStarted } = getCampaignTimingState(
    campaign,
    paymentsStopped,
    now
  )

  let totalCapVnd = 0n
  let verifiedSettledVnd = 0n
  let pendingCommitmentVnd = 0n
  let totalRemainingCapVnd = 0n
  let settledCount = 0
  let openAccruingCount = 0
  let awaitingTransferCount = 0
  let hasOpenActive = false
  let hasScheduledActive = false
  let hasPaused = false
  let hasClosedPendingTransfer = false
  let hasExhaustedActive = false
  let hasClosedActive = false
  let hasUnreconciledFulfilled = false

  const ratioSet = new Set<string>()
  const sponsorNameSet = new Set<string>()
  let singleRoundBadge: { label: string; tone: BadgeTone } | null = null

  for (const match of sponsorMatches) {
    const matchCap = parseNonNegativeBigInt(match.match_cap_vnd)
    const matchedCommitment = parseNonNegativeBigInt(match.matched_commitment_vnd)
    const remainingCap = parseNonNegativeBigInt(match.remaining_cap_vnd)
    const isReconciledSettled = match.status === "fulfilled" && match.verified_amount_vnd !== null
    const roundEnded =
      match.ends_at !== null &&
      !Number.isNaN(Date.parse(match.ends_at)) &&
      new Date(match.ends_at).getTime() <= now.getTime()
    const roundNotStarted =
      !Number.isNaN(Date.parse(match.starts_at)) && new Date(match.starts_at).getTime() > now.getTime()
    const isScheduledActive =
      match.status === "active" &&
      remainingCap > 0n &&
      !campaignEndedOrStopped &&
      !roundEnded &&
      (campaignNotStarted || roundNotStarted)
    const isOpenActive =
      match.status === "active" &&
      remainingCap > 0n &&
      !campaignEndedOrStopped &&
      !campaignNotStarted &&
      !roundEnded &&
      !roundNotStarted
    const isClosedActive = match.status === "active" && remainingCap > 0n && (campaignEndedOrStopped || roundEnded)
    const isOpenPaused = match.status === "paused" && remainingCap > 0n
    const isAccruingOpen = isOpenActive || isScheduledActive || isOpenPaused
    const isExhaustedActive = match.status === "active" && remainingCap <= 0n && match.remaining_cap_known !== false
    const isUnreconciledFulfilled = match.status === "fulfilled" && !isReconciledSettled
    const verifiedSettled = isReconciledSettled ? parseNonNegativeBigInt(match.verified_amount_vnd) : null

    totalCapVnd += matchCap
    if (isReconciledSettled && verifiedSettled !== null) {
      verifiedSettledVnd += verifiedSettled
      settledCount += 1
    } else {
      pendingCommitmentVnd += matchedCommitment
      if (isAccruingOpen) {
        totalRemainingCapVnd += remainingCap
        openAccruingCount += 1
      } else {
        awaitingTransferCount += 1
      }
    }

    if (isOpenActive) hasOpenActive = true
    if (isScheduledActive) hasScheduledActive = true
    if (match.status === "paused") hasPaused = true
    if (match.status === "closed_pending_transfer") hasClosedPendingTransfer = true
    if (isExhaustedActive) hasExhaustedActive = true
    if (isClosedActive) hasClosedActive = true
    if (isUnreconciledFulfilled) hasUnreconciledFulfilled = true

    ratioSet.add(formatSponsorMatchRatio(match.ratio_num, match.ratio_den))
    const safeSponsorName = maskDecree13Text(match.sponsor_name).trim()
    if (safeSponsorName) sponsorNameSet.add(safeSponsorName)

    if (sponsorMatches.length === 1) {
      const baseMeta = sponsorMatchStatusMeta(match.status)
      singleRoundBadge = {
        label: isExhaustedActive
          ? "Đã chạm trần đối ứng"
          : isScheduledActive
            ? "Sắp mở đối ứng"
            : isClosedActive
              ? "Đã kết thúc"
              : isUnreconciledFulfilled
                ? "Chờ đối soát"
                : baseMeta.shortLabel,
        tone:
          isExhaustedActive || isClosedActive
            ? "neutral"
            : isScheduledActive
              ? "info"
              : isUnreconciledFulfilled
                ? "warning"
                : baseMeta.tone,
      }
    }
  }

  let headlineStatusLabel: string
  let headlineStatusTone: BadgeTone
  if (singleRoundBadge) {
    headlineStatusLabel = singleRoundBadge.label
    headlineStatusTone = singleRoundBadge.tone
  } else if (settledCount === sponsorMatches.length) {
    headlineStatusLabel = "Đã đối soát sao kê"
    headlineStatusTone = "brand"
  } else if (hasOpenActive) {
    headlineStatusLabel = "Đang mở đối ứng"
    headlineStatusTone = "brand"
  } else if (hasScheduledActive) {
    headlineStatusLabel = "Sắp mở đối ứng"
    headlineStatusTone = "info"
  } else if (hasPaused) {
    headlineStatusLabel = "Tạm dừng"
    headlineStatusTone = "warning"
  } else if (hasClosedPendingTransfer) {
    headlineStatusLabel = "Chờ chuyển khoản"
    headlineStatusTone = "info"
  } else if (hasExhaustedActive && !hasUnreconciledFulfilled) {
    headlineStatusLabel = "Đã chạm trần đối ứng"
    headlineStatusTone = "neutral"
  } else if (hasClosedActive && !hasUnreconciledFulfilled) {
    headlineStatusLabel = "Đã kết thúc"
    headlineStatusTone = "neutral"
  } else {
    headlineStatusLabel = "Chờ đối soát"
    headlineStatusTone = "warning"
  }

  const utilizedVnd = verifiedSettledVnd + pendingCommitmentVnd

  return {
    campaignSlug: campaign.slug,
    safeTitle: maskDecree13Text(campaign.title),
    organizerName: organizer?.display_name ? maskDecree13Text(organizer.display_name) : null,
    organizerVerified: organizer?.verification_status === "verified",
    sponsorNames: Array.from(sponsorNameSet),
    roundCount: sponsorMatches.length,
    sharedRatioLabel: ratioSet.size === 1 ? (Array.from(ratioSet)[0] ?? null) : null,
    headlineStatusLabel,
    headlineStatusTone,
    totalCapVnd,
    verifiedSettledVnd,
    pendingCommitmentVnd,
    totalRemainingCapVnd,
    settledCount,
    openAccruingCount,
    awaitingTransferCount,
    utilizationPercent: computeUtilizationPercent(utilizedVnd, totalCapVnd),
  }
}

const loadPublicCsrEmbed = cache(async (slug: string): Promise<CsrEmbedSummary | null> => {
  if (typeof slug !== "string" || slug.length === 0 || slug.length > DECREE_93_MAX_SLUG_LENGTH) {
    return null
  }
  if (!SLUG_PATTERN.test(slug)) {
    return null
  }

  // Strictly anonymous client — zero session token, zero service role, zero cookies.
  const db = dbAs()
  const campaign = await getCampaignBySlug(db, slug)
  if (!campaign || !isPublicStatus(campaign.status) || campaign.type !== "give") {
    return null
  }

  const [sponsorMatches, organizer, totals] = await Promise.all([
    fetchPublicCampaignSponsorMatchesStrict(db, campaign.id),
    getPublicOrganizer(db, campaign.id).catch(() => null),
    getMoneyTotals(db, campaign.id).catch(() => null),
  ])

  if (sponsorMatches.length === 0) {
    return null
  }

  const paymentsStopped = totals === null || totals.payments_stopped_at != null
  return summarizeSponsorMatches(campaign, paymentsStopped, organizer, sponsorMatches)
})

function formatSponsorSummary(sponsorNames: readonly string[]): string {
  if (sponsorNames.length === 0) return "Doanh nghiệp đồng hành"
  if (sponsorNames.length === 1) return sponsorNames[0] ?? "Doanh nghiệp đồng hành"
  return `${sponsorNames[0]} và ${COUNT.format(sponsorNames.length - 1)} đơn vị khác`
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  let summary: CsrEmbedSummary | null
  try {
    summary = await loadPublicCsrEmbed((await params).slug)
  } catch {
    return {
      title: "Tác động tài trợ đối ứng",
      robots: { index: false, follow: false },
    }
  }
  if (!summary) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  const ratioSuffix = summary.sharedRatioLabel ? ` ${summary.sharedRatioLabel}` : ""
  return {
    title: `Tác động tài trợ đối ứng${ratioSuffix}: ${summary.safeTitle}`,
    description:
      "Thẻ nhúng theo dõi trực tiếp tiến độ tài trợ đối ứng CSR công khai, tách bạch tiền thực chuyển đã đối soát sao kê và cam kết đang đối ứng trên Give.vn.",
    alternates: { canonical: `/chien-dich/${encodeURIComponent(summary.campaignSlug)}/doi-ung` },
    robots: { index: false, follow: true },
  }
}

/**
 * Clickjacking-safe, chrome-free, strictly read-only Live CSR 1:1 Impact Badge
 * for third-party `<iframe>` embeds (`/embed/doi-ung/[slug]`, DOS/Give#1176).
 *
 * Security, privacy & money invariants:
 * - Zero `getSession()`, zero cookie reads, zero `dbService()`, zero GA4/analytics cookies.
 * - Uses anonymous `dbAs()` ONLY and fails closed (`notFound()`) for non-public
 *   campaigns, non-`give` campaigns, or campaigns with zero public sponsor matches.
 * - Reuses the exact `BigInt` sponsor-match accounting semantics of
 *   `/chien-dich/[slug]/doi-ung` — strictly separating bank-reconciled settled
 *   transfers (`status === "fulfilled" && verified_amount_vnd !== null`) from
 *   pending/open matching commitments and remaining cap.
 * - Zero `<form>` mutations, zero inline VietQR / bank account details, zero donor PII.
 */
export default async function EmbedCsrImpactPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const summary = await loadPublicCsrEmbed((await params).slug)
  if (!summary) notFound()

  const options = parseEmbedOptions(searchParams ? await searchParams : {})
  const origin = siteOrigin() ?? ""
  const certificateUrl = `${origin}/chien-dich/${encodeURIComponent(summary.campaignSlug)}/doi-ung`
  const ratioBadgeLabel = summary.sharedRatioLabel ? `Đối ứng ${summary.sharedRatioLabel}` : "Tài trợ đối ứng"
  const sponsorLine = formatSponsorSummary(summary.sponsorNames)

  return (
    <article
      data-embed-theme={options.theme}
      data-csr-embed-card
      className={clsx(
        "@container/card",
        "flex min-h-screen w-full flex-col overflow-hidden rounded-md border border-border bg-raised text-fg"
      )}
    >
      <div className={clsx("flex min-w-0 flex-1 flex-col justify-between p-3", "@xs/card:p-4")}>
        <div className="min-w-0">
          <div className={clsx("flex items-center justify-between", options.compact ? "gap-1.5" : "gap-2")}>
            <div
              className={clsx(
                "flex min-w-0 items-center",
                options.compact ? "gap-1 overflow-hidden" : "flex-wrap gap-1.5"
              )}
            >
              <Badge tone="brand" size="sm" icon={<SparkIcon width={14} height={14} className="shrink-0" />}>
                {ratioBadgeLabel}
              </Badge>
              <Badge tone={summary.headlineStatusTone} size="sm" data-csr-embed-status>
                {summary.headlineStatusLabel}
              </Badge>
            </div>
            <span className="shrink-0 text-sm font-bold text-primary">Give.vn</span>
          </div>

          <h1
            className={clsx(
              "mt-2 font-semibold break-words text-fg",
              options.compact ? "truncate text-base" : ["line-clamp-2 text-base", "@2xs/card:text-h3"]
            )}
          >
            {summary.safeTitle}
          </h1>

          <p className="mt-1 flex min-w-0 items-center gap-1 text-sm text-muted">
            <span className="truncate" data-csr-embed-sponsors>
              Tài trợ bởi <strong className="font-medium text-fg">{sponsorLine}</strong>
              {!options.compact && summary.organizerName ? ` · ${summary.organizerName}` : ""}
            </span>
            {!options.compact && summary.organizerVerified && (
              <CheckIcon
                width={16}
                height={16}
                className="shrink-0 text-primary"
                role="img"
                aria-hidden={false}
                aria-label="Đơn vị tổ chức đã xác minh"
              />
            )}
          </p>
        </div>

        <div className={clsx("mt-auto", options.compact ? "pt-2" : "pt-3")}>
          <ProgressBar percent={summary.utilizationPercent} size="sm" label="Tỷ lệ hạn mức đối ứng đã sử dụng" />

          {options.compact ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate tabular-nums">
                  <span
                    data-csr-embed-verified
                    className={clsx(
                      "text-base font-bold",
                      summary.verifiedSettledVnd > 0n ? "text-primary" : "text-fg"
                    )}
                  >
                    {formatVndBigInt(summary.verifiedSettledVnd)}
                  </span>{" "}
                  <span className="text-sm text-muted">đã đối soát</span>
                </p>
                <p className="truncate text-sm text-muted tabular-nums">
                  <span data-csr-embed-pending>Đang đối ứng {formatVndBigInt(summary.pendingCommitmentVnd)}</span>
                  {" · "}
                  <span data-csr-embed-remaining>Còn lại {formatVndBigInt(summary.totalRemainingCapVnd)}</span>
                </p>
              </div>

              <a
                href={certificateUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-csr-embed-certificate-link
                className={buttonClass({
                  variant: "primary",
                  size: "sm",
                  className: "shrink-0 whitespace-nowrap",
                })}
              >
                Xem chứng nhận
                <span className="sr-only"> (mở thẻ mới)</span>
              </a>
            </div>
          ) : (
            <>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-2 @sm/card:grid-cols-3">
                <div className="min-w-0">
                  <dt className="truncate text-xs font-medium text-muted">Thực chuyển đã đối soát</dt>
                  <dd
                    data-csr-embed-verified
                    className={clsx(
                      "mt-0.5 truncate text-base font-bold tabular-nums",
                      summary.verifiedSettledVnd > 0n ? "text-primary" : "text-fg"
                    )}
                  >
                    {formatVndBigInt(summary.verifiedSettledVnd)}
                  </dd>
                </div>

                <div className="min-w-0">
                  <dt className="truncate text-xs font-medium text-muted">Cam kết đang đối ứng</dt>
                  <dd data-csr-embed-pending className="mt-0.5 truncate text-base font-bold text-fg tabular-nums">
                    {formatVndBigInt(summary.pendingCommitmentVnd)}
                  </dd>
                </div>

                <div className="col-span-2 min-w-0 @sm/card:col-span-1">
                  <dt className="truncate text-xs font-medium text-muted">Hạn mức còn lại</dt>
                  <dd data-csr-embed-remaining className="mt-0.5 truncate text-base font-bold text-fg tabular-nums">
                    {formatVndBigInt(summary.totalRemainingCapVnd)}
                  </dd>
                  <p className="truncate text-xs text-muted tabular-nums" data-csr-embed-cap>
                    Tổng trần {formatVndBigInt(summary.totalCapVnd)}
                  </p>
                </div>
              </dl>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                <p className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-xs text-muted">
                  <ShieldIcon width={14} height={14} className="shrink-0 text-primary" />
                  <span className="truncate">Give.vn không giữ tiền · đối soát sao kê mở</span>
                </p>

                <a
                  href={certificateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-csr-embed-certificate-link
                  className={buttonClass({
                    variant: "primary",
                    size: "sm",
                    className: "shrink-0 whitespace-nowrap",
                  })}
                >
                  Xem chứng nhận đối ứng
                  <span className="sr-only"> (mở thẻ mới)</span>
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </article>
  )
}
