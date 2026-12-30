import clsx from "clsx"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { VerificationBadge } from "@/components/badges"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { isPublicStatus, type OrganizerKind, type VerificationStatus } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { organizerReportHref } from "@/lib/organizer-dossier"
import { parseOrganizerEmbedOptions } from "@/lib/organizer-embed"
import { isNavigableOrganizerHandle } from "@/lib/organizer-handle"
import { getPublicOrganizerProfile, listOrganizerPublicCampaigns, ORGANIZER_KIND_LABELS } from "@/lib/organizer-profile"
import { computeOrganizerScorecard, ORGANIZER_SCORECARD_CAMPAIGN_LIMIT } from "@/lib/organizer-scorecard"
import {
  sanitizeTrustBadgeDisplayName,
  sanitizeTrustBadgeHandle,
  sanitizeTrustBadgeOrigin,
} from "@/lib/organizer-trust-badge"
import { listMoneyTotals, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const COUNT = new Intl.NumberFormat("vi-VN")

interface PublicOrganizerBadgeSummary {
  readonly handle: string
  readonly safeDisplayName: string
  readonly kind: OrganizerKind
  readonly verificationStatus: VerificationStatus
  readonly isVerified: boolean
  readonly publicCampaignCount: number
  readonly totalVerifiedRaisedVnd: number
  readonly disbursementsExplainedPercent: number | null
  readonly isTruncated: boolean
}

function parseCanonicalEmbedBadgeHandle(rawHandle: string): string | null {
  if (!isNavigableOrganizerHandle(rawHandle)) return null
  return sanitizeTrustBadgeHandle(rawHandle)
}

const loadPublicOrganizerBadge = cache(async (rawHandle: string): Promise<PublicOrganizerBadgeSummary | null> => {
  const canonicalHandle = parseCanonicalEmbedBadgeHandle(rawHandle)
  if (!canonicalHandle) return null

  // Strictly anonymous client: zero session token, zero service role, zero cookies.
  const db = dbAs()
  const profile = await getPublicOrganizerProfile(db, canonicalHandle)
  if (!profile) return null

  const safeHandle = sanitizeTrustBadgeHandle(profile.handle)
  if (!safeHandle) return null

  const campaigns = await listOrganizerPublicCampaigns(db, safeHandle)
  const publicCampaignIds = campaigns.filter((c) => isPublicStatus(c.status)).map((c) => c.id)

  const totals =
    publicCampaignIds.length > 0 ? await listMoneyTotals(db, publicCampaignIds) : new Map<string, MoneyTotals>()

  const scorecard = computeOrganizerScorecard(campaigns, totals, new Set<string>(), {
    campaignLimitReached: campaigns.length >= ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
  })

  const isVerified = profile.verification_status === "verified"
  const scrubbedName = sanitizeTrustBadgeDisplayName(profile.display_name, isVerified)
  const safeDisplayName = scrubbedName || `@${safeHandle}`

  return {
    handle: safeHandle,
    safeDisplayName,
    kind: profile.kind,
    verificationStatus: profile.verification_status,
    isVerified,
    publicCampaignCount: scorecard.publicCampaignCount,
    totalVerifiedRaisedVnd: scorecard.totalVerifiedRaisedVnd,
    disbursementsExplainedPercent: scorecard.disbursementsExplainedPercent,
    isTruncated: scorecard.isTruncated,
  }
})

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  let badge: PublicOrganizerBadgeSummary | null
  try {
    badge = await loadPublicOrganizerBadge((await params).handle)
  } catch {
    return {
      title: "Huy hiệu minh bạch",
      robots: { index: false, follow: false },
    }
  }

  if (!badge) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  return {
    title: `Huy hiệu minh bạch: ${badge.safeDisplayName}`,
    description: `Huy hiệu minh bạch trực tuyến của ${badge.safeDisplayName} (@${badge.handle}) trên Give.vn.`,
    alternates: { canonical: organizerReportHref(badge.handle) },
    robots: { index: false, follow: false },
  }
}

