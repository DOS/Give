import type { ReactNode } from "react"

import { ChevronDownIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

export interface CampaignDisclosureProps {
  /** Stable identifier for styling hooks and automated tests. */
  slot: string
  /** Plain-Vietnamese summary label (never wrap a heading inside `<summary>`). */
  title: string
  /** Optional item count rendered cleanly beside the label. */
  count?: number
  /** Expand by default (e.g. when viewing paginated comments/wishes or prefilled `?amount=`). */
  defaultOpen?: boolean
  className?: string
  children: ReactNode
}

/**
 * Calm native SSR `<details>` disclosure for secondary sections on `/chien-dich/[slug]`
 * and `/trai-nghiem/[slug]` (DOS/Give#1032).
 *
 * - Zero JavaScript required to expand/collapse; animates smoothly via `globals.css`
 *   `interpolate-size: allow-keywords` + `::details-content`.
 * - Keeps all inner semantic HTML and SEO text server-rendered and findable in-page.
 * - Uses a hairline top divider instead of a bordered box to prevent nested `.card .card`.
 * - Forces content visible in `@media print` so printed pages lose zero content.
 */
export function CampaignDisclosure({
  slot,
  title,
  count,
  defaultOpen = false,
  className,
  children,
}: CampaignDisclosureProps) {
  return (
    <details
      data-campaign-disclosure={slot}
      open={defaultOpen || undefined}
      className={cn(
        "group min-w-0 border-t border-border pt-4",
        "print:[&::details-content]:opacity-100 print:[&::details-content]:[block-size:auto] print:[&::details-content]:[content-visibility:visible]",
        className
      )}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded py-2 text-h3 text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="break-words">{title}</span>
          {typeof count === "number" && count > 0 && (
            <span className="text-sm font-medium text-muted tabular-nums">({count})</span>
          )}
        </span>
        <ChevronDownIcon
          width={20}
          height={20}
          aria-hidden="true"
          className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none print:hidden"
        />
      </summary>
      <div className="pt-4 pb-2">{children}</div>
    </details>
  )
}
