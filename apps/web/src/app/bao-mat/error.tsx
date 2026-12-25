"use client"

import Link from "next/link"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/** Fail-closed error boundary for `/bao-mat` (DOS/Give#1347). */
export default function PrivacyPolicyErrorPage({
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
        title="Không tải được trang chính sách bảo mật"
        icon={<ClockIcon width={40} height={40} />}
        action={
          <div className="flex w-full flex-col items-center gap-3">
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <ButtonLink href="/chien-dich" variant="secondary">
                Khám phá chiến dịch
              </ButtonLink>
              <Button onClick={handleRetry}>Thử tải lại</Button>
            </div>
            <Link href="/" className="inline-flex min-h-11 items-center justify-center text-sm link">
              Về trang chủ
            </Link>
          </div>
        }
      >
        Hệ thống tạm thời chưa hiển thị được nội dung chính sách bảo mật lúc này. Dữ liệu cá nhân của bạn không bị ảnh
        hưởng — bạn hãy thử tải lại trang sau ít phút.
      </EmptyState>
    </div>
  )
}
