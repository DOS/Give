import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Back-campaign pledge route shimmer skeleton (`/chien-dich/[slug]/dong-hanh`):
 * matches `PledgePageShell`'s header, mobile 0 ₫ guarantee strip, desktop
 * 4-column sticky terms sidebar, and 8-column reward-tier / pledge form column
 * (DOS/Give#1164).
 */
export default function PledgePageLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải trang đồng hành dự án..."
      className="container-page pt-4 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải trang đồng hành dự án...</span>

      <header className="min-w-0 space-y-2">
        <Skeleton className="h-4 w-28 max-w-full" />
        <Skeleton className="h-9 w-80 max-w-full sm:h-11" />
      </header>

      <div className="mt-4 flex flex-col gap-4 lg:mt-8 lg:grid lg:grid-cols-12 lg:gap-x-6 lg:gap-y-8">
        <div className="flex items-center justify-between gap-3 rounded-md bg-surface px-3 py-2.5 lg:hidden">
          <Skeleton className="h-4 w-56 max-w-full" />
          <Skeleton className="size-6 shrink-0" />
        </div>

        <aside className="hidden min-w-0 space-y-4 card p-6 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:block lg:self-start">
          <Skeleton className="h-6 w-48 max-w-full" />
          <div className="grid gap-4 pt-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-6 w-40 max-w-full" />
              </div>
            ))}
          </div>
          <div className="space-y-2 border-t border-border pt-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </aside>

        <div className="max-w-160 min-w-0 space-y-5 sm:space-y-6 lg:col-span-8 lg:row-start-1">
          {[0, 1].map((i) => (
            <div key={i} className="min-w-0 space-y-3 card p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Skeleton className="h-6 w-44 max-w-full" />
                <Skeleton className="h-6 w-28 shrink-0" />
              </div>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ))}

          <div className="min-w-0 space-y-4 card p-4 sm:p-6">
            <Skeleton className="h-6 w-40 max-w-full" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-12 w-full sm:w-48" />
          </div>
        </div>
      </div>
    </div>
  )
}
