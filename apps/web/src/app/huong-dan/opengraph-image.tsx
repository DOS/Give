import { buildPublicGuidesOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Hướng dẫn thiện nguyện minh bạch · Give.vn"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dedicated 1200x630 Open Graph card for `/huong-dan` (Give v105B, DOS/Give#1436).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized plain-Vietnamese text (zero outbound HTTP calls, zero PII).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function PublicGuideHubOpenGraphImage() {
  return renderBrandOgCard(buildPublicGuidesOgCardModel())
}
