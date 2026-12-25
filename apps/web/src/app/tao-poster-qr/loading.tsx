import { Skeleton } from "@/components/ui/Skeleton"

/**
 * VietQR poster studio shimmer skeleton (`/tao-poster-qr`): matches the hero
 * header, 2-column studio form and live QR poster preview, and 3-column trust
 * pillars (DOS/Give#1346).
 */
export default function VietQrPosterStudioLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải studio tạo Poster VietQR...">
      <span className="sr-only">Đang tải studio tạo Poster VietQR...</span>

      <section className="border-b border-border">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0 space-y-3">
            <Skeleton className="h-6 w-72 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-xl sm:h-11" />
            </div>
            <Skeleton className="h-5 w-full max-w-xl" />
            <div className="pt-2">
              <Skeleton className="h-12 w-52 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-8 sm:pt-12 lg:pt-16">
        <Skeleton className="h-8 w-72 max-w-full" />

        <div className="mt-4 grid gap-6 sm:mt-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-5 card p-4 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-9 w-28" />
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-36 max-w-full" />
                  <Skeleton className="h-11 w-full" />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-44 max-w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          </div>

          <div className="min-w-0 space-y-5 card p-4 sm:p-6 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-6 w-36" />
              <Skeleton className="h-8 w-28" />
            </div>
            <div className="flex flex-col items-center space-y-4 rounded-md bg-surface p-6">
              <Skeleton className="h-6 w-48 max-w-full" />
              <Skeleton className="size-44" />
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-4 w-52 max-w-full" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-11 w-36" />
              <Skeleton className="h-11 w-32" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <Skeleton className="h-8 w-72 max-w-full" />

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
