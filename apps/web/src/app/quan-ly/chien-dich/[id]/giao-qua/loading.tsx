import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Reward fulfillment workbench shimmer skeleton
 * (`/quan-ly/chien-dich/[id]/giao-qua`): matches `MeDetail`'s container,
 * `PageHeader` with export action, 3-column fulfillment summary strip, filter
 * controls, and 2-column fulfillment row list (DOS/Give#1154).
 */
export default function FulfillmentLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải trang giao quà cho người ủng hộ..."
      className="container-page space-y-12 pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải trang giao quà cho người ủng hộ...</span>

      <div className="space-y-3">
        <Skeleton className="h-5 w-44 max-w-full" />
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-80 space-y-3">
            <Skeleton className="h-9 w-72 max-w-full sm:h-11" />
            <Skeleton className="h-5 w-full max-w-2xl" />
          </div>
          <Skeleton className="h-10 w-32 shrink-0" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:gap-6 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="min-w-0 space-y-2 card p-4 sm:p-6">
            <Skeleton className="h-4 w-28 max-w-full" />
            <Skeleton className="h-7 w-20 max-w-full" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>

      <div className="divide-y divide-border card">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-5 w-28" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
            <div className="grid min-w-0 gap-2 sm:grid-cols-[10rem_1fr]">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
