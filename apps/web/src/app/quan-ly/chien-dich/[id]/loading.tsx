import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign editor workspace shimmer skeleton (`/quan-ly/chien-dich/[id]`):
 * matches `MeDetail`'s back-link header, campaign management tabs, status
 * notice banner, and 8/4 editor + sticky TOC layout to minimize CLS
 * (DOS/Give#1131).
 */
export default function EditCampaignLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải trình quản lý chiến dịch..."
      className="container-page space-y-12 pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải trình quản lý chiến dịch...</span>

      <div className="space-y-4">
        <Skeleton className="h-5 w-44 max-w-full" />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-6 w-28" />
            </div>
            <Skeleton className="h-9 w-80 max-w-full sm:h-11" />
          </div>
          <Skeleton className="h-11 w-36 shrink-0" />
        </div>
        <div className="flex items-center gap-6 overflow-hidden border-b border-border pt-2 pb-3">
          <Skeleton className="h-5 w-24 shrink-0" />
          <Skeleton className="h-5 w-24 shrink-0" />
          <Skeleton className="h-5 w-20 shrink-0" />
        </div>
      </div>

      <Skeleton className="h-16 w-full rounded-md" />

      <div className="lg:grid lg:grid-cols-12 lg:gap-x-6">
        <div className="hidden min-w-0 space-y-2 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:block lg:self-start">
          <Skeleton className="h-4 w-28" />
          <div className="space-y-1.5 pt-1">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        </div>

        <div className="min-w-0 space-y-8 lg:col-span-8 lg:row-start-1">
          {[0, 1].map((panel) => (
            <div key={panel} className="min-w-0 space-y-5 card p-4 sm:p-6">
              <div className="space-y-2">
                <Skeleton className="h-7 w-48 max-w-full" />
                <Skeleton className="h-4 w-3/4 max-w-lg" />
              </div>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-11 w-full" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0 space-y-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-11 w-full" />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-11 w-full" />
                  </div>
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-28 w-full" />
                </div>
              </div>
              <Skeleton className="h-11 w-36" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
