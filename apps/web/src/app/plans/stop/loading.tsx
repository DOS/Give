import { Skeleton } from "@/components/ui/Skeleton"

/** Loading skeleton for `/plans/stop`, in the shape of its centered confirmation (DOS/Give#1616). */
export default function PlanStopLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang dừng ủng hộ hằng tháng...">
      <span className="sr-only">Đang tải trang dừng ủng hộ hằng tháng...</span>

      <div className="container-page flex flex-col items-center py-16 sm:py-24">
        <Skeleton className="h-10 w-10" />
        <Skeleton className="mt-4 h-9 w-80 max-w-full sm:h-11 sm:w-96" />
        <Skeleton className="mt-3 h-5 w-full max-w-[68ch]" />
        <Skeleton className="mt-2 h-5 w-full max-w-[68ch]" />
        <Skeleton className="mt-2 h-5 w-3/4 max-w-md" />

        <div className="mt-6 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
          <Skeleton className="h-11 w-full sm:w-60" />
          <Skeleton className="h-11 w-full sm:w-56" />
        </div>
      </div>
    </div>
  )
}
