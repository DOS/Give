import { Skeleton } from "@/components/ui/Skeleton"

/** Loading skeleton for `/email/unsubscribe`, in the shape of its confirmation card (DOS/Give#1616). */
export default function UnsubscribeLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang hủy nhận email...">
      <span className="sr-only">Đang tải trang hủy nhận email...</span>

      <div className="container-page flex flex-col items-center py-16 sm:py-24">
        <Skeleton className="h-10 w-10" />
        <Skeleton className="mt-4 h-9 w-80 max-w-full sm:h-11 sm:w-96" />
        <Skeleton className="mt-3 h-5 w-full max-w-[68ch]" />
        <Skeleton className="mt-2 h-5 w-3/4 max-w-md" />

        <div className="mt-8 grid w-full max-w-[68ch] gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-3 rounded-md bg-surface p-4 sm:p-6">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
          <div className="min-w-0 space-y-3 rounded-md bg-primary-soft p-4 sm:p-6">
            <Skeleton className="h-5 w-44 max-w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>

        <div className="mt-8 flex w-full max-w-[68ch] flex-col items-center justify-center gap-3 sm:flex-row">
          <Skeleton className="h-11 w-full sm:w-64" />
          <Skeleton className="h-11 w-full sm:w-56" />
        </div>
      </div>
    </div>
  )
}
