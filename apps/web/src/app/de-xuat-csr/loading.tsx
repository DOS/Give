import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Corporate CSR 1:1 proposal generator shimmer skeleton (`/de-xuat-csr`):
 * matches the editorial hero band, 2-column form and A4 proposal preview
 * workspace, and 3-column CSR trust pillars (DOS/Give#1346).
 */
export default function CsrProposalLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trình tạo đề xuất tài trợ CSR 1:1...">
      <span className="sr-only">Đang tải trình tạo đề xuất tài trợ CSR 1:1...</span>

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0 space-y-4">
            <Skeleton className="h-6 w-64 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-xl sm:h-11" />
            </div>
            <Skeleton className="h-5 w-full max-w-xl" />
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-48 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
              <Skeleton className="h-5 w-36 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-16 lg:pt-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-5 card p-4 sm:p-6 lg:col-span-5">
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-9 w-28" />
              ))}
            </div>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            ))}
          </div>

          <div className="min-w-0 space-y-5 card p-4 sm:p-6 lg:col-span-7">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-6 w-64 max-w-full" />
                <Skeleton className="h-4 w-48 max-w-full" />
              </div>
              <Skeleton className="h-10 w-28 shrink-0" />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="min-w-0 space-y-2 rounded-md bg-surface p-4">
                  <Skeleton className="h-4 w-24 max-w-full" />
                  <Skeleton className="h-7 w-28 max-w-full" />
                </div>
              ))}
            </div>
            <div className="space-y-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-4/5" />
            </div>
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
