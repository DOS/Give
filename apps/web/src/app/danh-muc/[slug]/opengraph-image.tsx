import { listCategories } from "@/lib/campaigns"
import { findActiveCategoryBySlug, isValidCategorySlug } from "@/lib/category-hubs"
import {
  buildCategoryHubOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"
export const alt = "Danh mục gây quỹ từ thiện và dự án sáng tạo công khai sao kê trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic 1200x630 Open Graph card for `/danh-muc/[slug]` (DOS/Give#731).
 *
 * Security & caching invariants:
 * - Strictly anonymous `dbAs()` only.
 * - Rejects malformed slugs before querying DB and returns a safe fallback card
 *   with `Cache-Control: no-store` when slug is unknown or DB read fails.
 */
export default async function CategoryHubOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isValidCategorySlug(slug)) {
    return renderBrandOgCard(buildCategoryHubOgCardModel(null), { cacheable: false })
  }

  try {
    const categories = await listCategories(dbAs())
    const category = findActiveCategoryBySlug(categories, slug)
    if (!category) {
      return renderBrandOgCard(buildCategoryHubOgCardModel(null), { cacheable: false })
    }
    return renderBrandOgCard(buildCategoryHubOgCardModel(category), { cacheable: true })
  } catch {
    return renderBrandOgCard(buildCategoryHubOgCardModel(null), { cacheable: false })
  }
}
