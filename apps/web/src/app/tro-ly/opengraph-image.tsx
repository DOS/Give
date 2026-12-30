import { buildAssistantOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Trợ lý AI Give — Hỏi đáp thiện nguyện minh bạch, Nghị định 93/2021 & kiểm tra an toàn"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/tro-ly` (DOS/Give#577, #1063, Give v109D, DOS/Give#1483).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized plain-Vietnamese text (zero outbound HTTP calls, zero PII).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function AssistantOpenGraphImage() {
  return renderBrandOgCard(buildAssistantOgCardModel())
}
