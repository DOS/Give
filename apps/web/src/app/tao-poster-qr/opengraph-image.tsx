import { buildPosterStudioOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt =
  "Tạo Poster VietQR Minh Bạch · 47 ngân hàng tại Việt Nam · 100% cục bộ trên trình duyệt · Chuẩn Nghị định 93/2021"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/tao-poster-qr` (DOS/Give#587).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function PosterStudioOpenGraphImage() {
  return renderBrandOgCard(buildPosterStudioOgCardModel())
}
