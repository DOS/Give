import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Discovery route shimmer skeleton (`/chien-dich`): matches the explore header,
 * single-row filter rail, highlight pills, and 6-card 3-column campaign grid
 * (DOS/Give#754).
 */
export default function CampaignsDiscoveryLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải danh sách chiến dịch..."
      className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24"
    >
      <span className="sr-only">Đang tải danh sách chiến dịch...</span>

      <Skeleton className="h-10 w-72 max-w-full sm:h-11" />
      <Skeleton className="mt-2 h-5 w-full max-w-lg" />

      <Skeleton className="mt-6 h-11 w-full md:hidden" />

      <div className="mt-6 border-b border-border pb-4 sm:mt-8 sm:pb-6">
        <div className="flex items-center gap-2 overflow-hidden lg:gap-3">
          <Skeleton className="h-11 w-64 shrink-0" />
          <Skeleton className="h-11 w-32 shrink-0" />
          <Skeleton className="h-11 w-36 shrink-0" />
          <div className="ml-auto flex shrink-0 items-center gap-4 pl-2">
            <Skeleton className="hidden h-5 w-24 lg:block" />
            <Skeleton className="h-11 w-36" />
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2 overflow-hidden">
          <Skeleton className="h-7 w-28 shrink-0" />
          <Skeleton className="h-7 w-36 shrink-0" />
          <Skeleton className="h-7 w-40 shrink-0" />
        </div>
        <Skeleton className="mt-2 h-5 w-28 lg:hidden" />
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
    </div>
  )
}
