import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { isClosingDossierStatus } from "@/lib/campaign-dossier"
import { getCampaignBySlug, getPublicOrganizer, isPublicStatus } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import {
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
  sanitizeOgText,
  type BrandOgCardModel,
} from "@/lib/og-cards"
import { SLUG_PATTERN } from "@/lib/slug"
import { getMoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"
export const alt = "Hồ sơ minh bạch Nghị định 93/2021 trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

const REPORT_FALLBACK_MODEL: BrandOgCardModel = {
  eyebrow: "Hồ sơ minh bạch · Nghị định 93/2021",
  headline: "Hồ sơ minh bạch & quyết toán công khai trên Give",
  subtitle:
    "Tổng hợp thu chi tài khoản nhận, phân bổ giải ngân và báo cáo tổng kết công khai theo chuẩn Nghị định 93/2021.",
  stats: ["Chuẩn Nghị định 93/2021", "Sao kê ngân hàng công khai", "Không giữ tiền"],
  footer: "give.vn/nghi-dinh-93",
  footerNote: "Give.vn · Minh bạch từng đồng",
}

function buildExplainedStat(disbursedAmount: number, unexplainedAmount: number, unexplainedCount: number): string {
  if (disbursedAmount <= 0) return "Chưa phát sinh chi"
  const explainedAmount = Math.max(0, disbursedAmount - Math.max(0, unexplainedAmount))
  const rawPercent = Math.floor((explainedAmount * 100) / disbursedAmount)
  const hasUnexplained = unexplainedCount > 0 || unexplainedAmount > 0
  const percent = hasUnexplained ? Math.min(99, rawPercent) : Math.min(100, rawPercent)
  return `Giải trình ${percent}%`
}

/**
 * Dynamic 1200x630 Open Graph card for `/chien-dich/[slug]/bao-cao` (DOS/Give#1131).
 *
 * Security & caching invariants:
 * - Strictly anonymous `dbAs()` only (zero `cookies()`, zero `dbService()`).
 * - Rejects malformed slugs before querying DB and returns a safe fallback PNG
 *   with `Cache-Control: no-store` for unknown, non-public, or errored slugs.
 * - Caps explained ratio at 99% whenever any unexplained outflow exists.
 * - Never lets CDNs cache transient missing-totals fallbacks (`cacheable: false`).
 */
export default async function CampaignReportOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug) || slug.length > 80) {
    return renderBrandOgCard(REPORT_FALLBACK_MODEL, { cacheable: false })
  }

  try {
    const anon = dbAs()
    const campaign = await getCampaignBySlug(anon, slug)
    if (!campaign || !isPublicStatus(campaign.status)) {
      return renderBrandOgCard(REPORT_FALLBACK_MODEL, { cacheable: false })
    }

    const [totals, organizer] = await Promise.all([
      getMoneyTotals(anon, campaign.id).catch(() => null),
      getPublicOrganizer(anon, campaign.id).catch(() => null),
    ])

    const isClosing = isClosingDossierStatus(campaign.status)
    const cleanTitle = sanitizeOgText(maskDecree13Text(campaign.title), 76) || "Chiến dịch gây quỹ minh bạch"
    const cleanOrganizer = organizer?.display_name ? sanitizeOgText(maskDecree13Text(organizer.display_name), 48) : ""
    const organizerPrefix = cleanOrganizer
      ? `${cleanOrganizer}${organizer?.verification_status === "verified" ? " (Đã xác minh)" : ""} · `
      : ""
    const isVnd = ((totals?.asset ?? campaign.asset) || "VND").toUpperCase() === "VND"

    const stats: readonly [string, string, string] =
      totals && isVnd
        ? [
            `Tiền vào ${formatVnd(totals.paid_amount)}`,
            `Đã chi ${formatVnd(totals.disbursed_amount)}`,
            buildExplainedStat(totals.disbursed_amount, totals.unexplained_out_amount, totals.unexplained_out_count),
          ]
        : ["Chuẩn Nghị định 93/2021", "Sao kê ngân hàng công khai", "Chứng từ giải ngân"]

    const fullFooter = `give.vn/chien-dich/${campaign.slug}/bao-cao`
    const footer = fullFooter.length <= 48 ? fullFooter : "give.vn · Hồ sơ Nghị định 93"

    return renderBrandOgCard(
      {
        eyebrow: isClosing ? "Hồ sơ quyết toán · Nghị định 93/2021" : "Hồ sơ minh bạch · Nghị định 93/2021",
        headline: cleanTitle,
        subtitle: `${organizerPrefix}Tổng hợp thu chi, lịch sử tài khoản nhận và chứng từ giải ngân công khai theo Nghị định 93/2021.`,
        stats,
        footer,
        footerNote: "Give.vn · Hồ sơ công khai chuẩn NĐ 93",
      },
      { cacheable: totals !== null }
    )
  } catch {
    return renderBrandOgCard(REPORT_FALLBACK_MODEL, { cacheable: false })
  }
}
