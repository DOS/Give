"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { BellIcon } from "@/components/ui/icons"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

/**
 * Fail-closed error boundary for `/email/unsubscribe` (DOS/Give#1616). It also
 * covers the page shown after the form was sent, so it never says whether the
 * address was unsubscribed, and it names Give's email as another way to stop.
 */
export default function UnsubscribeErrorPage({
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
        title="Không tải được trang hủy nhận email"
        icon={<BellIcon width={40} height={40} />}
        action={
          <div className="flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink href="/" variant="secondary" className="max-sm:w-full">
              Về trang chủ
            </ButtonLink>
            <Button onClick={handleRetry} className="max-sm:w-full">
              Thử lại
            </Button>
          </div>
        }
      >
        Hãy thử lại hoặc mở lại đường dẫn &ldquo;Hủy đăng ký&rdquo; trong email sau ít phút. Nếu vẫn chưa được, gửi
        email tới{" "}
        <a href={GIVE_CONTACT_HREF} className="link">
          {GIVE_CONTACT_EMAIL}
        </a>{" "}
        để Give hỗ trợ hủy nhận email.
      </EmptyState>
    </div>
  )
}
