import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Pure Server Component shimmer skeleton for `/du-toan-goi-von` (Give v139C, DOS/Give#1810).
 */
export default function CrowdfundingCalculatorLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải công cụ dự toán gọi vốn cộng đồng...">
      <span className="sr-only">Đang tải công cụ dự toán gọi vốn cộng đồng...</span>

      <section className="border-b border-border">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0 space-y-3">
            <Skeleton className="h-6 w-72 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-xl sm:h-11" />
            </div>
            <Skeleton className="h-5 w-full max-w-xl" />
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-60 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-8 sm:pt-12 lg:pt-16">
        <Skeleton className="h-8 w-80 max-w-full" />

        <div className="mt-4 flex flex-wrap gap-2 sm:mt-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-11 w-40" />
          ))}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-4 card p-4 sm:p-6 lg:col-span-5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-11 w-full" />
              </div>
            ))}
          </div>

          <div className="min-w-0 space-y-6 lg:col-span-7">
            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className={
                    i === 0
                      ? "min-w-0 space-y-2 rounded-md bg-surface p-4 sm:col-span-2 sm:p-5"
                      : "min-w-0 space-y-2 rounded-md bg-surface p-4 sm:p-5"
                  }
                >
                  <Skeleton className="h-4 w-32 max-w-full" />
                  <Skeleton className="h-8 w-36 max-w-full" />
                  <Skeleton className="h-4 w-40 max-w-full" />
                </div>
              ))}
            </div>
            <div className="space-y-3 card p-4 sm:p-6">
              <Skeleton className="h-6 w-56 max-w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
