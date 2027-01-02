"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/**
 * Fail-closed Vietnamese error boundary for `/du-toan-goi-von` (Give v139C, DOS/Give#1810).
 * Never accesses or leaks internal error details.
 */
export default function CrowdfundingCalculatorErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  const handleRetry = () => {
    if (typeof retry === "function") {
      retry()
      return
    }
    reset?.()
  }

  return (
    <div role="alert">
      <EmptyState
        level={1}
        title="Không tải được công cụ dự toán gọi vốn cộng đồng"
        icon={<ClockIcon width={40} height={40} />}
        action={
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
            <ButtonLink href="/" variant="ghost">
              Về trang chủ
            </ButtonLink>
            <ButtonLink href="/du-toan" variant="secondary">
              Mở lập dự toán chung
            </ButtonLink>
            <Button onClick={handleRetry}>Thử tải lại</Button>
          </div>
        }
      >
        Bảng tính ngân sách gọi vốn tạm thời gặp sự cố hiển thị. Dữ liệu chỉ được xử lý ngay trên trình duyệt, vui lòng
        thử tải lại trang.
      </EmptyState>
    </div>
  )
}
