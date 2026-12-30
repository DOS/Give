import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Pure Server Component shimmer skeleton for `/embed/kiem-tra` (DOS/Give#1415).
 */
export default function EmbedKiemTraLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải tiện ích kiểm tra độ tin cậy..."
      className="flex min-h-dvh w-full flex-col justify-between gap-3 rounded-md border border-border bg-raised p-4"
    >
      <span className="sr-only">Đang tải tiện ích kiểm tra độ tin cậy...</span>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Skeleton className="size-7 shrink-0" />
            <Skeleton className="h-5 w-48 max-w-full" />
          </div>
          <Skeleton className="h-4 w-12 shrink-0" />
        </div>
        <Skeleton className="h-4 w-5/6 max-w-md" />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Skeleton className="h-11 w-full flex-1" />
        <Skeleton className="h-11 w-full sm:w-36" />
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <Skeleton className="h-4 w-44 max-w-full" />
        <Skeleton className="hidden h-4 w-40 sm:block" />
      </div>
    </div>
  )
}
