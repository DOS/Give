import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Printable event poster shimmer skeleton (`/chien-dich/[slug]/ap-phich`):
 * matches the A4/A5 toolbar, paper preview stage, brand header, live progress
 * snapshot, and dual vector QR code grid (DOS/Give#1164).
 */
export default function CampaignPosterLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải bản in áp phích chiến dịch..."
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải bản in áp phích chiến dịch...</span>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <Skeleton className="h-5 w-40 max-w-full" />
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton className="h-11 w-28" />
          <Skeleton className="h-11 w-32" />
        </div>
      </div>

      <Skeleton className="mt-4 h-4 w-full max-w-xl" />

      <div className="mt-6 rounded-md bg-surface p-4 sm:p-8">
        <div className="mx-auto w-full max-w-[794px] space-y-6 card p-4 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-center gap-2">
              <Skeleton className="size-7 shrink-0" />
              <Skeleton className="h-5 w-28" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-6 w-32" />
            </div>
          </div>

          <div className="space-y-3">
            <Skeleton className="h-9 w-full sm:h-11" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-48 max-w-full" />
          </div>

          <div className="space-y-3 rounded-md bg-surface p-4 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-9 w-44 max-w-full" />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-36" />
              </div>
            </div>
            <Skeleton className="h-2.5 w-full" />
          </div>

          <div className="grid grid-cols-1 gap-6 border-t border-border pt-6 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="flex flex-col items-center gap-3">
                <Skeleton className="h-6 w-44 max-w-full" />
                <Skeleton className="size-44 max-w-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-32" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
