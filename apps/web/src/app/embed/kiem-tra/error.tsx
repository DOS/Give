"use client"

import { EmbedErrorCard } from "@/components/embed/EmbedErrorCard"

/**
 * Fail-closed Vietnamese error boundary for `/embed/kiem-tra`
 * (DOS/Give#1415; migrated to EmbedErrorCard in Give v120B, DOS/Give#1601).
 * Never reads or exposes internal runtime error details.
 */
export default function EmbedKiemTraErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  return (
    <EmbedErrorCard
      title="Không tải được tiện ích kiểm tra"
      description="Tiện ích kiểm tra tạm thời gặp sự cố hiển thị. Bạn có thể thử tải lại hoặc mở trực tiếp trang kiểm tra trên Give.vn."
      href="https://give.vn/kiem-tra"
      linkLabel="Mở Give.vn/kiem-tra"
      retry={retry}
      reset={reset}
    />
  )
}
