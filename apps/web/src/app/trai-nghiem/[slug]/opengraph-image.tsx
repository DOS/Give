import { findDemoCampaignBySlug, resolveDemoCampaignSlug } from "@/lib/demo-campaign"
import { formatVnd, progressPercent } from "@/lib/format"
import {
  buildDemoOgCardModel,
  formatOgCount,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
  sanitizeOgText,
} from "@/lib/og-cards"

export const alt = "Trải nghiệm dự án mẫu minh bạch trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dynamic 1200x630 Open Graph card for `/trai-nghiem/[slug]` (DOS/Give#1131).
 *
 * Security & privacy invariants:
 * - Zero database queries, zero `cookies()`, zero outbound network fetches.
 * - Pure in-memory lookup against `SAMPLE_CAMPAIGNS` with safe fallback to
 *   `buildDemoOgCardModel()` (`Cache-Control: no-store`) for unknown slugs.
 * - Clearly labels illustrative sample data ("Dữ liệu mẫu · Không chuyển tiền").
 */
export default async function DemoCampaignSlugOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (typeof slug !== "string" || slug.length === 0 || slug.length > 80) {
    return renderBrandOgCard(buildDemoOgCardModel(), { cacheable: false })
  }

  const direct = findDemoCampaignBySlug(slug)
  const resolvedAlias = !direct ? resolveDemoCampaignSlug(slug) : null
  const dataset = direct ?? (resolvedAlias ? findDemoCampaignBySlug(resolvedAlias) : null)

  if (!dataset) {
    return renderBrandOgCard(buildDemoOgCardModel(), { cacheable: false })
  }

  const { overview } = dataset
  const isGive = overview.type === "give"
  const goalPct = progressPercent(overview.totalResourcesVnd, overview.goalVnd)
  const cleanTitle = sanitizeOgText(overview.title, 76) || "Dự án mẫu minh bạch trên Give"
  const cleanSummary =
    sanitizeOgText(overview.summary, 136) ||
    "Trải nghiệm sao kê ngân hàng công khai, chứng từ giải ngân theo mốc và hồ sơ Nghị định 93/2021."

  const secondStat =
    isGive && overview.sponsorMatchedVnd > 0
      ? `Đối ứng ${formatVnd(overview.sponsorMatchedVnd)}`
      : `${formatOgCount(overview.supportersCount)} ${isGive ? "lượt ủng hộ mẫu" : "đồng hành mẫu"}`

  return renderBrandOgCard(
    {
      eyebrow: `Dự án mẫu · ${isGive ? "Từ thiện minh bạch" : "Dự án sáng tạo"}`,
      headline: cleanTitle,
      subtitle: cleanSummary,
      stats: [`${formatVnd(overview.totalResourcesVnd)} (${goalPct}%)`, secondStat, "Dữ liệu mẫu · Không chuyển tiền"],
      footer: `give.vn/trai-nghiem/${overview.slug}`,
      footerNote: "Give.vn · Trải nghiệm minh bạch 60 giây",
    },
    { cacheable: true }
  )
}
