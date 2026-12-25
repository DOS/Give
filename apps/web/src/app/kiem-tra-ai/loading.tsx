import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Community smart AI checker shimmer skeleton (`/kiem-tra-ai`): matches the
 * clean hero header, 1-box smart checker card, and 2-column 4-step verification
 * pillars below the fold (DOS/Give#1346).
 */
export default function AiCheckerLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải công cụ kiểm tra độ tin cậy...">
      <span className="sr-only">Đang tải công cụ kiểm tra độ tin cậy...</span>

      <section className="container-page pt-10 sm:pt-12 lg:pt-16">
        <div className="min-w-0 space-y-3">
          <div className="space-y-2">
            <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
            <Skeleton className="h-9 w-2/3 max-w-lg sm:h-11" />
          </div>
          <Skeleton className="h-5 w-full max-w-xl" />
        </div>

        <div className="mt-6 space-y-5 card p-4 sm:mt-8 sm:p-6">
          <div className="space-y-2">
            <Skeleton className="h-5 w-64 max-w-full" />
            <Skeleton className="h-24 w-full rounded-md" />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-9 w-32" />
              ))}
            </div>
            <Skeleton className="h-11 w-full sm:w-44" />
          </div>
          <div className="border-t border-border pt-4">
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-96 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="min-w-0 space-y-4 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="size-11 shrink-0" />
                <Skeleton className="h-6 w-28" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
