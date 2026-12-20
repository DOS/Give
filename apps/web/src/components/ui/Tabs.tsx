import clsx from "clsx"
import Link from "next/link"
import { ViewTransition, type ReactNode } from "react"

import { CurrentTabInView } from "@/components/ui/CurrentTabInView"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { TagLink } from "@/components/ui/Tag"

export interface TabItem {
  href: string
  label: string
  current: boolean
  /** Shown after the label, e.g. how many updates or pending items there are. */
  count?: number | null
  /** Optional unit for the screen-reader exact count, e.g. "mục chờ xử lý". */
  countLabel?: string
}

function formatNavCount(count: number | null | undefined, cap: boolean): { display: string; exact: number } | null {
  if (count == null || !Number.isFinite(count)) return null
  const exact = Math.trunc(count)
  if (exact <= 0) return null
  return { display: cap && exact > 99 ? "99+" : String(exact), exact }
}

const RESERVED_TRANSITION_IDENTS = new Set([
  "none",
  "auto",
  "match-element",
  "initial",
  "inherit",
  "unset",
  "revert",
  "revert-layer",
])

function sanitizeTabTransitionIdent(raw: string): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (!cleaned || RESERVED_TRANSITION_IDENTS.has(cleaned.toLowerCase())) return "tab-indicator-item"
  return /^[0-9]/.test(cleaned) || cleaned.startsWith("--") ? `tab-${cleaned}` : cleaned
}

function hashLabel(raw: string): string {
  let hash = 2166136261
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

/**
 * Deterministic, ASCII CSS-ident-safe `view-transition-name` for a `TabNav`'s
 * active underline, scoped by `aria-label` so multiple `TabNav` bars on one
 * page never collide while route sibling tabs share identity across navigations.
 */
export function tabIndicatorTransitionName(label: string): string {
  const slug = sanitizeTabTransitionIdent(label).toLowerCase().slice(0, 40)
  return `tab-indicator-${slug}-${hashLabel(label)}`
}

/**
 * Tabs that are pages (DESIGN.md 6): each tab is a link and the current one
 * carries aria-current, so they work without JavaScript and every tab has
 * its own URL. 44px high, 24px apart, a 2px primary underline on the active
 * tab over a 1px border baseline. Scrolls sideways on narrow screens instead
 * of wrapping; while it overflows, the edge with more tabs fades into the
 * page (ScrollRow). The fades stop above the baseline, so the border runs
 * the full width, and a tab reached by keyboard is scrolled clear of them.
 *
 * The focus ring is drawn inside the tab (DESIGN.md 6, Focus ring), and a
 * tab reaches 4px past its label on each side (a negative margin with equal
 * padding), so the ring clears the label's first and last glyph while the
 * labels stay 24px apart and the first one on the container edge. The
 * underline keeps to the label. The row's ring room holds those 4px at
 * each end.
 */
export function TabNav({
  label,
  items,
  className,
  capCount = false,
  viewTransition = true,
}: {
  label: string
  items: readonly TabItem[]
  className?: string
  /** Cap counts above 99 as "99+" visually while keeping the exact count for screen readers. */
  capCount?: boolean
  /** Shared-element ViewTransition morph for the active underline (`false` disables, string overrides). */
  viewTransition?: boolean | string
}) {
  const firstCurrentIndex = items.findIndex((item) => item.current)
  const resolvedIndicatorName =
    viewTransition === false
      ? null
      : typeof viewTransition === "string" && viewTransition.trim()
        ? sanitizeTabTransitionIdent(viewTransition)
        : tabIndicatorTransitionName(label)

  return (
    <nav aria-label={label} className={clsx("border-b border-border", className)}>
      <ScrollRow as="ul" ringRoom wrapClassName="-mb-px" className="gap-6" fadeClassName="bottom-0.5">
        {items.map((item, index) => {
          const formatted = formatNavCount(item.count, capCount)
          const indicatorName = item.current && index === firstCurrentIndex ? resolvedIndicatorName : null
          const indicatorEl = item.current ? (
            <span
              aria-hidden="true"
              data-tab-indicator
              data-view-transition={indicatorName ?? undefined}
              className={clsx(
                "pointer-events-none absolute inset-x-1 bottom-0 h-0.5 bg-primary",
                "[print-color-adjust:exact]"
              )}
            />
          ) : null

          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={item.current ? "page" : undefined}
                className={clsx(
                  "relative -mx-1 inline-flex h-11 items-center gap-1 rounded px-1 pb-0.5 text-base font-semibold whitespace-nowrap transition-colors duration-150",
                  "motion-reduce:transition-none",
                  "outline-none focus:outline-none",
                  "focus-visible:outline-solid",
                  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                  item.current
                    ? "text-fg"
                    : [
                        "text-muted hover:text-fg",
                        "after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:transition-colors after:duration-150",
                        "hover:after:bg-border",
                        "motion-reduce:after:transition-none",
                      ]
                )}
              >
                {item.label}
                {formatted &&
                  (capCount || item.countLabel ? (
                    <>
                      <span className="tabular-nums" aria-hidden="true">
                        ({formatted.display})
                      </span>
                      <span className="sr-only">
                        {" "}
                        ({formatted.exact}
                        {item.countLabel ? ` ${item.countLabel}` : ""})
                      </span>
                    </>
                  ) : (
                    <span className="tabular-nums">({formatted.display})</span>
                  ))}
                {indicatorName && indicatorEl ? (
                  <ViewTransition name={indicatorName} share="give-tab-indicator" default="none">
                    {indicatorEl}
                  </ViewTransition>
                ) : (
                  indicatorEl
                )}
              </Link>
            </li>
          )
        })}
      </ScrollRow>
    </nav>
  )
}

