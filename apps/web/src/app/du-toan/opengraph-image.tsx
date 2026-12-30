import { buildBudgetPlannerOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Lập dự toán & Lộ trình giải ngân chiến dịch minh bạch · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dedicated static-prerendered 1200x630 Open Graph card for `/du-toan`
 * (DOS/Give#553, hardened in Give v107E, DOS/Give#1461).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized plain-Vietnamese text (zero outbound HTTP calls, zero PII).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function BudgetPlannerOpenGraphImage() {
  return renderBrandOgCard(buildBudgetPlannerOgCardModel())
}
