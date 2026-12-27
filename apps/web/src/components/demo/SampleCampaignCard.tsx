import Link from "next/link"
import { ViewTransition } from "react"

import { TypeBadge } from "@/components/badges"
import { sanitizeViewTransitionToken } from "@/components/CampaignCard"
import { SampleProjectCover } from "@/components/demo/SampleProjectCover"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { CheckIcon } from "@/components/ui/icons"
import { demoCampaignHref, type DemoCampaignCardDataset } from "@/lib/demo-campaign-cards"
import { formatVnd, progressPercent } from "@/lib/format"
import { cn } from "@/lib/utils"

const SAMPLE_TITLE_MARKER = "(Dự án mẫu)"
const TRAILING_SAMPLE_MARKER_RE = /\s*\(Dự án mẫu\)\s*$/

/**
 * Splits a trailing `(Dự án mẫu)` marker out of a sample campaign title so
 * `line-clamp-2` truncates only the project name while the sample marker stays
 * 100% visible across narrow phone and tablet viewports (DOS/Give#1401).
 */
export function splitSampleTitle(shortTitle: string): { title: string; sampleMarker: string | null } {
  const trimmed = shortTitle.trim()
  if (!TRAILING_SAMPLE_MARKER_RE.test(trimmed)) {
    return { title: trimmed, sampleMarker: null }
  }
  const baseTitle = trimmed.replace(TRAILING_SAMPLE_MARKER_RE, "").trim()
  return baseTitle ? { title: baseTitle, sampleMarker: SAMPLE_TITLE_MARKER } : { title: trimmed, sampleMarker: null }
}

function sanitizeSampleCustomIdent(raw: string): string {
  const token = sanitizeViewTransitionToken(raw)
  return /^[0-9]/.test(token) || token.startsWith("--") ? `vt-${token}` : token
}

/** Canonical shared-element `view-transition-name` for a sample campaign cover (`sample-cover-<slug>`). */
export function sampleCoverTransitionName(slug: string): string {
  return `sample-cover-${sanitizeViewTransitionToken(slug)}`
}

/**
 * Sample campaign card matching `CampaignCard.tsx` (DESIGN.md 6) for the 0-DB
 * fallback showcases on `/` and `/chien-dich` (DOS/Give#536 & #671).
 *
 * - Single-destination stretched-link `<article>` (modern-web-guidance `card`).
 * - Authentic local editorial photography via `SampleProjectCover`.
 * - Each project's title carries `(Dự án mẫu)` directly and routes to
 *   `/trai-nghiem/<slug>` with zero real-money transfer risk.
 */
