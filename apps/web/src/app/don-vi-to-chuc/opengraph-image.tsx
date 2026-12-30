import {
  buildOrganizersLandingOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"

export const alt = "Gây quỹ 0% phí nền tảng, tiền về thẳng tài khoản · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dedicated static-prerendered 1200x630 Open Graph card for `/don-vi-to-chuc`
 * (DOS/Give#519, hardened in Give v108E, DOS/Give#1472).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized plain-Vietnamese text (zero outbound HTTP calls, zero PII).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function OrganizerLandingOpenGraphImage() {
  return renderBrandOgCard(buildOrganizersLandingOgCardModel())
}
