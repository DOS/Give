import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Public Vietnamese AI assistant shimmer skeleton (`/tro-ly`): matches the
 * chat-first compact header, role tabs, conversational card, and 3-column
 * topic cards below the fold (DOS/Give#1346).
 */
export default function PublicAssistantLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải Trợ lý AI Give...">
      <span className="sr-only">Đang tải Trợ lý AI Give...</span>

      <section className="container-page pt-6 pb-8 sm:pt-8 sm:pb-12">
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-9 w-64 max-w-full sm:h-11" />
          <Skeleton className="h-5 w-full max-w-xl" />
        </div>

        <div className="mt-4 space-y-4 card p-4 sm:p-6">
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-36" />
            ))}
          </div>

          <div className="space-y-3 rounded-md bg-surface p-4 sm:p-5">
            <Skeleton className="h-5 w-52 max-w-full" />
            <Skeleton className="h-4 w-full max-w-2xl" />
            <Skeleton className="h-4 w-5/6 max-w-xl" />
            <div className="flex flex-wrap gap-2 pt-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-9 w-48 max-w-full" />
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <Skeleton className="h-12 flex-1" />
            <Skeleton className="h-12 w-full sm:w-32" />
          </div>
        </div>

        <Skeleton className="mt-4 h-4 w-96 max-w-full" />
      </section>

      <section className="container-page border-t border-border py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 space-y-4 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="size-11 shrink-0" />
                <Skeleton className="h-6 w-28" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
