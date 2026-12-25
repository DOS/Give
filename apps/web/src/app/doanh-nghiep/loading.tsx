import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Corporate CSR 1:1 sponsor matching portal shimmer skeleton (`/doanh-nghiep`):
 * matches the hero masthead, 3-column CSR totals strip, 3-column live showcase
 * cards, and 3-column matching process steps (DOS/Give#1164).
 */
export default function ForSponsorsLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang tài trợ đối ứng doanh nghiệp...">
      <span className="sr-only">Đang tải trang tài trợ đối ứng doanh nghiệp...</span>

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0 space-y-4">
            <Skeleton className="h-6 w-52 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-xl sm:h-11" />
            </div>
            <div className="max-w-[68ch] space-y-2 pt-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-48 max-w-full" />
              <Skeleton className="h-5 w-40 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-16 lg:pt-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-96 max-w-full" />
          <Skeleton className="h-4 w-full max-w-2xl" />
        </div>

        <div className="mt-6 rounded-md bg-surface p-6">
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="min-w-0 space-y-2 sm:first:col-span-2 xl:first:col-span-1">
                <Skeleton className="h-4 w-36 max-w-full" />
                <Skeleton className="h-8 w-32 max-w-full" />
                <Skeleton className="h-4 w-44 max-w-full" />
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 space-y-4 card p-4 sm:p-6">
              <div className="flex items-center gap-2">
                <Skeleton className="h-6 w-24" />
                <Skeleton className="h-6 w-28" />
              </div>
              <Skeleton className="h-6 w-5/6" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 space-y-3 rounded-md bg-surface p-6">
              <Skeleton className="size-9" />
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
