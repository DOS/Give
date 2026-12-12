import { buildDecree93OgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Tự kiểm tra tuân thủ Nghị định 93/2021/NĐ-CP & Biểu mẫu công khai · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic Open Graph card for `/nghi-dinh-93` (DOS/Give#545).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function Decree93OpenGraphImage() {
  return renderBrandOgCard(buildDecree93OgCardModel())
}
