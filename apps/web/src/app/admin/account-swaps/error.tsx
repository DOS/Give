"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/account-swaps` (Next.js 16 `{ error, retry }`
 * contract). Fails closed when account-swap governance queries error instead of
 * fabricating empty queues or zero counts.
 */
export default function AdminAccountSwapsError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được hàng đợi đổi tài khoản nhận</h1>
      <Callout tone="danger">
        Có lỗi khi đọc dữ liệu yêu cầu đổi tài khoản từ hệ thống. Hãy thử lại; nếu vẫn lỗi, hãy tải lại trang sau ít
        phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
