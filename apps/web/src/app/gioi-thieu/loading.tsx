import { Skeleton } from "@/components/ui/Skeleton"

/**
 * About Give landing page shimmer skeleton (`/gioi-thieu`): matches the hero
 * masthead, 3-column zero-custody architecture pillars, and 2-column funding
 * mode panels (DOS/Give#1347).
 */
export default function AboutLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang giới thiệu Give...">
      <span className="sr-only">Đang tải trang giới thiệu Give...</span>

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0 space-y-4">
            <Skeleton className="h-6 w-48 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-3/4 max-w-xl sm:h-11" />
            </div>
            <div className="max-w-[68ch] space-y-2 pt-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Skeleton className="h-12 w-48 max-w-full" />
              <Skeleton className="h-5 w-44 max-w-full" />
              <Skeleton className="h-5 w-40 max-w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="container-page pt-16 lg:pt-24">
        <div className="space-y-2">
          <Skeleton className="h-8 w-96 max-w-full" />
          <Skeleton className="h-4 w-full max-w-2xl" />
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {[0, 1, 2].map((pillar) => (
            <div key={pillar} className="min-w-0 space-y-3 rounded-md bg-surface p-6">
              <Skeleton className="size-11" />
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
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
          {[0, 1].map((mode) => (
            <div key={mode} className="min-w-0 space-y-4 rounded-md bg-surface p-6 lg:p-8">
              <Skeleton className="size-11" />
              <Skeleton className="h-6 w-56 max-w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-5 w-44" />
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
