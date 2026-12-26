import { buildAiCheckerOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Kiểm tra link kêu gọi thiện nguyện, SĐT, số tài khoản & ảnh chụp trước khi chuyển tiền · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/kiem-tra-ai` (DOS/Give#558, refreshed to
 * plain-Vietnamese Smart Campaign Link & Scam Checker 2.0 copy in DOS/Give#1387).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function AiCheckerOpenGraphImage() {
  return renderBrandOgCard(buildAiCheckerOgCardModel())
}
