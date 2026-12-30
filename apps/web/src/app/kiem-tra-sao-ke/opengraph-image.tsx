import {
  buildStatementCheckerOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"

export const alt = "Thử đọc & đối soát sao kê PDF, CSV, Excel 47 ngân hàng Việt Nam · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dedicated static-prerendered 1200x630 Open Graph card for `/kiem-tra-sao-ke`
 * (DOS/Give#529, hardened in Give v107E, DOS/Give#1461).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized plain-Vietnamese text (zero outbound HTTP calls, zero PII).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function StatementCheckerOpenGraphImage() {
  return renderBrandOgCard(buildStatementCheckerOgCardModel())
}
