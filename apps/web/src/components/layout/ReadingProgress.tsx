import { cn } from "@/lib/utils"

/**
 * Pure-CSS 2px document reading progress hairline anchored to the bottom edge
 * of `SiteHeader` (DESIGN.md 7 & 10, DOS/Give#759).
 *
 * Driven purely on the compositor via `animation-timeline: scroll(root)` and
 * `transform: scaleX(0 -> 1)` with zero JavaScript scroll listeners. Stays
 * hidden (`opacity: 0`) when `animation-timeline: scroll()` is unsupported,
 * on short non-scrolling pages, under `prefers-reduced-motion: reduce`, and
 * when printing.
 */
export function ReadingProgress({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-reading-progress
      className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden", "print:hidden", className)}
    >
      <span
        data-reading-progress-bar
        className={cn("reading-progress-bar", "block h-full w-full origin-left bg-primary")}
      />
    </div>
  )
}
