"use client"

import { EmbedErrorCard } from "@/components/embed/EmbedErrorCard"

/**
 * Fail-closed Vietnamese error boundary for `/embed/doi-ung/[slug]`
 * (Give v120B, DOS/Give#1601). Never reads or exposes internal runtime error details.
 */
export default function EmbedCsrImpactErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  return (
    <EmbedErrorCard
      title="Không tải được thẻ tài trợ đối ứng"
      description="Give.vn không giữ tiền · 0% phí nền tảng. Hãy thử tải lại."
      href="https://give.vn/chien-dich"
      linkLabel="Xem chiến dịch trên Give.vn"
      retry={retry}
      reset={reset}
    />
  )
}
