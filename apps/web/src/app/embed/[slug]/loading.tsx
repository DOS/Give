import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Pure Server Component shimmer skeleton for `/embed/[slug]` (Give v120B,
 * DOS/Give#1601).
 *
 * Intentionally stays on the neutral Light surface tokens because Next.js App
 * Router `loading.tsx` Server Components cannot read `searchParams` directly;
 * the resolved page and client `EmbedErrorCard` apply `data-embed-theme`.
 */
export default function EmbedCampaignLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải thẻ chiến dịch..."
      className="@container/card flex min-h-dvh w-full flex-col justify-between gap-3 rounded-md border border-border bg-raised p-3 @xs/card:p-4"
    >
      <span className="sr-only">Đang tải thẻ chiến dịch...</span>

      <div className="flex min-w-0 items-start gap-3">
        <Skeleton className="hidden aspect-video w-28 shrink-0 @sm/card:block @md/card:w-36" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Skeleton className="h-6 w-16 shrink-0" />
              <Skeleton className="h-6 w-20 shrink-0" />
            </div>
            <Skeleton className="h-4 w-10 shrink-0" />
          </div>
          <Skeleton className="h-5 w-5/6 max-w-md" />
          <Skeleton className="h-4 w-40 max-w-full" />
        </div>
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <Skeleton className="h-2 w-full" />
        <div className="flex flex-col gap-2 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-5 w-44 max-w-full" />
            <Skeleton className="h-4 w-56 max-w-full" />
          </div>
          <div className="flex w-full gap-2 @sm/card:w-auto">
            <Skeleton className="h-11 flex-1 @sm/card:w-36 @sm/card:flex-none" />
            <Skeleton className="h-11 flex-1 @sm/card:w-32 @sm/card:flex-none" />
          </div>
        </div>
      </div>
    </div>
  )
}
