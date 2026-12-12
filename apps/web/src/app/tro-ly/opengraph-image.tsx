import { buildAssistantOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Trợ lý AI Give · DOS Claw — Hướng dẫn Nghị định 93/2021, dự toán & phòng chống gian lận"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/tro-ly` (DOS/Give#577).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function AssistantOpenGraphImage() {
  return renderBrandOgCard(buildAssistantOgCardModel())
}
