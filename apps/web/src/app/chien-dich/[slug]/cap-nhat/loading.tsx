import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign updates & milestone roadmap hub skeleton (`/chien-dich/[slug]/cap-nhat`):
 * matches the breadcrumbs, header actions, progress strip, 7/5 timeline + roadmap grid
 * with `motion-reduce:animate-none` via `<Skeleton>` (DOS/Give#1144).
 */
export default function CampaignUpdatesLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải hành trình và cập nhật chiến dịch..."
      className="container-page pt-4 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải hành trình và cập nhật chiến dịch...</span>

      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-36 max-w-full" />
      </div>

      <div className="mt-4 space-y-4 border-b border-border pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-6 w-24" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-9 w-36" />
          </div>
        </div>
        <Skeleton className="h-9 w-3/4 sm:h-11" />
        <Skeleton className="h-4 w-full max-w-2xl" />
      </div>

      <div className="mt-6 space-y-4 card p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-8 w-56 max-w-full" />
          </div>
          <Skeleton className="h-6 w-28" />
        </div>
        <Skeleton className="h-2 w-full" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="min-w-0 space-y-1">
              <Skeleton className="h-4 w-24 max-w-full" />
              <Skeleton className="h-5 w-20 max-w-full" />
            </div>
          ))}
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-36" />
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-3 card p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-4 w-28" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            </div>
          ))}
        </div>

        <div className="min-w-0 space-y-4 card p-4 sm:p-6 lg:col-span-5">
          <Skeleton className="h-6 w-48 max-w-full" />
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-start gap-3">
                <Skeleton className="size-6 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-5 w-44 max-w-full" />
                  <Skeleton className="h-2 w-full" />
                  <Skeleton className="h-4 w-32" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
