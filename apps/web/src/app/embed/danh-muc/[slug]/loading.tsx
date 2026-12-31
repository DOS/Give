import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Pure Server Component shimmer skeleton for `/embed/danh-muc/[slug]`
 * (Give v114D, DOS/Give#1538).
 */
export default function EmbedCategoryLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải thẻ minh bạch danh mục..."
      className="@container/card flex min-h-dvh w-full flex-col justify-between gap-3 rounded-md border border-border bg-raised p-3 @xs/card:p-4"
    >
      <span className="sr-only">Đang tải thẻ minh bạch danh mục...</span>

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Skeleton className="size-9 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-44 max-w-full" />
              <Skeleton className="h-6 w-14 shrink-0" />
            </div>
            <Skeleton className="h-4 w-60 max-w-full" />
          </div>
        </div>
        <Skeleton className="h-4 w-12 shrink-0" />
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-border pt-3 @md/card:grid-cols-4">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-5 w-14" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-28 max-w-full" />
          <Skeleton className="h-5 w-28 max-w-full" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-5 w-14" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-20 max-w-full" />
          <Skeleton className="h-5 w-14" />
        </div>
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-3 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
        <Skeleton className="h-4 w-44 max-w-full" />
        <Skeleton className="h-11 w-full shrink-0 @sm/card:w-44" />
      </div>
    </div>
  )
}
