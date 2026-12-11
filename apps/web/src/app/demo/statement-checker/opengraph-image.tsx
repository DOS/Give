import {
  buildStatementCheckerOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"

export const alt = "Thử đọc & đối soát sao kê ngân hàng trong 5 giây · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/demo/statement-checker` (DOS/Give#529).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function StatementCheckerOpenGraphImage() {
  return renderBrandOgCard(buildStatementCheckerOgCardModel())
}
