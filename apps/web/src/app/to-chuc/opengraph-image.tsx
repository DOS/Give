import {
  buildOrganizerDirectoryOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"

export const alt = "Người tổ chức minh bạch công khai sao kê từng đồng trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Editorial 1200x630 Open Graph card for `/to-chuc` (DOS/Give#731).
 */
export default async function OrganizerDirectoryOpenGraphImage() {
  return renderBrandOgCard(buildOrganizerDirectoryOgCardModel())
}
