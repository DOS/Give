import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Co-organizer invitation shimmer skeleton (`/invites/[token]`): matches the
 * centered single-column invite card, permission callout, and action row
 * (DOS/Give#1356).
 */
export default function InviteAcceptLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải lời mời đồng tổ chức...">
      <span className="sr-only">Đang tải lời mời đồng tổ chức...</span>

      <div className="container-page py-12 sm:py-16">
        <div className="max-w-160 space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-6 w-36" />
              <Skeleton className="h-6 w-28" />
            </div>
            <Skeleton className="h-9 w-full max-w-lg sm:h-11" />
            <Skeleton className="h-5 w-full max-w-xl" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>

          <div className="space-y-3 rounded-md bg-surface p-4">
            <Skeleton className="h-5 w-52 max-w-full" />
            <div className="space-y-2.5">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          </div>

          <div className="space-y-4 border-t border-border pt-6">
            <Skeleton className="h-4 w-72 max-w-full" />
            <div className="flex flex-col gap-3 sm:flex-row">
              <Skeleton className="h-13 w-full sm:w-48" />
              <Skeleton className="h-13 w-full sm:w-32" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
