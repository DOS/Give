import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

/**
 * A calm editorial shimmer placeholder block while a section streams in
 * (DESIGN.md v2 Sections 6 & 10); size it with classes.
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("rounded bg-surface motion-reduce:animate-none print:animate-none", "animate-shimmer", className)}
      {...props}
    />
  )
}

/**
 * Placeholder rows for a list that is still loading, inside a card. `label`
 * is what a screen reader hears instead of the grey blocks.
 */
export function SkeletonList({
  rows = 3,
  label = "Đang tải…",
  className,
}: {
  rows?: number
  label?: string
  className?: string
}) {
  return (
    <div data-slot="skeleton-list" role="status" className={cn("divide-y divide-border card", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 p-4 sm:p-6">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
          <Skeleton className="hidden h-11 w-28 sm:block" />
        </div>
      ))}
    </div>
  )
}
