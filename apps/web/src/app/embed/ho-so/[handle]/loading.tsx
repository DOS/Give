import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Pure Server Component shimmer skeleton for `/embed/ho-so/[handle]`
 * (Give v107C, DOS/Give#1459).
 */
export default function EmbedOrganizerBadgeLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải huy hiệu minh bạch..."
      className="@container/card flex min-h-dvh w-full flex-col justify-between gap-3 rounded-md border border-border bg-raised p-3 @xs/card:p-4"
    >
      <span className="sr-only">Đang tải huy hiệu minh bạch...</span>

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Skeleton className="size-9 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-6 w-16" />
            </div>
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-4 w-28 max-w-full" />
          </div>
        </div>
        <Skeleton className="h-4 w-12 shrink-0" />
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-3 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-5 w-40 max-w-full" />
          <Skeleton className="h-4 w-52 max-w-full" />
        </div>
        <Skeleton className="h-11 w-full shrink-0 @sm/card:w-40" />
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <Skeleton className="h-4 w-44 max-w-full" />
        <Skeleton className="hidden h-4 w-36 @sm/card:block" />
      </div>
    </div>
  )
}
