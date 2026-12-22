"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon } from "@/components/ui/icons"

/** Error boundary for `/u/[handle]` using Next.js 16.5.0 `{ error, retry }` (DOS/Give#1144). */
export default function OrganizerProfileErrorPage({
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  return (
    <EmptyState
      level={1}
      title="Không tải được hồ sơ người tổ chức"
      icon={<ClockIcon width={40} height={40} />}
      action={
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <ButtonLink href="/to-chuc" variant="secondary">
            Danh bạ tổ chức
          </ButtonLink>
          <Button onClick={() => retry()}>Thử lại</Button>
        </div>
      }
    >
      Hệ thống tạm thời chưa tải được hồ sơ công khai của người tổ chức lúc này. Hãy thử lại sau ít phút.
    </EmptyState>
  )
}
