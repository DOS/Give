import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Public organizer profile shimmer skeleton (`/u/[handle]`): matches the
 * avatar/identity header + follow CTA, transparency scorecard card, utility
 * action strip, and campaign grid to minimize CLS (DOS/Give#1131).
 */
export default function OrganizerProfileLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải hồ sơ người tổ chức..."
      className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24"
    >
      <span className="sr-only">Đang tải hồ sơ người tổ chức...</span>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
        <div className="flex min-w-0 flex-1 items-start gap-4 sm:gap-6">
          <Skeleton className="size-16 shrink-0 rounded-full sm:size-20" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-6 w-28" />
              <Skeleton className="h-6 w-20" />
            </div>
            <Skeleton className="h-9 w-64 max-w-full sm:h-11" />
            <Skeleton className="h-4 w-52 max-w-full" />
            <div className="space-y-2 pt-2">
              <Skeleton className="h-4 w-full max-w-xl" />
              <Skeleton className="h-4 w-3/4 max-w-lg" />
            </div>
          </div>
        </div>
        <Skeleton className="h-11 w-36 shrink-0" />
      </div>

      <div className="mt-6 space-y-4 card p-4 sm:mt-8 sm:p-6">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-6 w-56 max-w-full" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-border pt-4 lg:grid-cols-4 lg:gap-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="min-w-0 space-y-1.5">
              <Skeleton className="h-4 w-28 max-w-full" />
              <Skeleton className="h-8 w-24 max-w-full" />
              <Skeleton className="h-4 w-32 max-w-full" />
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-40 max-sm:h-11" />
        <Skeleton className="h-9 w-36 max-sm:h-11" />
        <Skeleton className="h-9 w-36 max-sm:h-11" />
      </div>

      <div className="mt-10 space-y-6">
        <Skeleton className="h-8 w-56 max-w-full" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 overflow-hidden card">
              <Skeleton className="aspect-video w-full rounded-none" />
              <div className="space-y-3 p-4">
                <Skeleton className="h-6 w-24" />
                <div className="space-y-2">
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-3/4" />
                </div>
                <Skeleton className="h-2 w-full" />
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
