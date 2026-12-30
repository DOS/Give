"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/**
 * Fail-closed Vietnamese error boundary for `/huong-dan/[slug]` (Give v106B,
 * DOS/Give#1447). Prefers Next.js 16 `retry()` (refreshes server segment +
 * resets boundary) and falls back to `reset()` when invoked with standard App
 * Router props.
 */
export default function PublicGuideDetailErrorPage({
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
    <div role="alert">
      <EmptyState
        level={1}
        title="Không tải được trang hướng dẫn chi tiết"
        icon={<ClockIcon width={40} height={40} />}
        action={
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
            <ButtonLink href="/" variant="ghost" className="min-h-11">
              Về trang chủ
            </ButtonLink>
            <ButtonLink href="/huong-dan" variant="secondary" className="min-h-11">
              Về trung tâm hướng dẫn
            </ButtonLink>
            <Button onClick={handleRetry} className="min-h-11">
              Thử tải lại
            </Button>
          </div>
        }
      >
        Trang hướng dẫn này tạm thời gặp sự cố hiển thị. Bạn hãy thử tải lại trang hoặc quay về trung tâm hướng dẫn để
        xem toàn bộ tài liệu miễn phí.
      </EmptyState>
    </div>
  )
}