export function SampleCampaignCard({
  dataset,
  headingLevel = 3,
  priority,
  sizes,
  viewTransition = true,
  id,
  className,
}: {
  dataset: DemoCampaignCardDataset
  headingLevel?: 2 | 3
  /** Loads the cover eagerly (above the fold). */
  priority?: boolean
  sizes?: string
  /** Shared-element ViewTransition morph for the sample cover (`false` disables, string overrides). */
  viewTransition?: boolean | string
  id?: string
  className?: string
}) {
  const { overview } = dataset
  const { title, sampleMarker } = splitSampleTitle(overview.shortTitle)
  const isGive = overview.type === "give"
  const percent = progressPercent(overview.totalResourcesVnd, overview.goalVnd)
  const href = demoCampaignHref(overview.slug)
  const Heading = headingLevel === 2 ? "h2" : "h3"

  const rawMetaParts = [
    `${overview.supportersCount} ${isGive ? "người ủng hộ" : "người đồng hành"}`,
    overview.daysRemainingLabel,
    overview.badgeHighlight,
  ]
  const seenMetaKeys = new Set<string>()
  const metaParts: string[] = []
  for (const part of rawMetaParts) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const key = trimmed.toLocaleLowerCase("vi-VN")
    if (seenMetaKeys.has(key)) continue
    seenMetaKeys.add(key)
    metaParts.push(trimmed)
  }

  const coverTransitionName =
    viewTransition === false
      ? null
      : typeof viewTransition === "string" && viewTransition.trim()
        ? sanitizeSampleCustomIdent(viewTransition)
        : sampleCoverTransitionName(overview.slug)

  const coverTrack = (
    <SampleProjectCover
      slug={overview.slug}
      alt={overview.shortTitle}
      priority={priority}
      sizes={sizes}
      className={cn(
        "rounded-t-md [&_img]:transition-transform [&_img]:duration-300 [&_img]:ease-out",
        "motion-safe:[&_img]:group-hover:scale-[1.02] motion-reduce:[&_img]:transition-none"
      )}
    />
  )

  return (
    <article
      id={id}
      data-ring-box
      data-sample-card={overview.slug}
      data-cover-transition={coverTransitionName ?? undefined}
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
          <div className={cn("flex min-w-0 flex-wrap items-center gap-2 px-3 pt-3", "@xs/card:px-4 @xs/card:pt-4")}>
            <TypeBadge type={overview.type} />
            {overview.hasSponsorMatch && <Badge tone="brand">CSR 1:1</Badge>}
          </div>
        </div>
        <Heading className="min-w-0">
          <Link
            href={href}
            className={cn(
              "block min-h-11 transition-colors duration-150 group-hover:text-primary motion-reduce:transition-none",
              "after:absolute after:inset-0 after:z-[1] after:rounded-md after:content-['']",
              "outline-none focus:outline-none focus-visible:outline-none",
              "focus-visible:after:outline-solid",
              "focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
            )}
          >
            <span className={cn("@container/card", "block")}>
              <span
                data-sample-title-text
                className={cn(
                  "mt-1 line-clamp-2 px-3 text-base font-semibold break-words",
                  "@2xs/card:text-h3",
                  "@xs/card:mt-2 @xs/card:px-4"
                )}
              >
                {title}
              </span>
              {sampleMarker && (
                <>
                  {" "}
                  <span
                    data-sample-title-marker
                    className={cn("mt-1 block px-3 text-sm font-semibold break-words", "@xs/card:px-4")}
                  >
                    {sampleMarker}
                  </span>
                </>
              )}
            </span>
          </Link>
        </Heading>
        <div className={cn("@container/card", "pointer-events-none relative z-10")}>
          <p
            className={cn(
              "mt-1 flex min-w-0 items-center gap-2 px-3 text-sm text-muted",
              "@xs/card:mt-2 @xs/card:px-4"
            )}
          >
            <span className="truncate">{overview.organizerName}</span>
            <CheckIcon
              width={16}
              height={16}
              className="shrink-0 text-primary"
              role="img"
              aria-hidden={false}
              aria-label="Tổ chức đã xác minh"
            />
          </p>
        </div>
      </div>
      <div className={cn("@container/card", "flex flex-col justify-center")}>
        <div className={cn("px-3 pt-2", "@xs/card:px-4 @xs/card:pt-3")}>
          <ProgressBar percent={percent} size="sm" label={`Tiến độ ${overview.shortTitle}: ${percent}%`} />
        </div>
      </div>
      <div className="@container/card">
        <p className={cn("px-3 pt-2 text-sm tabular-nums", "@2xs/card:text-base", "@xs/card:px-4 @xs/card:pt-3")}>
          <span className="figure">{formatVnd(overview.totalResourcesVnd)}</span>{" "}
          <span className="text-muted">
            {isGive ? "đã nhận" : "đã cam kết"} · {percent}%
          </span>
        </p>
      </div>
      <div className="@container/card">
        <p className={cn("px-3 pt-1 pb-3 text-sm text-muted tabular-nums", "@xs/card:px-4 @xs/card:pb-4")}>
          {metaParts.join(" · ")}
        </p>
      </div>
    </article>
  )
}
