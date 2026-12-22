"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/** Error boundary for `/doanh-nghiep` using Next.js 16 `{ error, retry }` (DOS/Give#1164). */
export default function ForSponsorsErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert">
      <EmptyState
        level={1}
        title="Không tải được trang tài trợ đối ứng doanh nghiệp"
        icon={<ClockIcon width={40} height={40} />}
        action={
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <ButtonLink href="/minh-bach" variant="secondary">
              Xem trang minh bạch
            </ButtonLink>
            <Button onClick={() => retry()}>Thử lại</Button>
          </div>
        }
      >
        Hệ thống tạm thời chưa tải được thông tin chương trình tài trợ đối ứng 1:1 lúc này. Các chiến dịch và số liệu
        công khai không bị ảnh hưởng — hãy thử tải lại trang sau ít phút.
      </EmptyState>
    </div>
  )
}
