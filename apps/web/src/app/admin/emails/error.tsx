"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/emails` (Next.js 16 `{ error, retry }` contract).
 * Fails closed when email outbox health queries error instead of showing 0 counts.
 */
export default function AdminEmailsError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được giám sát gửi email</h1>
      <Callout tone="danger">
        Có lỗi khi đọc dữ liệu hàng chờ email từ hệ thống. Để tránh hiển thị sai trạng thái gửi email, trang không hiển
        thị số liệu mặc định. Hãy thử lại; nếu vẫn lỗi, vui lòng tải lại sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
