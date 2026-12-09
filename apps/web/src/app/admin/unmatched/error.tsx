"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Next.js 16 error boundary for `/admin/unmatched` (DOS/Give#455).
 * Uses `{ error, retry }` (not `reset`) so finance/admin staff can safely retry
 * after a transient database/RPC failure without losing the admin navigation frame.
 */
export default function AdminUnmatchedError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được bàn đối soát giao dịch chưa khớp</h1>
      <Callout tone="danger">
        Có lỗi khi tải dữ liệu đối soát từ hệ thống. Để đảm bảo số liệu tài chính luôn chính xác, trang không hiển thị
        số liệu ước lượng. Hãy thử tải lại; nếu lỗi tiếp diễn, vui lòng thử lại sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
