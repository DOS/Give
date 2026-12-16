import { Skeleton } from "@/components/ui/Skeleton"

/**
 * In-browser statement reconciliation checker shimmer skeleton (`/kiem-tra-sao-ke`):
 * matches the compact header band, local zero-upload dropzone card, and 9 NAPAS
 * sample bank chips (DOS/Give#754).
 */
export default function StatementCheckerLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải công cụ kiểm tra sao kê...">
      <span className="sr-only">Đang tải công cụ kiểm tra sao kê...</span>

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <Skeleton className="h-6 w-72 max-w-full" />
          <div className="mt-4 space-y-2">
            <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
            <Skeleton className="h-9 w-3/4 max-w-lg sm:h-11" />
          </div>
          <Skeleton className="mt-4 h-5 w-full max-w-xl sm:mt-6" />
          <div className="mt-6 flex flex-wrap gap-2">
            <Skeleton className="h-7 w-44 max-w-full" />
            <Skeleton className="h-7 w-36 max-w-full" />
            <Skeleton className="h-7 w-48 max-w-full" />
            <Skeleton className="h-7 w-40 max-w-full" />
          </div>
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <Skeleton className="h-8 w-80 max-w-full" />
        <Skeleton className="mt-2 h-5 w-full max-w-lg" />

        <div className="mt-6 space-y-6 card p-4 sm:p-6">
          <div className="space-y-2">
            <Skeleton className="h-6 w-64 max-w-full" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>

          <Skeleton className="h-32 w-full rounded-md" />

          <div className="space-y-3 border-t border-border pt-4">
            <Skeleton className="h-4 w-56 max-w-full" />
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <Skeleton key={i} className="h-9 w-28" />
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
