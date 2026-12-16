import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Homepage route shimmer skeleton (`/`): matches the split 8/4 Hero + floating
 * statement receipt card and the 3-column "Đang được quan tâm" campaign card
 * strip so route transitions feel instant with minimal CLS (DOS/Give#754).
 */
export default function HomeLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang chủ...">
      <span className="sr-only">Đang tải trang chủ...</span>

      <section className="border-b border-border">
        <div className="container-page grid-page items-center gap-y-8 pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="col-span-full min-w-0 lg:col-span-8">
            <div className="space-y-2">
              <Skeleton className="h-11 w-full max-w-xl sm:h-14" />
              <Skeleton className="h-11 w-4/5 max-w-md sm:h-14" />
            </div>
            <div className="mt-4 space-y-2 sm:mt-6">
              <Skeleton className="h-6 w-full max-w-lg" />
              <Skeleton className="h-6 w-3/4 max-w-md" />
            </div>
            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:items-center sm:gap-6">
              <Skeleton className="h-13 w-full sm:w-52" />
              <Skeleton className="h-6 w-44 max-sm:self-center" />
            </div>
          </div>

          <div className="col-span-full min-w-0 sm:col-span-6 md:col-span-5 lg:col-span-4 lg:col-start-9">
            <div className="min-w-0 card shadow-float">
              <div className="space-y-3 border-b border-dashed border-border p-4 sm:p-6">
                <Skeleton className="h-6 w-24" />
                <div className="space-y-2">
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-2/3" />
                </div>
              </div>
              <div className="space-y-3 p-4 sm:p-6">
                <Skeleton className="h-4 w-48 max-w-full" />
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="flex items-center justify-between gap-4">
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-4 w-28" />
                    </div>
                  ))}
                </div>
                <Skeleton className="h-2 w-full" />
                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                  <Skeleton className="h-9 w-40" />
                  <Skeleton className="h-5 w-24" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
          <Skeleton className="h-8 w-56 max-w-full" />
          <Skeleton className="h-5 w-24" />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className={i === 2 ? "min-w-0 overflow-hidden card sm:max-lg:hidden" : "min-w-0 overflow-hidden card"}
            >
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
      </section>
    </div>
  )
}
