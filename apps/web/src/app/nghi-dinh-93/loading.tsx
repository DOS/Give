import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Decree 93/2021 compliance self-assessment shimmer skeleton (`/nghi-dinh-93`):
 * matches the hero header, readiness score card, checklist rows, and 3-column
 * practical guide strip (DOS/Give#1346).
 */
export default function Decree93ChecklistLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải bảng tự kiểm tra Nghị định 93...">
      <span className="sr-only">Đang tải bảng tự kiểm tra Nghị định 93...</span>

      <section className="border-b border-border">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0 space-y-3">
            <Skeleton className="h-6 w-72 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-xl sm:h-11" />
            </div>
            <Skeleton className="h-5 w-full max-w-xl" />
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-56 max-w-full" />
              <Skeleton className="h-5 w-52 max-w-full" />
              <Skeleton className="h-5 w-36 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-8 sm:pt-12 lg:pt-16">
        <Skeleton className="h-8 w-96 max-w-full" />

        <div className="mt-4 space-y-5 card p-4 sm:mt-6 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <Skeleton className="h-5 w-48 max-w-full" />
              <Skeleton className="h-9 w-32" />
            </div>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-10 w-32" />
              ))}
            </div>
          </div>
          <Skeleton className="h-3 w-full" />
        </div>

        <div className="mt-6 divide-y divide-border card">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-start gap-4 p-4 sm:p-6">
              <Skeleton className="mt-0.5 size-6 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-full max-w-2xl" />
              </div>
              <Skeleton className="hidden h-6 w-24 shrink-0 sm:block" />
            </div>
          ))}
        </div>
      </section>

      <section className="container-page py-16 lg:py-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-96 max-w-full" />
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
