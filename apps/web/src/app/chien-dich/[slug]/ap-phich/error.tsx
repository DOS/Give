"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/** Error boundary for `/chien-dich/[slug]/ap-phich` using Next.js 16 `{ error, retry }` (DOS/Give#1164). */
export default function CampaignPosterErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert">
      <EmptyState
        level={1}
        title="Không tải được bản in áp phích chiến dịch"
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
        Hệ thống tạm thời chưa tải được bản xem trước áp phích và mã QR của chiến dịch này. Hãy thử tải lại trang sau ít
        phút.
      </EmptyState>
    </div>
  )
}
