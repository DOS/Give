import {
  buildCategoriesIndexOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"

export const alt = "Danh mục gây quỹ từ thiện và dự án sáng tạo công khai sao kê trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Editorial 1200x630 Open Graph card for `/danh-muc` (DOS/Give#731).
 */
export default async function CategoriesIndexOpenGraphImage() {
  return renderBrandOgCard(buildCategoriesIndexOgCardModel())
}
