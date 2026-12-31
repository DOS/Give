"use client"

import { EmbedErrorCard } from "@/components/embed/EmbedErrorCard"

/**
 * Fail-closed Vietnamese error boundary for `/embed/u/[handle]` (Give v120B,
 * DOS/Give#1601). Never reads or exposes internal runtime error details.
 */
export default function EmbedOrganizerErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  return (
    <EmbedErrorCard
      title="Không tải được hồ sơ minh bạch"
      description="Give.vn không giữ tiền · 0% phí nền tảng. Hãy thử tải lại."
      href="https://give.vn/to-chuc"
      linkLabel="Xem danh bạ trên Give.vn"
      retry={retry}
      reset={reset}
    />
  )
}
