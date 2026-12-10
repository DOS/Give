"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/reports` (Next.js 16 `{ error, retry }` contract).
 * Fails closed when moderation queue queries error instead of showing fabricated 0 counts.
 */
export default function AdminReportsError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được bảng kiểm duyệt báo cáo chiến dịch</h1>
      <Callout tone="danger">
        Có lỗi khi đọc hàng đợi báo cáo chiến dịch từ hệ thống. Hãy thử lại; nếu vẫn lỗi, hãy tải lại trang sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
