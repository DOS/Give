"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Fail-closed error boundary for `/admin/statements` (DOS/Give#1356).
 * Preserves the admin layout frame and never fabricates statement or trust data.
 */
export default function AdminStatementsErrorPage({
  retry,
  reset,
}: {
  error: Error & { digest?: string }
  retry?: () => void
  reset?: () => void
}) {
  const handleRetry = () => {
    if (typeof retry === "function") {
      retry()
      return
    }
    reset?.()
  }

  return (
    <div className="max-w-160 space-y-6" role="alert">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được bàn đối soát sao kê</h1>
      <Callout tone="danger">
        Có lỗi khi đọc dữ liệu đối soát sao kê ngân hàng từ hệ thống. Để đảm bảo số liệu tài chính luôn chính xác, trang
        không hiển thị số liệu mặc định. Hãy thử tải lại; nếu lỗi tiếp diễn, vui lòng thử lại sau ít phút.
      </Callout>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handleRetry}>Thử tải lại</Button>
        <ButtonLink href="/admin" variant="secondary">
          Về trang quản trị
        </ButtonLink>
      </div>
    </div>
  )
}
