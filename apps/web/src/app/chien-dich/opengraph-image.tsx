import {
  buildCampaignDiscoveryOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"

export const alt = "Khám phá chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Editorial 1200x630 Open Graph card for `/chien-dich` (DOS/Give#731).
 */
export default async function CampaignDiscoveryOpenGraphImage() {
  return renderBrandOgCard(buildCampaignDiscoveryOgCardModel())
}
