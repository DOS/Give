"use client"

import Link from "next/link"

import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Fail-closed error boundary for `/admin/refunds/[id]` (DOS/Give#1356).
 * Preserves the admin layout frame and never fabricates financial figures.
 */
export default function AdminCampaignRefundsErrorPage({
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
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được hồ sơ ghi khoản hoàn tiền</h1>
      <Callout tone="danger">
        Có lỗi khi tải chi tiết các khoản tiền ra cần giải trình của chiến dịch. Để đảm bảo số liệu tài chính luôn chính
        xác, trang không hiển thị số liệu ước lượng. Hãy thử tải lại; nếu lỗi tiếp diễn, vui lòng thử lại sau ít phút.
      </Callout>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handleRetry}>Thử tải lại</Button>
        <ButtonLink href="/admin" variant="secondary">
          Về trang quản trị
        </ButtonLink>
        <Link href="/admin/refunds" className="inline-flex min-h-11 items-center text-sm link">
          Danh sách hoàn tiền
        </Link>
      </div>
    </div>
  )
}
