import Image from "next/image"
import Link from "next/link"
import { ViewTransition } from "react"

import { TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { Badge } from "@/components/ui/Badge"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { CheckIcon, SparkIcon } from "@/components/ui/icons"
import { isPublicStatus, STATUS_LABELS, type DisplayOptions, type ListedCampaign } from "@/lib/campaigns"
import { publicCoverUrl } from "@/lib/cover-urls"
import { daysLeft, formatDate, formatVnd, progressPercent } from "@/lib/format"
import { isNavigableOrganizerHandle, organizerProfileHref } from "@/lib/organizer-handle"
import type { PublicSponsorMatchBadge } from "@/lib/sponsor-matching"
import { cn } from "@/lib/utils"

const RESERVED_TRANSITION_NAMES = new Set([
  "none",
  "auto",
  "match-element",
  "initial",
  "inherit",
  "unset",
  "revert",
  "revert-layer",
])

/** Sanitizes an arbitrary slug/ID into an ASCII CSS `<custom-ident>` token safe for `view-transition-name`. */
export function sanitizeViewTransitionToken(raw: string): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (!cleaned || RESERVED_TRANSITION_NAMES.has(cleaned.toLowerCase())) return "item"
  return cleaned
}

function sanitizeCustomTransitionIdent(raw: string): string {
  const token = sanitizeViewTransitionToken(raw)
  return /^[0-9]/.test(token) || token.startsWith("--") ? `vt-${token}` : token
}

/** Canonical shared-element `view-transition-name` for a campaign cover (`campaign-cover-<slug>`). */
export function campaignCoverTransitionName(slug: string): string {
  return `campaign-cover-${sanitizeViewTransitionToken(slug)}`
}

/**
 * Campaign card for discovery and the home page (DESIGN.md 6, public
 * campaigns only: the cover goes through the public media route). A 16:9
 * cover, then the type label, a two-line title, the organizer's display name
 * with a verified check, the progress bar, one line of figures and one meta
 * line (time left, or the status once the campaign has ended); no
 * description and no category. The organizer comes from
 * give.public_campaign_organizers (listPublicCampaigns); a card without one
 * leaves the line out. `raised` and `people` come from give.public_campaigns
 * (lib/statement.ts). The whole card is one link named by the title, with
 * subtle motion-safe hover depth and diacritic-safe title hover styling.
 */
