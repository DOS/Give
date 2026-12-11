"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/** Error boundary for `/u/[handle]/report` using Next.js 16.5.0 `{ error, retry }`. */
export default function OrganizerReportError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <EmptyState
      level={1}
      title="Không tải được hồ sơ minh bạch"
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
      Hệ thống tạm thời chưa tải đủ dữ liệu sao kê công khai để lập hồ sơ chính xác. Hãy thử lại sau ít phút.
    </EmptyState>
  )
}
