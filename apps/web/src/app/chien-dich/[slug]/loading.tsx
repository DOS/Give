import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Campaign detail route shimmer skeleton (`/chien-dich/[slug]`): matches the
 * breadcrumb, 8/4 detail grid, 16:9 hero media, sticky funding sidebar box,
 * tab strip, and story measure (DOS/Give#754).
 */
export default function CampaignDetailLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải thông tin chiến dịch..."
      className="container-page pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải thông tin chiến dịch...</span>

      <div className="hidden items-center gap-2 sm:flex">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-32" />
      </div>

      <div className="flex flex-col gap-6 sm:mt-4 lg:grid lg:grid-cols-12 lg:grid-rows-[auto_auto_auto_1fr] lg:gap-x-6">
        <div className="min-w-0 max-lg:order-2 lg:col-span-8 lg:row-start-1">
          <Skeleton className="h-6 w-28" />
          <div className="mt-3 space-y-2">
            <Skeleton className="h-9 w-full sm:h-11" />
            <Skeleton className="h-9 w-3/4 sm:h-11" />
          </div>
          <div className="mt-4 flex items-center gap-3">
            <Skeleton className="size-9 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="h-5 w-44 max-w-full" />
              <Skeleton className="h-4 w-36 max-w-full" />
            </div>
          </div>
        </div>

        <div className="-mx-4 aspect-video overflow-hidden max-lg:order-1 sm:mx-0 sm:rounded-md lg:col-span-8 lg:row-start-2">
          <Skeleton className="h-full w-full rounded-none sm:rounded-md" />
        </div>

        <div className="min-w-0 max-lg:order-3 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-span-4 lg:row-start-1 lg:self-start">
          <div className="min-w-0 space-y-4 card p-4 sm:p-6 lg:shadow-float">
            <div className="space-y-2">
              <Skeleton className="h-9 w-48 max-w-full" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
            <Skeleton className="h-2 w-full" />
            <div className="grid grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="min-w-0 space-y-1">
                  <Skeleton className="h-6 w-12 max-w-full" />
                  <Skeleton className="h-4 w-20 max-w-full" />
                </div>
              ))}
            </div>
            <div className="space-y-3 pt-2">
              <Skeleton className="h-13 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
            <div className="space-y-2 border-t border-border pt-4">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-full" />
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-8 max-lg:order-4 lg:col-span-8 lg:row-start-3 lg:pt-2">
          <div className="flex items-center gap-6 overflow-hidden border-b border-border pb-3">
            <Skeleton className="h-5 w-24 shrink-0" />
            <Skeleton className="h-5 w-20 shrink-0" />
            <Skeleton className="h-5 w-24 shrink-0" />
            <Skeleton className="h-5 w-28 shrink-0" />
          </div>
          <div className="max-w-[68ch] space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      </div>
    </div>
  )
}
