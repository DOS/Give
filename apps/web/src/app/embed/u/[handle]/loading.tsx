import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Pure Server Component shimmer skeleton for `/embed/u/[handle]` (Give v120B,
 * DOS/Give#1601).
 *
 * Intentionally stays on the neutral Light surface tokens because Next.js App
 * Router `loading.tsx` Server Components cannot read `searchParams` directly;
 * the resolved page and client `EmbedErrorCard` apply `data-embed-theme`.
 */
export default function EmbedOrganizerLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải hồ sơ minh bạch..."
      className="@container/card flex min-h-dvh w-full flex-col justify-between gap-3 rounded-md border border-border bg-raised p-3 @xs/card:p-4"
    >
      <span className="sr-only">Đang tải hồ sơ minh bạch...</span>

      <div className="flex items-start gap-3">
        <Skeleton className="size-10 shrink-0" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Skeleton className="h-6 w-24 shrink-0" />
              <Skeleton className="h-6 w-16 shrink-0" />
            </div>
            <Skeleton className="h-4 w-10 shrink-0" />
          </div>
          <Skeleton className="h-5 w-48 max-w-full" />
          <Skeleton className="h-4 w-28 max-w-full" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-border pt-3 @md/card:grid-cols-4">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-5 w-28 max-w-full" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-5 w-14" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-28 max-w-full" />
          <Skeleton className="h-5 w-12" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-5 w-12" />
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-3 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
        <Skeleton className="h-4 w-48 max-w-full" />
        <Skeleton className="h-11 w-full shrink-0 @sm/card:w-44" />
      </div>
    </div>
  )
}
