"use client"

import { useEffect, useRef, type ReactNode } from "react"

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
  /** Incrementing signal to programmatically re-open and scroll into view. */
  openSignal?: number
  className?: string
  children?: ReactNode
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false
}

function findHashTargetInside(root: HTMLElement, hash: string): HTMLElement | null {
  if (!hash || hash.length < 2 || !hash.startsWith("#")) return null
  let rawId = hash.slice(1)
  try {
    rawId = decodeURIComponent(rawId)
  } catch {
    // Keep raw fragment if malformed percent-encoding.
  }
  if (!rawId) return null
  const target = document.getElementById(rawId)
  if (!target) return null
  return root.contains(target) || target.contains(root) ? target : null
}

/**
 * Calm native SSR `<details>` disclosure for secondary sections on `/chien-dich/[slug]`
 * and `/trai-nghiem/[slug]` (DOS/Give#1032).
 *
 * - Zero JavaScript required to expand/collapse; animates smoothly via `globals.css`
 *   `interpolate-size: allow-keywords` + `::details-content`.
 * - Keeps all inner semantic HTML and SEO text server-rendered and findable in-page.
 * - Uses a hairline top divider instead of a bordered box to prevent nested `.card .card`.
 * - Forces content visible in `@media print` via both CSS `::details-content` and a
 *   progressive `beforeprint` / `afterprint` open-restore enhancer for older browsers.
 * - Automatically expands when a URL hash (`#hoi-dap`, `#binh-luan`, `#tuong-loi-chuc`, etc.)
 *   targets an element inside this disclosure.
 */
export function CampaignDisclosure({
  slot,
  title,
  count,
  defaultOpen = false,
  openSignal,
  className,
  children,
}: CampaignDisclosureProps) {
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const wasClosedBeforePrintRef = useRef(false)

  useEffect(() => {
    const details = detailsRef.current
    if (!details) return

    const openIfHashMatches = () => {
      const target = findHashTargetInside(details, window.location.hash)
      if (!target) return
      details.open = true
      if (typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" })
      }
    }

    openIfHashMatches()

    const onBeforePrint = () => {
      if (!details.open) {
        wasClosedBeforePrintRef.current = true
        details.open = true
      }
    }
    const onAfterPrint = () => {
      if (wasClosedBeforePrintRef.current) {
        wasClosedBeforePrintRef.current = false
        details.open = false
      }
    }

    window.addEventListener("hashchange", openIfHashMatches)
    window.addEventListener("beforeprint", onBeforePrint)
    window.addEventListener("afterprint", onAfterPrint)
    return () => {
      window.removeEventListener("hashchange", openIfHashMatches)
      window.removeEventListener("beforeprint", onBeforePrint)
      window.removeEventListener("afterprint", onAfterPrint)
    }
  }, [])

  useEffect(() => {
    if (!openSignal) return
    const details = detailsRef.current
    if (!details) return
    details.open = true
    if (typeof details.scrollIntoView === "function") {
      details.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" })
    }
  }, [openSignal])

  return (
    <details
      ref={detailsRef}
      data-campaign-disclosure={slot}
      open={defaultOpen || undefined}
      className={cn(
        "group min-w-0 border-t border-border pt-4",
        "print:[&::details-content]:block print:[&::details-content]:opacity-100 print:[&::details-content]:[block-size:auto] print:[&::details-content]:[content-visibility:visible]",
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