/**
 * Section navigation for /quan-ly and /admin (DESIGN.md 8): a vertical list of
 * links from 1024px, the TabNav row below. Both render, and CSS shows one,
 * so it works without JavaScript; the hidden one is out of the
 * accessibility tree. On phones the tab row scrolls the current tab into
 * view. Each item is 44px; the current one is the selected
 * fill (primary-soft with primary text), as on a tag. The items stack 4px
 * apart, so the focus ring is drawn 2px inside each (DESIGN.md 6).
 */
export function SectionNav({
  label,
  heading,
  items,
  capCount = false,
  badgeTone = "neutral",
}: {
  label: string
  /** A small caption above the vertical list, such as "Quản trị Give". */
  heading?: ReactNode
  items: readonly TabItem[]
  /** Cap visual counts above 99 as "99+" while keeping exact counts for screen readers. */
  capCount?: boolean
  /** Visual tone for inactive item count badges (`"warning"` for pending attention queues). */
  badgeTone?: "neutral" | "warning"
}) {
  return (
    <div className="lg:sticky lg:top-24">
      {heading && <p className="flex items-center gap-2 text-sm font-medium text-muted lg:mb-2 lg:px-3">{heading}</p>}
      <CurrentTabInView>
        <TabNav label={label} items={items} capCount={capCount} className="lg:hidden" />
      </CurrentTabInView>
      <nav aria-label={label} className="hidden lg:block">
        <ul className="space-y-1">
          {items.map((item) => {
            const formatted = formatNavCount(item.count, capCount)
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={item.current ? "page" : undefined}
                  className={clsx(
                    "flex min-h-11 items-center justify-between gap-2 rounded px-3 text-base transition-colors duration-150",
                    "outline-none focus:outline-none",
                    "focus-visible:outline-solid",
                    "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary",
                    item.current ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface"
                  )}
                >
                  <span className="min-w-0 truncate">{item.label}</span>
                  {formatted && (
                    <>
                      <span
                        aria-hidden="true"
                        className={clsx(
                          "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-2 text-xs font-semibold tabular-nums",
                          item.current
                            ? "bg-primary text-primary-fg"
                            : badgeTone === "warning"
                              ? "bg-warning-soft text-warning"
                              : "bg-surface text-muted"
                        )}
                      >
                        {formatted.display}
                      </span>
                      <span className="sr-only">
                        {" "}
                        ({formatted.exact}
                        {item.countLabel ? ` ${item.countLabel}` : ""})
                      </span>
                    </>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}

/**
 * A filter row of tags (statement filters): one line that scrolls sideways
 * on narrow screens, never a wrapping chip wall (DESIGN.md 11). The row
 * keeps room for the focus ring of its first and last tag (`ringRoom`); the
 * first tag stays on the container edge. Unlike the discovery filter bar, the
 * row can overflow at any width (a longer label, a larger count), so its edge
 * fades are not limited to phones.
 */
export function FilterNav({
  label,
  items,
  className,
}: {
  label: string
  items: readonly TabItem[]
  className?: string
}) {
  return (
    <nav aria-label={label} className={className}>
      <ScrollRow ringRoom fadeClassName="" className="gap-2 py-2">
        {items.map((item) => {
          const formatted = formatNavCount(item.count, false)
          return (
            <TagLink key={item.href} href={item.href} current={item.current}>
              {item.label}
              {formatted && <span className="tabular-nums">({formatted.display})</span>}
            </TagLink>
          )
        })}
      </ScrollRow>
    </nav>
  )
}

/**
 * A segmented control of links (discovery's campaign type): a surface strip
 * with the current item raised and outlined by a 1px border line, drawn
 * inside the item so nothing moves (no shadow: it does not float, DESIGN.md
 * 5). Each item is its own URL. The items sit 4px
 * apart and 4px from the strip's edge, which the site-wide ring (4px outward)
 * would fill, so the focus ring is drawn inside the item, as on a tab
 * (DESIGN.md 6, Focus ring).
 */
export function SegmentedNav({
  label,
  items,
  className,
}: {
  label: string
  items: readonly TabItem[]
  className?: string
}) {
  return (
    <nav aria-label={label} className={clsx("shrink-0", className)}>
      <ul className="flex gap-1 rounded bg-surface p-1">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={clsx(
                "inline-flex h-9 items-center rounded px-2.5 text-sm font-semibold whitespace-nowrap duration-150",
                "motion-safe:transition-[background-color,color,box-shadow] motion-reduce:transition-none",
                "outline-none focus:outline-none",
                "focus-visible:outline-solid",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                item.current ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
              )}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
