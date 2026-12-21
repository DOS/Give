import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard, type BrandOgCardModel } from "@/lib/og-cards"

export const alt = "Trợ lý AI Give — Hỏi đáp thiện nguyện minh bạch, Nghị định 93/2021 & kiểm tra an toàn"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

const ASSISTANT_OG_CARD_MODEL: BrandOgCardModel = {
  eyebrow: "Trợ lý AI Give · Hỏi đáp tức thì",
  headline: "Hỏi đáp thiện nguyện minh bạch, sao kê & Nghị định 93",
  subtitle:
    "Gợi ý theo vai trò Người ủng hộ, Người tổ chức & Doanh nghiệp CSR · Miễn phí, không giữ tiền, không lưu hội thoại",
  stats: ["Hỏi đáp tiếng Việt", "Nghị định 93/2021", "Miễn phí · Không lưu"],
  footer: "give.vn/tro-ly",
  footerNote: "Give.vn · Minh bạch từng đồng",
}

/**
 * Dynamic Open Graph card for `/tro-ly` (DOS/Give#577, #1063).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized text (zero outbound HTTP calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function AssistantOpenGraphImage() {
  return renderBrandOgCard(ASSISTANT_OG_CARD_MODEL)
}
