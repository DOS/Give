import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Dedicated Vietnamese guide detail shimmer skeleton (`/huong-dan/[slug]`,
 * Give v106B, DOS/Give#1447): matches the breadcrumb + editorial hero, 2-column
 * 4-step checklist, notes panel, and FAQ card with pure semantic shimmer blocks.
 */
export default function PublicGuideDetailLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải hướng dẫn chi tiết...">
      <span className="sr-only">Đang tải hướng dẫn chi tiết...</span>

      <section className="border-b border-border">
        <div className="container-page space-y-4 pt-6 pb-8 sm:pt-8 sm:pb-12 lg:pb-16">
          <Skeleton className="h-5 w-72 max-w-full" />
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Skeleton className="size-11 shrink-0" />
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-4 w-32" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
            <Skeleton className="h-9 w-2/3 max-w-lg sm:h-11" />
          </div>
          <Skeleton className="h-5 w-full max-w-xl" />
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Skeleton className="h-13 w-56 max-w-full" />
            <Skeleton className="h-6 w-40" />
          </div>
        </div>
      </section>

      <section className="container-page pt-12 lg:pt-16">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-4 w-full max-w-lg" />
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-2 lg:gap-6">
          {[0, 1, 2, 3].map((step) => (
            <div key={step} className="min-w-0 space-y-3 card p-4 sm:p-6">
              <div className="flex items-start gap-3">
                <Skeleton className="size-7 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-6 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="container-page pt-12 lg:pt-16">
        <Skeleton className="h-8 w-72 max-w-full" />
        <div className="mt-6 space-y-3 rounded-md bg-surface p-4 sm:p-6">
          {[0, 1, 2].map((item) => (
            <Skeleton key={item} className="h-5 w-full" />
          ))}
        </div>
      </section>

      <section className="container-page py-12 lg:py-16">
        <Skeleton className="h-8 w-56 max-w-full" />
        <div className="mt-6 space-y-4 card p-4 sm:p-6">
          {[0, 1, 2].map((item) => (
            <Skeleton key={item} className="h-11 w-full" />
          ))}
        </div>
      </section>
    </div>
  )
}
