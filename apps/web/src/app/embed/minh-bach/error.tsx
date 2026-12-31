"use client"

import { EmbedErrorCard } from "@/components/embed/EmbedErrorCard"

/**
 * Fail-closed Vietnamese error boundary for `/embed/minh-bach`
 * (Give v113E, DOS/Give#1528; migrated to EmbedErrorCard in Give v120B,
 * DOS/Give#1601). Never reads or exposes internal runtime error details.
 */
export default function EmbedPlatformTransparencyErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  return (
    <EmbedErrorCard
      title="Không tải được bảng minh bạch"
      description="Give.vn không giữ tiền · 0% phí nền tảng. Hãy thử tải lại."
      href="https://give.vn/minh-bach"
      linkLabel="Xem sổ cái trên Give.vn"
      retry={retry}
      reset={reset}
    />
  )
}
