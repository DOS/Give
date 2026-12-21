import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { getCampaignBySlug, getPublicOrganizer, isPublicStatus } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import {
  formatOgCount,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
  sanitizeOgText,
  type BrandOgCardModel,
} from "@/lib/og-cards"
import { SLUG_PATTERN } from "@/lib/slug"
import { getMoneyTotals, remainingAmount } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"
export const alt = "Sao kê công khai chiến dịch trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

const STATEMENT_FALLBACK_MODEL: BrandOgCardModel = {
  eyebrow: "Sao kê công khai · Give.vn",
  headline: "Sao kê tài khoản chiến dịch minh bạch từng đồng",
  subtitle:
    "Theo dõi mọi khoản tiền vào và ra trên tài khoản nhận riêng của chiến dịch, kèm chứng từ giải ngân công khai.",
  stats: ["Sao kê ngân hàng công khai", "Không giữ tiền", "0% phí nền tảng"],
  footer: "give.vn/kiem-tra-sao-ke",
  footerNote: "Give.vn · Minh bạch từng đồng",
}

/**
 * Dynamic 1200x630 Open Graph card for `/chien-dich/[slug]/sao-ke` (DOS/Give#1131).
 *
 * Security & caching invariants:
 * - Strictly anonymous `dbAs()` only (zero `cookies()`, zero `dbService()`).
 * - Rejects malformed slugs before querying DB and returns a safe fallback PNG
 *   with `Cache-Control: no-store` for unknown, non-public, or errored slugs.
 * - Never lets CDNs cache transient missing-totals fallbacks (`cacheable: false`).
 * - Zero SSRF: renders exclusively via `renderBrandOgCard` with bundled local
 *   Be Vietnam Pro TTFs and sanitized plain-Vietnamese text.
 */
export default async function CampaignStatementOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug) || slug.length > 80) {
    return renderBrandOgCard(STATEMENT_FALLBACK_MODEL, { cacheable: false })
  }

  try {
    const anon = dbAs()
    const campaign = await getCampaignBySlug(anon, slug)
    if (!campaign || !isPublicStatus(campaign.status)) {
      return renderBrandOgCard(STATEMENT_FALLBACK_MODEL, { cacheable: false })
    }

    const [totals, organizer] = await Promise.all([
      getMoneyTotals(anon, campaign.id).catch(() => null),
      getPublicOrganizer(anon, campaign.id).catch(() => null),
    ])

    const cleanTitle = sanitizeOgText(maskDecree13Text(campaign.title), 70) || "Chiến dịch gây quỹ minh bạch"
    const cleanOrganizer = organizer?.display_name ? sanitizeOgText(maskDecree13Text(organizer.display_name), 48) : ""
    const organizerPrefix = cleanOrganizer
      ? `${cleanOrganizer}${organizer?.verification_status === "verified" ? " (Đã xác minh)" : ""} · `
      : ""
    const typeLabel = campaign.type === "give" ? "Từ thiện" : "Dự án sáng tạo"
    const isVnd = ((totals?.asset ?? campaign.asset) || "VND").toUpperCase() === "VND"

    const stats: readonly [string, string, string] =
      totals && isVnd
        ? [
            `Đã nhận ${formatVnd(totals.paid_amount)}`,
            `Đã chi ${formatVnd(totals.disbursed_amount)}`,
            totals.unexplained_out_count > 0
              ? `Chờ giải trình: ${formatOgCount(totals.unexplained_out_count)} khoản`
              : `Còn lại ${formatVnd(remainingAmount(totals))}`,
          ]
        : ["Sao kê ngân hàng công khai", "Chứng từ giải ngân minh bạch", "0% phí nền tảng"]

    const fullFooter = `give.vn/chien-dich/${campaign.slug}/sao-ke`
    const footer = fullFooter.length <= 48 ? fullFooter : "give.vn · Sao kê công khai"

    return renderBrandOgCard(
      {
        eyebrow: `Sao kê công khai · ${typeLabel}`,
        headline: `Sao kê: ${cleanTitle}`,
        subtitle: `${organizerPrefix}Mọi khoản tiền vào và ra đều đối chiếu công khai từ tài khoản nhận riêng của chiến dịch.`,
        stats,
        footer,
        footerNote: "Give.vn · Sao kê công khai · Không giữ tiền",
      },
      { cacheable: totals !== null }
    )
  } catch {
    return renderBrandOgCard(STATEMENT_FALLBACK_MODEL, { cacheable: false })
  }
}
