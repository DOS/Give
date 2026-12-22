import { Skeleton } from "@/components/ui/Skeleton"

/**
 * CSR 1:1 Impact Certificate shimmer skeleton (`/chien-dich/[slug]/doi-ung`):
 * matches the back/print toolbar, screen masthead, 3-column CSR impact summary
 * strip, campaign identity card, and per-sponsor breakdown table (DOS/Give#1164).
 */
export default function CsrImpactCertificateLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Đang tải chứng nhận tài trợ đối ứng..."
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24"
    >
      <span className="sr-only">Đang tải chứng nhận tài trợ đối ứng...</span>

      <div className="space-y-3">
        <Skeleton className="h-5 w-48 max-w-full" />
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton className="h-11 w-40" />
          <Skeleton className="h-11 w-36" />
        </div>
      </div>

      <header className="mt-6 space-y-3 border-b border-border pb-6">
        <Skeleton className="h-4 w-52 max-w-full" />
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-4 w-36" />
        </div>
        <Skeleton className="h-9 w-96 max-w-full sm:h-11" />
        <Skeleton className="h-7 w-72 max-w-full" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </header>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="min-w-0 space-y-2 rounded-md bg-surface p-4">
            <Skeleton className="h-4 w-36 max-w-full" />
            <Skeleton className="h-8 w-32 max-w-full" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </div>
        ))}
      </div>

      <div className="mt-8 space-y-8">
        <section className="space-y-6 card p-4 sm:p-6">
          <Skeleton className="h-7 w-72 max-w-full" />
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-5 w-48 max-w-full" />
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4 card p-4 sm:p-6">
          <Skeleton className="h-7 w-72 max-w-full" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-5 w-44 max-w-full" />
                <Skeleton className="h-4 w-32" />
              </div>
              <Skeleton className="h-6 w-28 shrink-0" />
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}
