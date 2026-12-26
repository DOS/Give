import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign refund dossier shimmer skeleton (`/admin/refunds/[id]`): renders
 * inside `AdminLayout` with back-link, campaign heading, and outgoing transfer
 * dossier cards (DOS/Give#1356).
 */
export default function AdminCampaignRefundsLoading() {
  return (
    <div
      className="space-y-8"
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải hồ sơ ghi khoản hoàn tiền..."
    >
      <span className="sr-only">Đang tải hồ sơ ghi khoản hoàn tiền...</span>

      <div className="space-y-3">
        <Skeleton className="h-5 w-64 max-w-full" />
        <Skeleton className="h-10 w-80 max-w-full" />
        <Skeleton className="h-4 w-full max-w-[68ch]" />
        <Skeleton className="h-4 w-2/3 max-w-[44ch]" />
      </div>

      <div className="space-y-4">
        <Skeleton className="h-7 w-56 max-w-full" />
        {[0, 1].map((card) => (
          <div key={card} className="space-y-4 card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-6 w-44 max-w-full" />
              <Skeleton className="h-6 w-28" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((cell) => (
                <Skeleton key={cell} className="h-10 w-full" />
              ))}
            </div>
            <Skeleton className="h-11 w-48 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  )
}