/**
 * Clickjacking-safe, chrome-free, strictly read-only Live Organizer
 * Transparency Badge widget for third-party `<iframe>` embeds
 * (`/embed/ho-so/[handle]`, Give v107C, DOS/Give#1459).
 *
 * Security, privacy (Decree 13/2023) & money invariants:
 * - Compatible with opaque-origin iframe sandboxing
 *   (`sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"`,
 *   without `allow-same-origin` or `allow-forms`) so Next.js streaming
 *   boundaries and `error.tsx` retry work without granting origin/cookie access.
 * - Strictly anonymous `dbAs()` ONLY (zero `getSession()`, zero cookies,
 *   zero `dbService()`, zero AI calls, zero `<form>` mutations).
 * - Strict canonical handle validation (`isNavigableOrganizerHandle` +
 *   `sanitizeTrustBadgeHandle` blocking PII digit runs -> `notFound()`).
 * - Scrubs display names against Decree 13 PII and strips spoofed
 *   "Đã xác minh" claims when `verification_status !== "verified"`.
 * - Honest `computeOrganizerScorecard` accounting (excludes non-public/draft
 *   campaigns, excludes `other_in`, caps explained % at 99% whenever any
 *   unexplained outflow remains).
 */
export default async function EmbedOrganizerBadgePage({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const badge = await loadPublicOrganizerBadge((await params).handle)
  if (!badge) notFound()

  const options = parseOrganizerEmbedOptions(searchParams ? await searchParams : {})
  const canonicalOrigin = sanitizeTrustBadgeOrigin(siteOrigin())
  const reportUrl = `${canonicalOrigin}${organizerReportHref(badge.handle)}`
  const checkerUrl = `${canonicalOrigin}/kiem-tra`

  const explainedPercent = badge.disbursementsExplainedPercent
  const explainedLabel = explainedPercent !== null ? `${explainedPercent}%` : "chưa có khoản chi"
  const explainedClass =
    explainedPercent === null ? "text-muted" : explainedPercent === 100 ? "text-primary" : "text-warning"

  const campaignCountText =
    badge.publicCampaignCount > 0
      ? badge.isTruncated
        ? `${COUNT.format(badge.publicCampaignCount)}+ chiến dịch công khai`
        : `${COUNT.format(badge.publicCampaignCount)} chiến dịch công khai`
      : "Chưa có chiến dịch công khai"

  const showHandleSubline = badge.safeDisplayName !== `@${badge.handle}`

  return (
    <article
      data-embed-theme={options.theme}
      data-embed-organizer-badge
      className={clsx(
        "@container/card",
        "flex min-h-dvh w-full flex-col overflow-hidden rounded-md border border-border bg-raised text-fg"
      )}
    >
      <div
        className={clsx(
          "flex min-w-0 flex-1 flex-col justify-between",
          options.compact ? "gap-2 p-3" : "gap-3 p-3 @xs/card:p-4"
        )}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
            <ShieldIcon width={20} height={20} />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div
                className={clsx(
                  "flex min-w-0 items-center",
                  options.compact ? "gap-1 overflow-hidden" : "flex-wrap gap-2"
                )}
              >
                <VerificationBadge status={badge.verificationStatus} />
                <Badge tone="neutral">{ORGANIZER_KIND_LABELS[badge.kind]}</Badge>
              </div>
              <span className="shrink-0 text-sm font-bold text-primary">Give.vn</span>
            </div>

            <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-2">
              <h1 className="min-w-0 truncate text-base font-semibold text-fg @sm/card:text-h3">
                {badge.safeDisplayName}
              </h1>
              {showHandleSubline && <p className="truncate text-sm text-muted">@{badge.handle}</p>}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-3 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg tabular-nums" data-badge-metric="public-campaigns">
              {campaignCountText}
            </p>
            {badge.publicCampaignCount > 0 ? (
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-muted tabular-nums">
                <span>
                  <span className="font-semibold text-fg" data-badge-metric="verified-raised">
                    {formatVnd(badge.totalVerifiedRaisedVnd)}
                  </span>{" "}
                  qua sao kê
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  giải trình{" "}
                  <span className={clsx("font-semibold", explainedClass)} data-badge-metric="disbursements-explained">
                    {explainedLabel}
                  </span>
                </span>
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted">Sao kê đối chiếu công khai trên Give.vn</p>
            )}
          </div>

          <a
            href={reportUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-embed-organizer-report-link
            className={buttonClass({
              variant: "primary",
              size: "sm",
              className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
            })}
          >
            Xem hồ sơ minh bạch
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-sm text-muted">
          <a
            href={checkerUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-embed-organizer-checker-link
            className="hit-area inline-flex items-center font-medium whitespace-nowrap text-muted underline decoration-border transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Đối chiếu tại give.vn/kiem-tra
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
          {!options.compact && <span className="hidden truncate @sm/card:inline">Give.vn không giữ tiền · 0% phí</span>}
        </footer>
      </div>
    </article>
  )
}
