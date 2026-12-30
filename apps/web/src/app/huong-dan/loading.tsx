import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Public Vietnamese Organic SEO Guide Hub shimmer skeleton (`/huong-dan`,
 * Give v104B #1425, expanded to 6 guides in Give v108B #1469, expanded to 8
 * guides in Give v110C #1493): matches the hero + quick jump anchors, 2-column
 * 8-guide cards, and FAQ section with pure semantic shimmer blocks.
 */
export default function PublicGuideHubLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trung tâm hướng dẫn...">
      <span className="sr-only">Đang tải trung tâm hướng dẫn...</span>

      <section className="border-b border-border">
        <div className="container-page space-y-4 py-8 sm:py-12 lg:py-14">
          <Skeleton className="h-6 w-52 max-w-full" />
          <div className="space-y-2">
            <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
            <Skeleton className="h-9 w-2/3 max-w-lg sm:h-11" />
          </div>
          <Skeleton className="h-5 w-full max-w-xl" />
          <div className="flex flex-wrap gap-2 pt-2 sm:gap-3">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <Skeleton key={i} className="h-11 w-44" />
            ))}
          </div>
        </div>
      </section>

      <section className="container-page pt-10 sm:pt-12 lg:pt-16">
        <div className="space-y-2">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="min-w-0 space-y-4 card p-4 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="size-11 shrink-0" />
                  <Skeleton className="h-6 w-36" />
                </div>
                <Skeleton className="h-4 w-28" />
              </div>
              <Skeleton className="h-6 w-4/5" />
              <Skeleton className="h-4 w-full" />
              <div className="space-y-3 pt-1">
                {[0, 1, 2, 3].map((step) => (
                  <div key={step} className="flex items-start gap-3">
                    <Skeleton className="size-6 shrink-0" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-2/3" />
                      <Skeleton className="h-4 w-full" />
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Skeleton className="h-11 w-48" />
                <Skeleton className="h-6 w-36" />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-72 max-w-full" />
          <Skeleton className="h-4 w-full max-w-lg" />
        </div>
        <div className="mt-6 space-y-4 card p-4 sm:p-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      </section>
    </div>
  )
}
