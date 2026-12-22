import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Organizer portfolio transparency report skeleton (`/u/[handle]/report`):
 * matches the action bar, header, 4-metric summary strip, and ledger table
 * with `motion-reduce:animate-none` via `<Skeleton>` (DOS/Give#1144).
 */
export default function OrganizerReportLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải hồ sơ minh bạch danh mục tổ chức..."
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải hồ sơ minh bạch danh mục tổ chức...</span>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <Skeleton className="h-5 w-44 max-w-full" />
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-44" />
          <Skeleton className="h-9 w-32" />
        </div>
      </div>

      <div className="mt-6 space-y-3 border-b border-border pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-5 w-48 max-w-full" />
        </div>
        <Skeleton className="h-9 w-80 max-w-full sm:h-11" />
        <div className="max-w-[68ch] space-y-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
        <div className="grid gap-4 pt-2 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="min-w-0 space-y-1.5">
              <Skeleton className="h-4 w-28 max-w-full" />
              <Skeleton className="h-5 w-40 max-w-full" />
            </div>
          ))}
        </div>
      </div>

      <div className="mt-8 space-y-8">
        <div className="space-y-6 rounded-md border border-border bg-raised p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <Skeleton className="size-10 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-7 w-72 max-w-full" />
              <Skeleton className="h-4 w-full max-w-xl" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="min-w-0 space-y-2 rounded-md bg-surface p-4">
                <Skeleton className="h-4 w-32 max-w-full" />
                <Skeleton className="h-7 w-28 max-w-full" />
                <Skeleton className="h-4 w-36 max-w-full" />
              </div>
            ))}
          </div>
          <div className="space-y-3 border-t border-border pt-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-4">
                <Skeleton className="h-4 w-56 max-w-full" />
                <Skeleton className="h-4 w-28 shrink-0" />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6">
          <Skeleton className="h-7 w-80 max-w-full" />
          <div className="divide-y divide-border">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-wrap items-center justify-between gap-4 py-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-5 w-64 max-w-full" />
                  <Skeleton className="h-4 w-40 max-w-full" />
                </div>
                <Skeleton className="h-5 w-28 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
