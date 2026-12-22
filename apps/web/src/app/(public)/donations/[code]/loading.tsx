import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Donor money-path detail shimmer skeleton (`/donations/[code]`): matches the
 * campaign header, 8-column status + VietQR transfer card, and 4-column sticky
 * summary sidebar (DOS/Give#1164).
 */
export default function DonationDetailLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải thông tin khoản ủng hộ..."
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải thông tin khoản ủng hộ...</span>

      <header className="min-w-0 space-y-2">
        <Skeleton className="h-4 w-36 max-w-full" />
        <Skeleton className="h-9 w-80 max-w-full sm:h-11" />
      </header>

      <div className="mt-8 flex flex-col gap-8 lg:grid lg:grid-cols-12 lg:gap-x-6">
        <div className="order-1 min-w-0 space-y-6 lg:col-span-8 lg:col-start-1 lg:row-start-1">
          <div className="min-w-0 space-y-4 card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Skeleton className="h-6 w-36 max-w-full" />
              <Skeleton className="h-6 w-28 shrink-0" />
            </div>
            <Skeleton className="h-4 w-full max-w-xl" />
            <Skeleton className="h-4 w-3/4" />
          </div>

          <div className="min-w-0 space-y-6 card p-4 sm:p-6">
            <div className="grid gap-6 sm:grid-cols-[12rem_minmax(0,1fr)]">
              <div className="flex flex-col items-center gap-3">
                <Skeleton className="size-48 max-w-full" />
                <Skeleton className="h-4 w-36" />
              </div>

              <div className="min-w-0 space-y-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-4 border-b border-border pb-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-5 w-44 max-w-full" />
                    </div>
                    <Skeleton className="h-9 w-20 shrink-0" />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          </div>
        </div>

        <aside className="order-2 min-w-0 space-y-4 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:self-start">
          <div className="grid gap-4 card p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-1">
            <div className="min-w-0 space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-9 w-40 max-w-full" />
            </div>
            <div className="min-w-0 space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-36 max-w-full" />
            </div>
          </div>

          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-11 w-48 max-w-full" />
          </div>
        </aside>
      </div>
    </div>
  )
}
