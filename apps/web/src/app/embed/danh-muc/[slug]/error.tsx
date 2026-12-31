"use client"

import { EmbedErrorCard } from "@/components/embed/EmbedErrorCard"

/**
 * Fail-closed Vietnamese error boundary for `/embed/danh-muc/[slug]`
 * (Give v114D, DOS/Give#1538; migrated to EmbedErrorCard in Give v120B,
 * DOS/Give#1601). Never reads or exposes internal runtime error details.
 */
export default function EmbedCategoryErrorPage({
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  return (
    <EmbedErrorCard
      title="Không tải được thẻ danh mục"
      description="Give.vn không giữ tiền · 0% phí nền tảng. Hãy thử tải lại."
      href="https://give.vn/danh-muc"
      linkLabel="Xem danh mục trên Give.vn"
      retry={retry}
      reset={reset}
    />
  )
}
