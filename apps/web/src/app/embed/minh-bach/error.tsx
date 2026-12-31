"use client"

import { Button, buttonClass } from "@/components/ui/Button"
import { ClockIcon } from "@/components/ui/icons"

/**
 * Fail-closed Vietnamese error boundary for `/embed/minh-bach`
 * (Give v113E, DOS/Give#1528). Never reads or exposes internal runtime error
 * details, digests, or stack traces.
 */
export default function EmbedPlatformTransparencyErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  const handleRetry = () => {
    if (typeof retry === "function") {
      retry()
      return
    }
    reset?.()
  }

  return (
    <div
      role="alert"
      className="@container/card flex min-h-dvh w-full flex-col justify-center rounded-md border border-border bg-raised p-2.5 text-center text-fg @xs/card:p-4"
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-1.5 @xs/card:gap-2">
        <span className="inline-flex size-8 items-center justify-center rounded bg-surface text-muted @xs/card:size-9">
          <ClockIcon width={18} height={18} />
        </span>
        <h1 className="text-base font-semibold text-fg">Không tải được bảng minh bạch</h1>
        <p className="text-sm text-muted">Give.vn không giữ tiền · 0% phí nền tảng. Hãy thử tải lại.</p>
        <div className="mt-1 flex w-full flex-col gap-2 @xs/card:w-auto @xs/card:flex-row @xs/card:flex-wrap @xs/card:justify-center">
          <a
            href="https://give.vn/minh-bach"
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
          >
            Xem sổ cái trên Give.vn
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
          <Button type="button" size="sm" className="min-h-11" onClick={handleRetry}>
            Thử tải lại
          </Button>
        </div>
      </div>
    </div>
  )
}
