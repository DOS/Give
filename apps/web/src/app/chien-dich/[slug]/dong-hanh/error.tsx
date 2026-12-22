"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/** Error boundary for `/chien-dich/[slug]/dong-hanh` using Next.js 16 `{ error, retry }` (DOS/Give#1164). */
export default function PledgeErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert">
      <EmptyState
        level={1}
        title="Không tải được trang đồng hành dự án"
        icon={<ClockIcon width={40} height={40} />}
        action={
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <ButtonLink href="/chien-dich" variant="secondary">
              Khám phá chiến dịch
            </ButtonLink>
            <Button onClick={() => retry()}>Thử lại</Button>
          </div>
        }
      >
        Hệ thống tạm thời chưa tải được thông tin cam kết và phần quà của dự án này. Lỗi tải trang này không làm phát
        sinh khoản thu nào và không ảnh hưởng đến cam kết của bạn — hãy thử tải lại trang sau ít phút.
      </EmptyState>
    </div>
  )
}
