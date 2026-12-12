"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/ai-screening` (Next.js 16 `{ error, retry }` contract).
 */
export default function AdminAiScreeningError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được bàn làm việc thẩm định AI</h1>
      <Callout tone="danger">
        Có lỗi khi tải dữ liệu hàng chờ thẩm định từ hệ thống. Hãy thử lại; nếu vẫn lỗi, hãy tải lại trang sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
