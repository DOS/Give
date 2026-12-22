import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Public transparency portal shimmer skeleton (`/minh-bach`): matches the hero
 * masthead, quick-jump bar, 4-column platform ledger strip, and 2-column
 * transparency flow panels (DOS/Give#1164).
 */
export default function TransparencyLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang minh bạch công khai...">
      <span className="sr-only">Đang tải trang minh bạch công khai...</span>

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-md sm:h-11" />
            </div>
            <div className="max-w-[68ch] space-y-2 pt-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-48 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-11 w-32" />
              ))}
            </div>
          </div>

          <div className="mt-8 min-w-0 card p-4 sm:mt-12 sm:p-6">
            <div className="flex items-start gap-3">
              <Skeleton className="size-10 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-6 w-56 max-w-full" />
                <Skeleton className="h-4 w-full max-w-xl" />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="min-w-0 space-y-2">
                  <Skeleton className="h-4 w-32 max-w-full" />
                  <Skeleton className="h-8 w-28 max-w-full" />
                  <Skeleton className="h-4 w-36 max-w-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="container-page space-y-6 py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {[0, 1].map((panel) => (
            <div key={panel} className="min-w-0 space-y-5 rounded-md bg-surface p-6 lg:p-8">
              <div className="flex items-start gap-3">
                <Skeleton className="size-11 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-6 w-44 max-w-full" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </div>
              <div className="space-y-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-4/5" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
