import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign disbursements explanation shimmer skeleton
 * (`/quan-ly/chien-dich/[id]/giai-ngan`): matches `MeDetail`'s container,
 * `PageHeader`, next-step banner, 3-column disbursement health strip, and
 * 8-column reading column for pending/explained disbursement items
 * (DOS/Give#1154).
 */
export default function DisbursementsLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải trang giải trình khoản chi..."
      className="container-page space-y-12 pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải trang giải trình khoản chi...</span>

      <div className="space-y-3">
        <Skeleton className="h-5 w-44 max-w-full" />
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-80 space-y-3">
            <Skeleton className="h-9 w-64 max-w-full sm:h-11" />
            <Skeleton className="h-5 w-full max-w-2xl" />
          </div>
          <Skeleton className="h-10 w-36 shrink-0" />
        </div>
      </div>

      <Skeleton className="h-20 w-full rounded-md" />

      <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="min-w-0 space-y-2 card p-4 sm:p-6">
            <Skeleton className="h-4 w-28 max-w-full" />
            <Skeleton className="h-8 w-24 max-w-full" />
            <Skeleton className="h-4 w-36 max-w-full" />
          </div>
        ))}
      </div>

      <div className="lg:grid lg:grid-cols-12 lg:gap-x-6">
        <div className="min-w-0 space-y-6 lg:col-span-8">
          <Skeleton className="h-7 w-48 max-w-full" />
          {[0, 1].map((i) => (
            <div key={i} className="min-w-0 space-y-4 card p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Skeleton className="h-6 w-40 max-w-full" />
                <Skeleton className="h-6 w-28 shrink-0" />
              </div>
              <Skeleton className="h-4 w-3/4" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
              <Skeleton className="h-11 w-36" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