export function CampaignCard({
  campaign,
  raised = 0,
  people,
  priority,
  headingLevel = 3,
  hasImpactReport = false,
  isRealtimeReconciled = false,
  sponsorMatch = null,
  lastStatementAt = null,
  viewTransition,
  id,
  className,
}: {
  campaign: ListedCampaign
  raised?: number
  /** Supporters (give) or backers (back); left out of the meta line when unknown. */
  people?: number
  /** Loads the cover eagerly (above the fold). */
  priority?: boolean
  headingLevel?: 2 | 3
  /** Shows a trust badge when the campaign has a published closing impact report (DOS/Give#314). */
  hasImpactReport?: boolean
  /** Shows a non-interactive realtime (<60s) reconciliation badge when active Tingee link exists (DOS/Give#879). */
  isRealtimeReconciled?: boolean
  /** Shows a compact non-interactive 1:1 corporate sponsor matching badge when an active public match exists (DOS/Give#901). */
  sponsorMatch?: PublicSponsorMatchBadge | null
  /**
   * Verified bank statement import timestamp from give.public_campaign_statement_freshness
   * (DOS/Give#318). Strictly suppressed on non-public statuses (including pre-launch `approved`).
   */
  lastStatementAt?: string | null
  /**
   * Controls React 19 `<ViewTransition>` shared-element morphing on Track 1 cover (DOS/Give#759).
   * Defaults to `true` on discovery/category grids (`id` set), primary strips (`priority` not `false`),
   * and standalone cards, while automatically opting out secondary multi-strip occurrences
   * (`priority={false}` without `id`) so pages like `/` never emit duplicate `view-transition-name`s.
   */
  viewTransition?: boolean | string
  id?: string
  className?: string
}) {
  const percent = progressPercent(raised, campaign.goal_amount)
  const days = daysLeft(campaign.ends_at)
  const options: Partial<DisplayOptions> = campaign.display_options ?? {}
  const showProgress = options.progress_bar !== false
  const organizer = campaign.organizer
  const isGive = campaign.type === "give"
  const prelaunch = campaign.status === "approved"
  const Heading = headingLevel === 2 ? "h2" : "h3"
  const validStartsAt = campaign.starts_at && !Number.isNaN(Date.parse(campaign.starts_at)) ? campaign.starts_at : null
  const validLastStatementAt =
    isPublicStatus(campaign.status) && lastStatementAt && !Number.isNaN(Date.parse(lastStatementAt))
      ? lastStatementAt
      : null
  const showRealtimeBadge = isPublicStatus(campaign.status) && isRealtimeReconciled
  const showSponsorMatchBadge =
    isGive && campaign.status === "live" && (days === null || days > 0) && Boolean(sponsorMatch?.isActive)
  const meta = prelaunch
    ? validStartsAt
      ? [`Mở ngày ${formatDate(validStartsAt)}`]
      : []
    : [
        options.backers_count !== false && people !== undefined
          ? `${people} ${isGive ? "người ủng hộ" : "người đồng hành"}`
          : null,
        campaign.status !== "live"
          ? STATUS_LABELS[campaign.status]
          : options.time_remaining !== false && days !== null
            ? days > 0
              ? `Còn ${days} ngày`
              : "Đã hết hạn"
            : null,
      ].filter(Boolean)

  const enableTransition = viewTransition ?? (Boolean(id) || priority !== false)
  const coverTransitionName =
    enableTransition === false
      ? null
      : typeof enableTransition === "string" && enableTransition.trim()
        ? sanitizeCustomTransitionIdent(enableTransition)
        : campaignCoverTransitionName(campaign.slug)

  const coverTrack = (
    <div
      data-view-transition={coverTransitionName ?? undefined}
      className="relative aspect-video overflow-hidden rounded-t-md bg-surface"
    >
      {campaign.cover?.storage_path ? (
        <Image
          src={publicCoverUrl(campaign.cover.storage_path)}
          alt=""
          fill
          priority={priority}
          fetchPriority={priority ? "high" : undefined}
          loading={priority ? undefined : "lazy"}
          sizes="(min-width: 1024px) 384px, (min-width: 640px) calc(50vw - 36px), calc(100vw - 32px)"
          className={cn(
            "object-cover transition-transform duration-300 ease-out",
            "motion-safe:group-hover:scale-[1.02] motion-reduce:transition-none"
          )}
        />
      ) : (
        <CoverPlaceholder type={campaign.type} />
      )}
    </div>
  )

  return (
    <article
      id={id}
      data-ring-box
      className={cn(
        "group relative row-span-5 grid min-w-0 grid-rows-subgrid gap-y-0 overflow-hidden card",
        "transition-[border-color,box-shadow,transform] duration-200 ease-out",
        "hover:border-[var(--border-strong,var(--text-muted))]",
        "hover:shadow-[var(--shadow-card-hover,0_8px_24px_-6px_rgb(15_23_42/0.08))]",
        "motion-safe:hover:-translate-y-0.5 motion-reduce:transition-none",
        className
      )}
    >
      {coverTransitionName ? (
        <ViewTransition name={coverTransitionName} share="give-cover-morph" default="none">
          {coverTrack}
        </ViewTransition>
      ) : (
        coverTrack
      )}
      <div className="flex min-w-0 flex-col">
        <div className="@container/card">
          <div className={cn("flex flex-wrap items-center gap-2 px-3 pt-3", "@xs/card:px-4 @xs/card:pt-4")}>
            <TypeBadge type={campaign.type} />
            {prelaunch ? (
              <Badge tone="info">Sắp ra mắt</Badge>
            ) : (
              <>
                {showSponsorMatchBadge && (
                  <Badge
                    tone="brand"
                    icon={<SparkIcon width={14} height={14} className="shrink-0" />}
                    data-sponsor-match-badge
                  >
                    {`Đối ứng ${sponsorMatch?.ratioLabel || "1:1"}`}
                  </Badge>
                )}
                {showRealtimeBadge && <RealtimeReconcileBadge />}
                {hasImpactReport && <Badge tone="brand">Có báo cáo tổng kết</Badge>}
              </>
            )}
          </div>
        </div>
        <Heading className="min-w-0">
          <Link
            href={`/chien-dich/${campaign.slug}`}
            className={cn(
              "block transition-colors duration-150 group-hover:text-primary",
              "group-has-[[data-organizer-link]:hover]:text-fg motion-reduce:transition-none",
              "after:absolute after:inset-0 after:z-[1] after:rounded-md after:content-['']",
              "outline-none focus:outline-none focus-visible:outline-none",
              "focus-visible:after:outline-solid",
              "focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
            )}
          >
            <span className={cn("@container/card", "block")}>
              <span
                className={cn(
                  "mt-1 line-clamp-2 px-3 text-base font-semibold break-words",
                  "@2xs/card:text-h3",
                  "@xs/card:mt-2 @xs/card:px-4"
                )}
              >
                {campaign.title}
              </span>
            </span>
          </Link>
        </Heading>
        {organizer && (
          <div className={cn("@container/card", "pointer-events-none relative z-10")}>
            <p
              className={cn(
                "mt-1 flex min-w-0 items-center gap-2 px-3 text-sm text-muted",
                "@xs/card:mt-2 @xs/card:px-4"
              )}
            >
              {isNavigableOrganizerHandle(organizer.handle) ? (
                <Link
                  href={organizerProfileHref(organizer.handle)}
                  data-organizer-link
                  className={cn(
                    "pointer-events-auto relative z-10 truncate rounded text-muted",
                    "underline-offset-4 transition-colors duration-150",
                    "hover:text-fg hover:underline hover:decoration-border/70",
                    "outline-none focus:outline-none",
                    "focus-visible:outline-solid",
                    "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  )}
                >
                  {organizer.display_name}
                </Link>
              ) : (
                <span className="truncate">{organizer.display_name}</span>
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
          </div>
        )}
      </div>
      {!prelaunch && showProgress ? (
        <div className={cn("@container/card", "flex flex-col justify-center")}>
          <div className={cn("px-3 pt-2", "@xs/card:px-4 @xs/card:pt-3")}>
            <ProgressBar percent={percent} size="sm" />
          </div>
        </div>
      ) : (
        <div aria-hidden="true" className="min-h-0" />
      )}
      <div className="@container/card">
        {prelaunch ? (
          <p className={cn("px-3 pt-2 text-sm tabular-nums", "@2xs/card:text-base", "@xs/card:px-4 @xs/card:pt-3")}>
            <span className="text-muted">Mục tiêu </span>
            <span className="figure">{formatVnd(campaign.goal_amount)}</span>
          </p>
        ) : (
          <p className={cn("px-3 pt-2 text-sm tabular-nums", "@2xs/card:text-base", "@xs/card:px-4 @xs/card:pt-3")}>
            <span className="figure">{formatVnd(raised)}</span>{" "}
            <span className="text-muted">
              {isGive ? "đã nhận" : "đã cam kết"}
              {showProgress && ` · ${percent}%`}
            </span>
          </p>
        )}
      </div>
      <div className="@container/card">
        <div className={cn("px-3 pt-1 pb-3", "@xs/card:px-4 @xs/card:pb-4")}>
          {meta.length > 0 && <p className="text-sm text-muted tabular-nums">{meta.join(" · ")}</p>}
          {validLastStatementAt && (
            <p className={cn("text-sm text-primary tabular-nums", meta.length > 0 && "mt-1")}>
              Sao kê mới nhất: {formatDate(validLastStatementAt)}
            </p>
          )}
        </div>
      </div>
    </article>
  )
}
