"use client"

import { EmbedErrorCard } from "@/components/embed/EmbedErrorCard"

/**
 * Fail-closed Vietnamese error boundary for `/embed/ho-so/[handle]`
 * (Give v107C, DOS/Give#1459; migrated to EmbedErrorCard in Give v120B,
 * DOS/Give#1601). Never reads or exposes internal runtime error details.
 */
export default function EmbedOrganizerBadgeErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  return (
    <EmbedErrorCard
      title="Không tải được huy hiệu minh bạch"
      description="Tạm thời không tải được thẻ huy hiệu. Hãy thử tải lại hoặc đối chiếu trực tiếp trên Give.vn."
      href="https://give.vn/kiem-tra"
      linkLabel="Mở Give.vn/kiem-tra"
      retry={retry}
      reset={reset}
    />
  )
}
