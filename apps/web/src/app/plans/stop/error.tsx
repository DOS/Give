"use client"

import Link from "next/link"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"

/**
 * Fail-closed error boundary for `/plans/stop` (DOS/Give#1616). It also covers
 * the page shown after the form was sent, so it never says whether the plan
 * stopped, and it links the signed-in page where the donor can check and stop.
 */
export default function PlanStopErrorPage({
  retry,
  reset,
}: {
  error: Error & { digest?: string }
  retry?: () => void
  reset?: () => void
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
        title="Không tải được trang dừng ủng hộ hằng tháng"
        action={
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
            <ButtonLink href="/" variant="secondary" className="w-full sm:w-auto">
              Về trang chủ
            </ButtonLink>
            <Button onClick={handleRetry} className="w-full sm:w-auto">
              Thử lại
            </Button>
          </div>
        }
      >
        Hãy thử lại sau ít phút, hoặc đăng nhập để xem và dừng kế hoạch ở trang{" "}
        <Link href="/quan-ly/dinh-ky" className="link">
          Ủng hộ hằng tháng
        </Link>
        . Give chỉ gửi lời nhắc và không bao giờ tự động thu tiền từ tài khoản của bạn.
      </EmptyState>
    </div>
  )
}
