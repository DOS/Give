import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign Decree 93/2021 transparency report skeleton (`/chien-dich/[slug]/bao-cao`):
 * matches the toolbar, header, 4-metric headline strip, and ledger/identity sections
 * with `motion-reduce:animate-none` via `<Skeleton>` (DOS/Give#1144).
 */
export default function CampaignReportLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải hồ sơ minh bạch và quyết toán chiến dịch..."
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải hồ sơ minh bạch và quyết toán chiến dịch...</span>

      <div className="space-y-3">
        <Skeleton className="h-5 w-52 max-w-full" />
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-32" />
        </div>
      </div>

      <div className="mt-6 space-y-3 border-b border-border pb-6">
        <Skeleton className="h-4 w-64 max-w-full" />
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6 w-24" />
        </div>
        <Skeleton className="h-9 w-80 max-w-full sm:h-11" />
        <Skeleton className="h-7 w-2/3" />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="min-w-0 space-y-2 rounded-md bg-surface p-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-7 w-32 max-w-full" />
            <Skeleton className="h-4 w-28 max-w-full" />
          </div>
        ))}
      </div>

      <div className="mt-8 space-y-8">
        <div className="space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6">
          <Skeleton className="h-7 w-72 max-w-full" />
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-5 w-48 max-w-full" />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6">
          <Skeleton className="h-7 w-80 max-w-full" />
          <div className="space-y-3 pt-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center justify-between gap-4">
                <Skeleton className="h-4 w-60 max-w-full" />
                <Skeleton className="h-4 w-28 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
