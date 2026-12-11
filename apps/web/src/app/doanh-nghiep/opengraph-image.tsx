import { buildSponsorLandingOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Tài trợ đối ứng 1:1 minh bạch từng giao dịch · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/doanh-nghiep` (DOS/Give#519).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`).
 */
export default async function SponsorLandingOpenGraphImage() {
  return renderBrandOgCard(buildSponsorLandingOgCardModel())
}
