import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Comment reports moderation queue shimmer skeleton (`/admin/reports/comments`):
 * renders inside `AdminLayout` matching the report tabs, status filters, and
 * moderation cards (DOS/Give#1356).
 */
export default function AdminCommentReportsLoading() {
  return (
    <div
      className="space-y-8"
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải hàng chờ báo cáo bình luận..."
    >
      <span className="sr-only">Đang tải hàng chờ báo cáo bình luận...</span>

      <div className="space-y-3">
        <Skeleton className="h-10 w-64 max-w-full" />
        <Skeleton className="h-4 w-full max-w-[68ch]" />
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2].map((tab) => (
            <Skeleton key={tab} className="h-11 w-36" />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2].map((filter) => (
            <Skeleton key={filter} className="h-9 w-28" />
          ))}
        </div>
      </div>

      <div className="space-y-4">
        <Skeleton className="h-7 w-48 max-w-full" />
        {[0, 1].map((card) => (
          <div key={card} className="space-y-4 card p-4 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-6 w-28" />
              <Skeleton className="h-6 w-32" />
            </div>
            <Skeleton className="h-5 w-3/4 max-w-xl" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
            <div className="flex flex-wrap gap-3">
              <Skeleton className="h-11 w-32" />
              <Skeleton className="h-11 w-36" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
