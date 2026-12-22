"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/audit` (Next.js 16 `{ error, retry }` contract).
 * Fails closed when audit-log or RBAC queries error instead of
 * fabricating empty audit history.
 */
export default function AdminAuditError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được nhật ký kiểm toán</h1>
      <Callout tone="danger">
        Có lỗi khi đọc dữ liệu nhật ký kiểm toán từ hệ thống. Hãy thử lại; nếu vẫn lỗi, hãy tải lại trang sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
