import { Skeleton } from "@/components/ui/Skeleton"

/** Shimmer loading skeleton for `/email/confirm` (DOS/Give#1178). */
export default function ConfirmCampaignEmailLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang xác nhận email...">
      <span className="sr-only">Đang tải trang xác nhận email...</span>

      <div className="container-page flex flex-col items-center py-16 sm:py-24">
        <Skeleton className="h-10 w-10" />
        <Skeleton className="mt-4 h-9 w-80 max-w-full sm:h-11" />
        <Skeleton className="mt-3 h-5 w-full max-w-xl" />

        <div className="mt-8 w-full max-w-[68ch] space-y-3 rounded-md bg-surface p-4 sm:p-6">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-5/6" />
        </div>

        <div className="mt-8 flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
          <Skeleton className="h-12 w-full sm:w-44" />
          <Skeleton className="h-12 w-full sm:w-52" />
        </div>
      </div>
    </div>
  )
}
