"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/inbound` (Next.js 16 `{ error, retry }` contract).
 * Fails closed when inbound feed queries error instead of showing 0 parked events.
 */
export default function AdminInboundError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được giám sát sự kiện tiền vào</h1>
      <Callout tone="danger">
        Có lỗi khi đọc danh sách sự kiện tiền vào đang bị dừng từ hệ thống. Để tránh bỏ sót sự kiện sao kê hoặc thông
        báo ngân hàng, trang không hiển thị số liệu mặc định. Hãy thử lại; nếu vẫn lỗi, vui lòng tải lại sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
