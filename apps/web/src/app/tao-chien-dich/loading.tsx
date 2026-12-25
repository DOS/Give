import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign creation entry shimmer skeleton (`/tao-chien-dich`): matches the
 * header, 3-step guided launch stepper, 2-column form + live draft card
 * preview, and quiet support-tools footer strip (DOS/Give#1347).
 */
export default function StartCampaignLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang tạo chiến dịch...">
      <span className="sr-only">Đang tải trang tạo chiến dịch...</span>

      <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
        <div className="space-y-12">
          <div className="max-w-160 space-y-6">
            <div className="space-y-3">
              <Skeleton className="h-9 w-56 max-w-full sm:h-11" />
              <Skeleton className="h-4 w-full max-w-[68ch]" />
              <Skeleton className="h-4 w-4/5 max-w-xl" />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((step) => (
                <div
                  key={step}
                  className="flex min-w-0 items-start gap-3 rounded-md border border-border bg-surface p-3"
                >
                  <Skeleton className="size-6 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-full" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-8 lg:grid-cols-12">
            <div className="min-w-0 space-y-6 card p-4 sm:p-6 lg:col-span-8">
              <div className="space-y-2">
                <Skeleton className="h-6 w-48 max-w-full" />
                <Skeleton className="h-4 w-full max-w-lg" />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {[0, 1].map((kind) => (
                  <div key={kind} className="min-w-0 space-y-2 rounded-md border border-border bg-surface p-4">
                    <Skeleton className="h-5 w-36 max-w-full" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-11 w-full" />
              </div>

              <div className="space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-11 w-full" />
                <div className="flex flex-wrap gap-2 pt-1">
                  {[0, 1, 2, 3].map((chip) => (
                    <Skeleton key={chip} className="h-9 w-24" />
                  ))}
                </div>
              </div>

              <Skeleton className="h-12 w-full sm:w-64" />
            </div>

            <div className="min-w-0 lg:col-span-4">
              <div className="overflow-hidden card">
                <Skeleton className="aspect-video w-full rounded-none" />
                <div className="space-y-3 p-4 sm:p-6">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-6 w-5/6" />
                  <Skeleton className="h-2 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              </div>
            </div>
          </div>

          <div className="max-w-160 space-y-3 border-t border-border pt-6">
            <Skeleton className="h-4 w-32" />
            <div className="flex flex-wrap gap-4">
              {[0, 1, 2, 3].map((tool) => (
                <Skeleton key={tool} className="h-5 w-28" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
