import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Organizer directory shimmer skeleton (`/to-chuc`): matches the page heading,
 * search bar, segmented/filter rail, and 6-card 3-column organizer directory
 * grid to minimize CLS (DOS/Give#1131).
 */
export default function OrganizerDirectoryLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải danh bạ người tổ chức..."
      className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24"
    >
      <span className="sr-only">Đang tải danh bạ người tổ chức...</span>

      <Skeleton className="h-10 w-72 max-w-full sm:h-11" />
      <Skeleton className="mt-2 h-5 w-full max-w-2xl" />

      <div className="mt-6 flex max-w-[480px] gap-2">
        <Skeleton className="h-11 flex-1" />
        <Skeleton className="h-11 w-20 shrink-0" />
      </div>

      <div className="mt-6 flex flex-col gap-3 border-b border-border pb-4 sm:mt-8 sm:pb-6 md:flex-row md:items-center md:gap-2 lg:gap-3">
        <Skeleton className="h-11 w-64 max-w-full shrink-0" />
        <div className="flex items-center justify-between gap-2 md:hidden">
          <Skeleton className="h-11 w-32" />
          <Skeleton className="h-11 w-28" />
        </div>
        <div className="hidden min-w-0 flex-1 items-center gap-2 md:flex lg:gap-3">
          <Skeleton className="h-11 w-32 shrink-0" />
          <Skeleton className="h-11 w-36 shrink-0" />
          <Skeleton className="ml-auto h-11 w-36 shrink-0" />
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="min-w-0 space-y-4 card p-4 sm:p-6">
            <div className="flex min-w-0 items-start gap-3">
              <Skeleton className="size-12 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-5 w-20" />
                </div>
                <Skeleton className="h-6 w-4/5" />
                <Skeleton className="h-4 w-32 max-w-full" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-t border-border py-4">
              <div className="min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-28 max-w-full" />
                <Skeleton className="h-6 w-24 max-w-full" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-28 max-w-full" />
                <Skeleton className="h-6 w-16 max-w-full" />
              </div>
            </div>

            <div className="border-t border-border pt-3">
              <Skeleton className="h-4 w-2/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
