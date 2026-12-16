import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign public statement ledger shimmer skeleton (`/chien-dich/[slug]/sao-ke`):
 * matches the back link, ledger masthead + export buttons, tab bar, 8/4 grid
 * with financial KPI receipt card, search/filter card, and transaction rows
 * (DOS/Give#754).
 */
export default function CampaignStatementLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải sao kê chiến dịch..."
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải sao kê chiến dịch...</span>

      <Skeleton className="h-5 w-56 max-w-full" />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <Skeleton className="h-9 w-64 max-w-full sm:h-11" />
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>

      <div className="mt-6 flex items-center gap-6 overflow-hidden border-b border-border pb-3">
        <Skeleton className="h-5 w-24 shrink-0" />
        <Skeleton className="h-5 w-20 shrink-0" />
        <Skeleton className="h-5 w-28 shrink-0" />
      </div>

      <div className="mt-6 max-w-[68ch] space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </div>

      <div className="mt-8 flex flex-col gap-8 lg:grid lg:grid-cols-12 lg:gap-x-6">
        <div className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:self-start">
          <div className="min-w-0 space-y-4 card p-4 sm:p-6">
            <div className="flex gap-3">
              <Skeleton className="size-10 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-6 w-40 max-w-full" />
                <Skeleton className="h-4 w-full" />
              </div>
            </div>
            <div className="space-y-3 border-t border-dashed border-border pt-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center justify-between gap-4">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-5 w-24" />
                </div>
              ))}
            </div>
            <div className="space-y-3 border-t border-border pt-3">
              {[0, 1].map((i) => (
                <div key={i} className="flex items-center justify-between gap-4">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-5 w-24" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-6 lg:col-span-8 lg:row-start-1">
          <div className="flex items-center gap-2 overflow-hidden">
            <Skeleton className="h-7 w-20 shrink-0" />
            <Skeleton className="h-7 w-24 shrink-0" />
            <Skeleton className="h-7 w-24 shrink-0" />
            <Skeleton className="h-7 w-32 shrink-0" />
          </div>

          <div className="space-y-4 card p-4 sm:p-6">
            <div className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-11 w-full" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full" />
              </div>
              <div className="min-w-0 space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full" />
              </div>
            </div>
          </div>

          <div className="divide-y divide-border card">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-6 w-20 shrink-0" />
                    <Skeleton className="h-5 w-44 max-w-full" />
                  </div>
                  <Skeleton className="h-4 w-56 max-w-full" />
                </div>
                <Skeleton className="h-6 w-28 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
