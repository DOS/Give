import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Transparent campaign budget & milestone planner shimmer skeleton (`/du-toan`):
 * matches the compact hero band, 4 template chips, 3-column summary strip,
 * interactive budget table card, and 3-column principles strip (DOS/Give#1346).
 */
export default function BudgetPlannerLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải công cụ lập dự toán chiến dịch...">
      <span className="sr-only">Đang tải công cụ lập dự toán chiến dịch...</span>

      <section className="border-b border-border">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0 space-y-3">
            <Skeleton className="h-6 w-64 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-xl sm:h-11" />
            </div>
            <Skeleton className="h-5 w-full max-w-xl" />
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-56 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
              <Skeleton className="h-5 w-36 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-8 sm:pt-12 lg:pt-16">
        <Skeleton className="h-8 w-96 max-w-full" />

        <div className="mt-4 flex flex-wrap gap-2 sm:mt-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-36" />
          ))}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 space-y-2 rounded-md bg-surface p-5">
              <Skeleton className="h-4 w-32 max-w-full" />
              <Skeleton className="h-8 w-36 max-w-full" />
              <Skeleton className="h-4 w-40 max-w-full" />
            </div>
          ))}
        </div>

        <div className="mt-6 space-y-4 card p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Skeleton className="h-6 w-56 max-w-full" />
            <Skeleton className="h-10 w-36" />
          </div>
          <div className="divide-y divide-border">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="grid gap-3 py-3 sm:grid-cols-12">
                <Skeleton className="h-10 sm:col-span-5" />
                <Skeleton className="h-10 sm:col-span-3" />
                <Skeleton className="h-10 sm:col-span-2" />
                <Skeleton className="h-10 sm:col-span-2" />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-96 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 space-y-4 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="size-11 shrink-0" />
                <Skeleton className="h-6 w-28" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
