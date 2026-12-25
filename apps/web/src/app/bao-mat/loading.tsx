import { Skeleton } from "@/components/ui/Skeleton"

/**
 * Privacy policy shimmer skeleton (`/bao-mat`): matches the Decree 13 hero
 * header, 30-second plain-Vietnamese summary box, table of contents, and
 * readable `max-w-[68ch]` legal prose sections (DOS/Give#1347).
 */
export default function PrivacyPolicyLoading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label="Đang tải trang chính sách bảo mật...">
      <span className="sr-only">Đang tải trang chính sách bảo mật...</span>

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0 space-y-4">
            <Skeleton className="h-6 w-60 max-w-full" />
            <div className="space-y-2">
              <Skeleton className="h-9 w-full max-w-2xl sm:h-11" />
              <Skeleton className="h-9 w-2/3 max-w-lg sm:h-11" />
            </div>
            <div className="max-w-[68ch] space-y-2 pt-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-72 max-w-full" />
            </div>

            <div className="mt-8 max-w-[68ch] space-y-4 rounded-md bg-primary-soft p-6">
              <Skeleton className="h-6 w-64 max-w-full" />
              <div className="space-y-3">
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="flex items-start gap-3">
                    <Skeleton className="mt-0.5 size-4 shrink-0" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-5/6" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="container-page pt-12 lg:pt-16">
        <div className="max-w-[68ch] space-y-3 rounded-md bg-surface p-6">
          <Skeleton className="h-6 w-28" />
          {[0, 1, 2, 3, 4].map((item) => (
            <Skeleton key={item} className="h-5 w-4/5 max-w-md" />
          ))}
        </div>
      </div>

      <div className="container-page space-y-12 pt-12 pb-16 lg:pb-24">
        {[0, 1].map((clause) => (
          <div key={clause} className="max-w-[68ch] space-y-4">
            <Skeleton className="h-7 w-96 max-w-full" />
            <div className="space-y-2.5">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
