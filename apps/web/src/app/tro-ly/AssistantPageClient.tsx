"use client"

import { DosClawChatPanel } from "@/components/assistant/DosClawChatPanel"

/**
 * Client wrapper for the public Give AI Assistant page (`/tro-ly`, DOS/Give#574).
 * Keeps `/tro-ly/page.tsx` a pure Server Component while mounting the reusable
 * streaming `DosClawChatPanel` in `public` mode.
 */
export function AssistantPageClient() {
  return (
    <DosClawChatPanel
      mode="public"
      sendButtonVariant="primary"
      headingLevel="h3"
      titleVi="Trợ lý AI Give (powered by DOS Claw)"
      subtitleVi="Đặt câu hỏi bằng tiếng Việt về Nghị định 93/2021, mô hình không giữ tiền, đối soát tự động dưới 60 giây cho 15 ngân hàng, dự toán, đối ứng CSR 1:1 và phòng chống gian lận."
    />
  )
}
