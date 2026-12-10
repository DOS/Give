"use client"

import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/**
 * Error boundary for `/admin/roles` (Next.js 16 `{ error, retry }` contract).
 * Fails closed when staff RBAC directory or role-audit queries error instead of
 * fabricating empty staff lists or zero counts.
 */
export default function AdminRolesError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="max-w-160 space-y-6">
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được danh bạ phân quyền nhân sự</h1>
      <Callout tone="danger">
        Có lỗi khi đọc danh sách nhân sự hoặc nhật ký phân quyền từ hệ thống. Hãy thử lại; nếu vẫn lỗi, hãy tải lại
        trang sau ít phút.
      </Callout>
      <Button onClick={() => retry()}>Thử lại</Button>
    </div>
  )
}
