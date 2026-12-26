"use client"

import Link from "next/link"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { UsersIcon } from "@/components/ui/icons"

/** Fail-closed error boundary for `/invites/[token]` (DOS/Give#1356). */
export default function InviteAcceptErrorPage({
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
        title="Không tải được lời mời đồng tổ chức"
        icon={<UsersIcon width={40} height={40} />}
        action={
          <div className="flex w-full flex-col items-center gap-3">
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <ButtonLink href="/chien-dich" variant="secondary">
                Khám phá chiến dịch
              </ButtonLink>
              <Button onClick={handleRetry}>Thử tải lại</Button>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <Link
                href="/quan-ly/chien-dich"
                className="inline-flex min-h-11 items-center justify-center text-sm link"
              >
                Chiến dịch của tôi
              </Link>
              <Link href="/" className="inline-flex min-h-11 items-center justify-center text-sm link">
                Về trang chủ
              </Link>
            </div>
          </div>
        }
      >
        Hệ thống tạm thời chưa tải hoặc kiểm tra được trạng thái lời mời lúc này. Nếu bạn vừa bấm chấp nhận lời mời, hãy
        kiểm tra lại trong mục Chiến dịch của tôi trước khi mở lại liên kết.
      </EmptyState>
    </div>
  )
}
