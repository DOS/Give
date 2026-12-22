"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/** Error boundary for `/chien-dich/[slug]` using Next.js 16.5.0 `{ error, retry }` (DOS/Give#1144). */
export default function CampaignDetailErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <EmptyState
      level={1}
      title="Không tải được trang chiến dịch"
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
      Hệ thống tạm thời chưa tải được thông tin chiến dịch này. Hãy thử lại sau ít phút.
    </EmptyState>
  )
}
