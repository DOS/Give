"use client"

import { Button, buttonClass } from "@/components/ui/Button"
import { ClockIcon } from "@/components/ui/icons"

/**
 * Fail-closed Vietnamese error boundary for `/embed/ho-so/[handle]`
 * (Give v107C, DOS/Give#1459). Never reads or exposes internal runtime error
 * details, digests, or stack traces.
 */
export default function EmbedOrganizerBadgeErrorPage({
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
      className="@container/card flex min-h-dvh w-full flex-col justify-center rounded-md border border-border bg-raised p-3 text-center text-fg @xs/card:p-4"
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-2">
        <span className="inline-flex size-9 items-center justify-center rounded bg-surface text-muted">
          <ClockIcon width={20} height={20} />
        </span>
        <h1 className="text-base font-semibold text-fg">Không tải được huy hiệu minh bạch</h1>
        <p className="text-sm text-muted">
          Tạm thời không tải được thẻ huy hiệu. Hãy thử tải lại hoặc đối chiếu trực tiếp trên Give.vn.
        </p>
        <div className="mt-1 flex w-full flex-col gap-2 @xs/card:w-auto @xs/card:flex-row @xs/card:flex-wrap @xs/card:justify-center">
          <a
            href="https://give.vn/kiem-tra"
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
          >
            Mở Give.vn/kiem-tra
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
