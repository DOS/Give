import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Contact & support hub shimmer skeleton (`/lien-he`): matches the hero
 * masthead, 3-intent quick-routing strip, and 2-column official support
 * channel panels (DOS/Give#1347).
 */
export default function ContactLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang liên hệ và hỗ trợ...">
      <span className="sr-only">Đang tải trang liên hệ và hỗ trợ...</span>

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0 space-y-4">
            <Skeleton className="h-6 w-48 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-xl sm:h-11" />
              <Skeleton className="h-9 w-2/3 max-w-md sm:h-11" />
            </div>
            <div className="max-w-[68ch] space-y-2 pt-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-56 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-12 lg:pt-16">
        <Skeleton className="h-8 w-72 max-w-full" />

        <div className="mt-6 grid gap-4 md:grid-cols-3 md:gap-6">
          {[0, 1, 2].map((intent) => (
            <div key={intent} className="min-w-0 space-y-4 card p-4 sm:p-6">
              <Skeleton className="size-10" />
              <Skeleton className="h-6 w-40 max-w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-5 w-32" />
            </div>
          ))}
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {[0, 1].map((channel) => (
            <div key={channel} className="min-w-0 space-y-3 rounded-md bg-surface p-6">
              <Skeleton className="h-6 w-48 max-w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-5 w-40" />
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
