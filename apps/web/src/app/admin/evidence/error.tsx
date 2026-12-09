"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/evidence` (Next.js 16 `{ error, retry }` contract).
 * Fails closed when evidence moderation queries error instead of showing 0 counts.
 */
export default function AdminEvidenceError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được trung tâm kiểm duyệt chứng từ</h1>
      <Callout tone="danger">
        Có lỗi khi đọc dữ liệu ảnh chứng từ hoặc báo cáo từ hệ thống. Hãy thử lại; nếu vẫn lỗi, hãy tải lại trang sau ít
        phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
