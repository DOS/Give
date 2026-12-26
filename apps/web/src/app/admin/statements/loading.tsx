import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Bank statement reconciliation queue shimmer skeleton (`/admin/statements`):
 * renders inside `AdminLayout` with summary tiles and reconciliation queue
 * cards (DOS/Give#1356).
 */
export default function AdminStatementsLoading() {
  return (
    <div
      className="space-y-8"
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải bàn đối soát sao kê..."
    >
      <span className="sr-only">Đang tải bàn đối soát sao kê...</span>

      <div className="space-y-3">
        <Skeleton className="h-10 w-64 max-w-full" />
        <Skeleton className="h-4 w-full max-w-[68ch]" />
        <Skeleton className="h-4 w-2/3 max-w-[44ch]" />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((tile) => (
          <div key={tile} className="space-y-2 card p-4">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-8 w-20" />
          </div>
        ))}
      </div>

      <div className="space-y-4">
        <Skeleton className="h-7 w-56 max-w-full" />
        {[0, 1].map((card) => (
          <div key={card} className="space-y-4 card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-6 w-48 max-w-full" />
              <Skeleton className="h-6 w-28" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((cell) => (
                <Skeleton key={cell} className="h-10 w-full" />
              ))}
            </div>
            <Skeleton className="h-11 w-44 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  )
}
