import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Ambassador referral hub shimmer skeleton (`/quan-ly/dai-su`):
 * matches `MeDetail`'s full-width container, `PageHeader`, 4-column impact KPI
 * strip, ambassador toolkit section, and referral link rows (DOS/Give#1154).
 */
export default function AmbassadorHubLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải trung tâm đại sứ lan tỏa..."
      className="container-page space-y-12 pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải trung tâm đại sứ lan tỏa...</span>

      <div className="space-y-3">
        <Skeleton className="h-5 w-40 max-w-full" />
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-80 space-y-3">
            <Skeleton className="h-9 w-72 max-w-full sm:h-11" />
            <Skeleton className="h-5 w-full max-w-2xl" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-10 w-32 shrink-0" />
            <Skeleton className="h-10 w-28 shrink-0" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="min-w-0 space-y-2 card p-4 sm:p-6">
            <Skeleton className="h-4 w-24 max-w-full" />
            <Skeleton className="h-8 w-20 max-w-full" />
            <Skeleton className="h-4 w-28 max-w-full" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="min-w-0 space-y-3 card p-4 sm:p-6">
            <Skeleton className="h-5 w-36 max-w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-10 w-28" />
          </div>
        ))}
      </div>

      <div className="divide-y divide-border card">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-5 w-32 max-w-full" />
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
            <Skeleton className="h-10 w-32 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}
