"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/**
 * Fail-closed Vietnamese error boundary for `/tro-ly` (DOS/Give#1346).
 * Prefers Next.js 16 `retry()` (refreshes server segment + resets boundary) and
 * falls back to `reset()` when invoked with standard App Router props.
 */
export default function PublicAssistantErrorPage({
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
        title="Không tải được Trợ lý AI Give"
        icon={<ClockIcon width={40} height={40} />}
        action={
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
            <ButtonLink href="/" variant="ghost">
              Về trang chủ
            </ButtonLink>
            <ButtonLink href="/chien-dich" variant="secondary">
              Khám phá chiến dịch
            </ButtonLink>
            <Button onClick={handleRetry}>Thử tải lại</Button>
          </div>
        }
      >
        Trang hỏi đáp Trợ lý AI Give tạm thời gặp sự cố hiển thị. Hội thoại chỉ lưu tạm trong phiên hiện tại — hãy thử
        tải lại trang sau ít phút.
      </EmptyState>
    </div>
  )
}
