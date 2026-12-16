import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Interactive 60-second showcase shimmer skeleton (`/trai-nghiem`): matches the
 * 6-project horizontal switcher, 8/4 hero + cover preview, and 4-tile financial
 * progress overview snapshot card (DOS/Give#754).
 */
export default function DemoShowcaseLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang trải nghiệm...">
      <span className="sr-only">Đang tải trang trải nghiệm...</span>

      <section className="border-b border-border">
        <div className="container-page pt-8 pb-16 sm:pt-12 lg:pt-16 lg:pb-24">
          <div className="pb-6">
            <Skeleton className="h-4 w-64 max-w-full" />
            <div className="mt-2 flex items-center gap-2 overflow-hidden">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-11 w-40 shrink-0" />
              ))}
            </div>
          </div>

          <div className="grid-page items-center gap-y-8">
            <div className="col-span-full min-w-0 lg:col-span-8">
              <Skeleton className="h-6 w-28" />
              <div className="mt-4 space-y-2">
                <Skeleton className="h-9 w-full max-w-xl sm:h-11" />
                <Skeleton className="h-9 w-3/4 max-w-md sm:h-11" />
              </div>
              <div className="mt-4 space-y-2 sm:mt-6">
                <Skeleton className="h-5 w-full max-w-xl" />
                <Skeleton className="h-5 w-4/5 max-w-lg" />
              </div>
              <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:items-center sm:gap-6">
                <Skeleton className="h-13 w-full sm:w-52" />
                <Skeleton className="h-5 w-52 max-sm:self-center" />
              </div>
            </div>

            <div className="col-span-full min-w-0 lg:col-span-4 lg:col-start-9">
              <div className="overflow-hidden card">
                <Skeleton className="aspect-video w-full rounded-none" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <Skeleton className="h-8 w-72 max-w-full" />
        <Skeleton className="mt-2 h-5 w-full max-w-xl" />

        <div className="mt-6 space-y-6 card p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-6 w-28" />
            </div>
            <Skeleton className="h-4 w-40" />
          </div>

          <div className="space-y-2">
            <Skeleton className="h-6 w-56 max-w-full" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </div>

          <div className="space-y-3">
            <Skeleton className="h-9 w-64 max-w-full" />
            <Skeleton className="h-3 w-full" />
          </div>

          <div className="grid gap-4 border-t border-border pt-6 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-md" />
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
