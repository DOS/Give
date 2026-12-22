import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import {
  getCampaignBySlug,
  getPublicOrganizer,
  isPublicCampaignVisible,
  isPublicStatus,
  listMilestones,
  listViewerCampaignUpdates,
} from "@/lib/campaigns"
import { formatVnd, progressPercent } from "@/lib/format"
import {
  formatOgCount,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
  sanitizeOgText,
  type BrandOgCardModel,
} from "@/lib/og-cards"
import { SLUG_PATTERN } from "@/lib/slug"
import { getMoneyTotals, raisedAmount } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"
export const alt = "Hành trình và cập nhật tiến độ chiến dịch trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

const UPDATES_FALLBACK_MODEL: BrandOgCardModel = {
  eyebrow: "Hành trình & Cập nhật tiến độ",
  headline: "Theo dõi lộ trình mốc và cập nhật công khai trên Give",
  subtitle:
    "Cập nhật tiến độ thực hiện, lộ trình giải ngân từng mốc mục tiêu và sao kê ngân hàng công khai cho từng chiến dịch.",
  stats: ["Lộ trình mốc công khai", "Nhật ký cập nhật minh bạch", "Sao kê ngân hàng công khai"],
  footer: "give.vn/chien-dich",
  footerNote: "Give.vn · Minh bạch từng đồng",
}

/**
 * Dynamic 1200x630 Open Graph card for `/chien-dich/[slug]/cap-nhat` (DOS/Give#1144).
 *
 * Security & caching invariants:
 * - Strictly anonymous `dbAs()` only (zero `cookies()`, zero `dbService()`).
 * - Rejects malformed slugs before querying DB and returns a safe fallback PNG
 *   with `Cache-Control: no-store` for unknown, non-public, or errored slugs.
 * - Counts strictly public, unlocked updates (`visibility === "public" && !locked`)
 *   and masks monetary raised figures for pre-launch (`approved`) campaigns.
 * - Never lets CDNs cache transient missing-data fallbacks (`cacheable: false`).
 */
export default async function CampaignUpdatesOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug) || slug.length > 80) {
    return renderBrandOgCard(UPDATES_FALLBACK_MODEL, { cacheable: false })
  }

  try {
    const anon = dbAs()
    const campaign = await getCampaignBySlug(anon, slug)
    if (!campaign || !isPublicCampaignVisible(campaign)) {
      return renderBrandOgCard(UPDATES_FALLBACK_MODEL, { cacheable: false })
    }

    const isLiveOrEnded = isPublicStatus(campaign.status)
    const [totals, organizer, milestones, updates] = await Promise.all([
      isLiveOrEnded ? getMoneyTotals(anon, campaign.id).catch(() => null) : Promise.resolve(null),
      getPublicOrganizer(anon, campaign.id).catch(() => null),
      listMilestones(anon, campaign.id).catch(() => null),
      listViewerCampaignUpdates(anon, campaign.id).catch(() => null),
    ])

    const cleanTitle = sanitizeOgText(maskDecree13Text(campaign.title), 76) || "Chiến dịch gây quỹ minh bạch"
    const cleanOrganizer = organizer?.display_name ? sanitizeOgText(maskDecree13Text(organizer.display_name), 48) : ""
    const organizerPrefix = cleanOrganizer
      ? `${cleanOrganizer}${organizer?.verification_status === "verified" ? " (Đã xác minh)" : ""} · `
      : ""

    const publicUpdatesCount = updates ? updates.filter((u) => u.visibility === "public" && !u.locked).length : null
    const milestoneCount = milestones ? milestones.length : null
    const isVnd = ((totals?.asset ?? campaign.asset) || "VND").toUpperCase() === "VND"

    const milestoneStat =
      milestoneCount !== null ? `${formatOgCount(milestoneCount)} mốc mục tiêu` : "Lộ trình mốc công khai"
    const updatesStat =
      publicUpdatesCount !== null ? `${formatOgCount(publicUpdatesCount)} cập nhật công khai` : "Nhật ký tiến độ"

    let stats: readonly [string, string, string]
    if (!isLiveOrEnded) {
      const goalLabel = isVnd
        ? formatVnd(campaign.goal_amount)
        : `${formatOgCount(campaign.goal_amount)} ${campaign.asset}`
      stats = [`Mục tiêu ${goalLabel}`, milestoneStat, updatesStat]
    } else if (totals && isVnd) {
      const raised = raisedAmount(totals, campaign.type)
      const percent = progressPercent(raised, campaign.goal_amount)
      stats = [`Đạt ${percent}% mục tiêu`, milestoneStat, updatesStat]
    } else {
      stats = ["Theo dõi tiến độ thực hiện", milestoneStat, updatesStat]
    }

    const fullFooter = `give.vn/chien-dich/${campaign.slug}/cap-nhat`
    const footer = fullFooter.length <= 48 ? fullFooter : "give.vn · Hành trình & Cập nhật"
    const cacheable = isLiveOrEnded
      ? totals !== null && milestones !== null && updates !== null
      : milestones !== null && updates !== null

    return renderBrandOgCard(
      {
        eyebrow: isLiveOrEnded ? "Hành trình & Cập nhật tiến độ" : "Sắp ra mắt · Hành trình & Cập nhật",
        headline: cleanTitle,
        subtitle: `${organizerPrefix}Theo dõi lộ trình các mốc mục tiêu, nhật ký cập nhật và chứng từ thực hiện công khai trên Give.`,
        stats,
        footer,
        footerNote: "Give.vn · Minh bạch từng đồng",
      },
      { cacheable }
    )
  } catch {
    return renderBrandOgCard(UPDATES_FALLBACK_MODEL, { cacheable: false })
  }
}
