import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

export interface TableProps extends ComponentProps<"table"> {
  /** Extra classes applied to the responsive horizontal-overflow wrapper. */
  wrapperClassName?: string
  /**
   * Keeps `<thead>` pinned to the top edge while scrolling vertically inside a
   * constrained container (`border-separate border-spacing-0` preserves borders
   * on sticky header cells across browsers).
   */
  stickyHeader?: boolean
  /**
   * Accessible name for the scrollable wrapper (`role="region"`, `tabIndex={0}`),
   * enabling keyboard-only horizontal scrolling per modern-web-guidance
   * (`responsive-table`). Provide either `regionLabel` or `regionLabelledBy`.
   */
  regionLabel?: string
  /** References an existing caption or heading ID to name the scrollable region. */
  regionLabelledBy?: string
  /**
   * Optional subtle mobile horizontal-scroll cue bar rendered inside the scroll
   * container (`md:hidden print:hidden`, `aria-hidden="true"`). Pass `true` for
   * the default Vietnamese hint or a custom string.
   */
  scrollHint?: boolean | string
}

const DEFAULT_SCROLL_HINT = "Kéo ngang để xem đầy đủ"

/**
 * Semantic responsive data table (DESIGN.md 4, 5 & 6; modern-web-guidance
 * `responsive-table` & `accessibility`).
 *
 * Wraps `<table>` in an `overflow-x-auto print:overflow-visible` container with
 * `overscroll-x-contain` and subtle pure-CSS horizontal scroll-edge shadows
 * using Give semantic tokens (invisible when the table fits, stripped in print).
 * When named via `regionLabel` or `regionLabelledBy`, the wrapper receives
 * `role="region"`, `tabIndex={0}`, and an inset focus ring so keyboard users
 * can scroll wide tables without pushing the page sideways.
 */
export function Table({
  className,
  wrapperClassName,
  stickyHeader = false,
  regionLabel,
  regionLabelledBy,
  scrollHint = false,
  ...props
}: TableProps) {
  const isNamedRegion = Boolean(regionLabel || regionLabelledBy)
  const scrollHintText =
    scrollHint === true ? DEFAULT_SCROLL_HINT : typeof scrollHint === "string" && scrollHint.trim() ? scrollHint : null

  return (
    <div
      data-slot="table-container"
      data-scroll-cue="true"
      role={isNamedRegion ? "region" : undefined}
      aria-label={regionLabel}
      aria-labelledby={regionLabelledBy}
      tabIndex={isNamedRegion ? 0 : undefined}
      className={cn(
        "relative w-full min-w-0 overscroll-x-contain",
        // Keep `overflow-x-auto print:overflow-visible` contiguous so printable
        // A4 dossiers/certificates never clip horizontally in @media print.
        "overflow-x-auto print:overflow-visible",
        // Pure-CSS scroll-edge shadows (Baseline Widely Available): local covers
        // hide the scroll shadows whenever the table fits without overflowing.
        "[background-image:linear-gradient(to_right,var(--surface-raised)_30%,transparent),linear-gradient(to_left,var(--surface-raised)_30%,transparent),linear-gradient(to_right,var(--border),transparent),linear-gradient(to_left,var(--border),transparent)] [background-size:24px_100%,24px_100%,12px_100%,12px_100%] [background-attachment:local,local,scroll,scroll] [background-position:left_center,right_center,left_center,right_center] [background-repeat:no-repeat] print:[background-image:none]",
        isNamedRegion && "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        wrapperClassName
      )}
    >
      {scrollHintText && (
        <p
          data-slot="table-scroll-hint"
          aria-hidden="true"
          className="sticky left-0 flex items-center justify-end gap-1 border-b border-border bg-surface px-4 py-1.5 text-sm text-muted md:hidden print:hidden"
        >
          <span>{scrollHintText}</span>
          <span aria-hidden="true">→</span>
        </p>
      )}
      <table
        data-slot="table"
        data-sticky-header={stickyHeader ? "true" : undefined}
        className={cn(
          "w-full caption-bottom text-left text-sm text-fg",
          stickyHeader &&
            "border-separate border-spacing-0 [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10 [&_thead]:bg-surface",
          className
        )}
        {...props}
      />
    </div>
  )
}

/** Semantic `<thead>` band on `surface` with `border` hairline and optional sticky pinning. */
export function TableHeader({ sticky = false, className, ...props }: ComponentProps<"thead"> & { sticky?: boolean }) {
  return (
    <thead
      data-slot="table-header"
      className={cn(
        "border-b border-border bg-surface text-muted [&_tr]:border-b [&_tr]:border-border",
        sticky && "sticky top-0 z-10 bg-surface",
        className
      )}
      {...props}
    />
  )
}

/** Semantic `<tbody>` with `border` row hairlines and top-aligned cells. */
export function TableBody({ className, ...props }: ComponentProps<"tbody">) {
  return (
    <tbody data-slot="table-body" className={cn("divide-y divide-border align-top text-fg", className)} {...props} />
  )
}

/** Semantic `<tfoot>` summary band on `surface`. */
export function TableFooter({ className, ...props }: ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("border-t border-border bg-surface font-medium text-fg", className)}
      {...props}
    />
  )
}

/** Semantic `<tr>` with 150ms color hover (`surface`) and selected (`primary-soft`) fills. */
export function TableRow({ className, ...props }: ComponentProps<"tr"> & { "data-state"?: "selected" }) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b border-border transition-colors duration-150 last:border-b-0 hover:bg-surface data-[state=selected]:bg-primary-soft motion-reduce:transition-none",
        className
      )}
      {...props}
    />
  )
}

/**
 * Semantic `<th>` defaulting to `scope="col"` (override with `scope="row"` for
 * row headers). Pass `numeric` for right-aligned `tabular-nums` money/count headers.
 */
export function TableHead({
  scope = "col",
  numeric = false,
  className,
  ...props
}: ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      data-slot="table-head"
      scope={scope}
      className={cn(
        "px-4 py-3 text-left align-middle font-medium text-muted",
        numeric && "text-right tabular-nums",
        className
      )}
      {...props}
    />
  )
}

/** Semantic `<td>` with optional `numeric` alignment and `tabular-nums` for amounts/counts. */
export function TableCell({ numeric = false, className, ...props }: ComponentProps<"td"> & { numeric?: boolean }) {
  return (
    <td
      data-slot="table-cell"
      className={cn("px-4 py-3 align-top text-fg", numeric && "text-right tabular-nums", className)}
      {...props}
    />
  )
}

/** Semantic `<caption>` naming the table (use `className="sr-only"` when visually redundant). */
export function TableCaption({ className, ...props }: ComponentProps<"caption">) {
  return <caption data-slot="table-caption" className={cn("mt-3 text-left text-sm text-muted", className)} {...props} />
}
