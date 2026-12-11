import {
  buildOrganizerLandingOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"

export const alt = "Gây quỹ 0% phí nền tảng, tiền về thẳng tài khoản · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/for-organizers` (DOS/Give#519).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`).
 */
export default async function OrganizerLandingOpenGraphImage() {
  return renderBrandOgCard(buildOrganizerLandingOgCardModel())
}
