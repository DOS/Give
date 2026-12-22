import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Category hub shimmer skeleton (`/danh-muc/[slug]`): matches the breadcrumb,
 * category header, responsive filter rail, 6-card campaign grid, and cause
 * transparency benchmark strip to minimize CLS (DOS/Give#1131).
 */
export default function CategoryHubLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải danh mục chiến dịch..."
      className="container-page pt-6 pb-16 sm:pt-12 lg:pb-24"
    >
      <span className="sr-only">Đang tải danh mục chiến dịch...</span>

      <div className="flex items-center gap-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-28" />
      </div>

      <div className="mt-3 space-y-2 sm:mt-4">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-10 w-64 max-w-full sm:h-11" />
        <Skeleton className="h-5 w-full max-w-xl" />
      </div>

      <div className="mt-4 border-b border-border pb-4 sm:mt-6 sm:pb-6">
        <div className="flex items-center justify-between gap-3 md:hidden">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-11 w-28 shrink-0" />
        </div>
        <div className="hidden items-center gap-2 md:flex lg:gap-3">
          <Skeleton className="h-11 w-56 shrink-0" />
          <Skeleton className="h-11 w-32 shrink-0" />
          <Skeleton className="h-11 w-36 shrink-0" />
          <Skeleton className="ml-auto h-5 w-24 shrink-0" />
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="min-w-0 overflow-hidden card">
            <Skeleton className="aspect-video w-full rounded-none" />
            <div className="space-y-3 p-4">
              <Skeleton className="h-6 w-24" />
              <div className="space-y-2">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-3/4" />
              </div>
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-12 space-y-4 card p-4 sm:p-6 lg:mt-16">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Skeleton className="size-10 shrink-0" />
            <Skeleton className="h-6 w-56 max-w-full" />
          </div>
          <Skeleton className="h-5 w-32 shrink-0" />
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-border pt-4 lg:grid-cols-4 lg:gap-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="min-w-0 space-y-1.5">
              <Skeleton className="h-4 w-28 max-w-full" />
              <Skeleton className="h-7 w-24 max-w-full" />
              <Skeleton className="h-4 w-32 max-w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
