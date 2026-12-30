"use client"

import { Button, buttonClass } from "@/components/ui/Button"
import { ClockIcon } from "@/components/ui/icons"

/**
 * Fail-closed Vietnamese error boundary for `/embed/kiem-tra` (DOS/Give#1415).
 * Never reads or exposes internal runtime error details or stack traces.
 */
export default function EmbedKiemTraErrorPage({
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
      className="flex min-h-dvh w-full flex-col justify-center rounded-md border border-border bg-raised p-4 text-center text-fg"
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-2">
        <span className="inline-flex size-10 items-center justify-center rounded bg-surface text-muted">
          <ClockIcon width={24} height={24} />
        </span>
        <h1 className="text-base font-semibold text-fg">Không tải được tiện ích kiểm tra</h1>
        <p className="text-sm text-muted">
          Tiện ích kiểm tra tạm thời gặp sự cố hiển thị. Bạn có thể thử tải lại hoặc mở trực tiếp trang kiểm tra trên
          Give.vn.
        </p>
        <div className="mt-2 flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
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
