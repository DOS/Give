import { buildAboutOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Giới thiệu Give — Nền tảng gây quỹ minh bạch 0% phí, không giữ tiền · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/gioi-thieu` (DOS/Give#545).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function AboutOpenGraphImage() {
  return renderBrandOgCard(buildAboutOgCardModel())
}
