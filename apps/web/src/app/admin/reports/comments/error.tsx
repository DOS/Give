"use client"

import Link from "next/link"

import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Fail-closed error boundary for `/admin/reports/comments` (DOS/Give#1356).
 * Preserves the admin layout frame and never fabricates empty moderation queues.
 */
export default function AdminCommentReportsErrorPage({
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
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được hàng chờ báo cáo bình luận</h1>
      <Callout tone="danger">
        Có lỗi khi đọc danh sách báo cáo bình luận từ hệ thống. Để tránh bỏ sót nội dung cần kiểm duyệt, trang không
        hiển thị số liệu mặc định. Hãy thử tải lại; nếu lỗi tiếp diễn, vui lòng thử lại sau ít phút.
      </Callout>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handleRetry}>Thử tải lại</Button>
        <ButtonLink href="/admin" variant="secondary">
          Về trang quản trị
        </ButtonLink>
        <Link href="/admin/reports" className="inline-flex min-h-11 items-center text-sm link">
          Báo cáo chiến dịch
        </Link>
      </div>
    </div>
  )
}
