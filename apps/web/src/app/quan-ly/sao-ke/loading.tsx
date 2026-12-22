import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Statement upload & batch hub shimmer skeleton (`/quan-ly/sao-ke`):
 * matches `MeDetail`'s full-width container, `PageHeader`, account freshness
 * cards, upload form panel, and statement batch history table (DOS/Give#1154).
 */
export default function StatementsHubLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải trung tâm sao kê..."
      className="container-page space-y-12 pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải trung tâm sao kê...</span>

      <div className="space-y-3">
        <Skeleton className="h-5 w-40 max-w-full" />
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-80 space-y-3">
            <Skeleton className="h-9 w-56 max-w-full sm:h-11" />
            <Skeleton className="h-5 w-full max-w-2xl" />
          </div>
          <Skeleton className="h-11 w-36 shrink-0" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="min-w-0 space-y-2 card p-4 sm:p-6">
            <Skeleton className="h-4 w-28 max-w-full" />
            <Skeleton className="h-7 w-24 max-w-full" />
            <Skeleton className="h-4 w-36 max-w-full" />
          </div>
        ))}
      </div>

      <div className="max-w-160 space-y-5 card p-4 sm:p-6">
        <div className="space-y-2">
          <Skeleton className="h-6 w-48 max-w-full" />
          <Skeleton className="h-4 w-5/6" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-24 w-full rounded-md" />
        </div>
        <Skeleton className="h-11 w-36" />
      </div>

      <div className="divide-y divide-border card">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-5 w-36 max-w-full" />
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
            </div>
            <Skeleton className="h-9 w-28 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}
