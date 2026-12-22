import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Donor contributions history shimmer skeleton (`/quan-ly/dong-gop`):
 * matches `MePage`'s 3/9 navigation + content grid, `PageHeader` with export
 * actions, impact summary strip, filter controls, and contribution rows
 * (DOS/Give#1154).
 */
export default function MyContributionsLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải lịch sử ủng hộ của tôi..."
      className="container-page pt-6 pb-16 sm:pt-8 lg:grid lg:grid-cols-12 lg:gap-x-6 lg:pb-24"
    >
      <span className="sr-only">Đang tải lịch sử ủng hộ của tôi...</span>

      <div className="min-w-0 lg:col-span-3">
        <div className="flex items-center gap-6 overflow-hidden border-b border-border pb-3 lg:hidden">
          <Skeleton className="h-5 w-32 shrink-0" />
          <Skeleton className="h-5 w-28 shrink-0" />
          <Skeleton className="h-5 w-28 shrink-0" />
          <Skeleton className="h-5 w-24 shrink-0" />
        </div>
        <div className="hidden space-y-1 lg:block">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      </div>

      <div className="mt-8 min-w-0 space-y-8 lg:col-span-9 lg:mt-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
            <div className="min-w-0 flex-1 basis-80 space-y-3">
              <Skeleton className="h-9 w-56 max-w-full sm:h-11" />
              <Skeleton className="h-5 w-full max-w-xl" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-10 w-32 shrink-0" />
              <Skeleton className="h-10 w-24 shrink-0" />
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 space-y-2 card p-4 sm:p-6">
              <Skeleton className="h-4 w-28 max-w-full" />
              <Skeleton className="h-8 w-28 max-w-full" />
              <Skeleton className="h-4 w-32 max-w-full" />
            </div>
          ))}
        </div>

        <div className="divide-y divide-border card">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-5 w-32 max-w-full" />
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </div>
              <Skeleton className="h-10 w-28 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
