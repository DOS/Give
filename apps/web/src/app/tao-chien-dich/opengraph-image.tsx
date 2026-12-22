import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard, type BrandOgCardModel } from "@/lib/og-cards"

export const alt =
  "Tạo chiến dịch gây quỹ minh bạch 0% phí nền tảng trên Give · Tiền về thẳng tài khoản qua VietQR · Chuẩn Nghị định 93/2021"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

const START_CAMPAIGN_OG_MODEL: BrandOgCardModel = {
  eyebrow: "Khởi tạo chiến dịch · Give.vn",
  headline: "Tạo chiến dịch gây quỹ minh bạch 0% phí nền tảng",
  subtitle:
    "Tiền ủng hộ đi thẳng về tài khoản ngân hàng của bạn qua VietQR, không giữ hộ tiền và công khai sao kê chuẩn Nghị định 93/2021.",
  stats: ["0% phí nền tảng", "Tiền về thẳng qua VietQR", "Sao kê chuẩn NĐ 93/2021"],
  footer: "give.vn/tao-chien-dich",
  footerNote: "Give.vn · Minh bạch từng đồng",
}

/**
 * Static 1200x630 Open Graph card for `/tao-chien-dich` (DOS/Give#1144).
 *
 * Security invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs via
 *   `renderBrandOgCard` (zero outbound HTTP calls, zero cookies, zero DB calls).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function StartCampaignOpenGraphImage() {
  return renderBrandOgCard(START_CAMPAIGN_OG_MODEL)
}
