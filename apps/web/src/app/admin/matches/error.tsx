"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/matches` (Next.js 16 `{ error, retry }`
 * contract). Fails closed when sponsor matching or bank-transaction queries
 * error instead of fabricating empty lists or zero totals.
 */
export default function AdminMatchesError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được bảng quản trị tài trợ đối ứng</h1>
      <Callout tone="danger">
        Có lỗi khi đọc dữ liệu đợt tài trợ đối ứng hoặc giao dịch ngân hàng từ hệ thống. Hãy thử lại; nếu vẫn lỗi, hãy
        tải lại trang sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
