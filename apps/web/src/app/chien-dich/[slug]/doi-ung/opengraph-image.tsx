import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { getCampaignBySlug, isPublicStatus } from "@/lib/campaigns"
import { formatVndBigInt, parseNonNegativeBigInt } from "@/lib/decree-93-report"
import {
  formatOgCount,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
  sanitizeOgText,
  type BrandOgCardModel,
} from "@/lib/og-cards"
import { SLUG_PATTERN } from "@/lib/slug"
import { formatSponsorMatchRatio } from "@/lib/sponsor-matching"
import { fetchPublicCampaignSponsorMatchesStrict } from "@/lib/sponsor-matching.server"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"
export const alt = "Chứng nhận tác động tài trợ đối ứng trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

const SPONSOR_MATCH_FALLBACK_MODEL: BrandOgCardModel = {
  eyebrow: "Chứng nhận tài trợ đối ứng · Give.vn",
  headline: "Chứng nhận tác động tài trợ đối ứng minh bạch",
  subtitle: "Tách bạch khoản thực chuyển đã đối soát sao kê ngân hàng và cam kết đối ứng của doanh nghiệp.",
  stats: ["Đối soát sao kê công khai", "Tách bạch cam kết", "Không giữ tiền"],
  footer: "give.vn/doanh-nghiep",
  footerNote: "Give.vn · Minh bạch từng đồng",
}

/**
 * Dynamic 1200x630 Open Graph card for `/chien-dich/[slug]/doi-ung` (DOS/Give#1131).
 *
 * Security, privacy & money invariants:
 * - Strictly anonymous `dbAs()` only (zero `cookies()`, zero `dbService()`).
 * - Uses exact `BigInt` VND arithmetic and strictly separates bank-reconciled
 *   settled transfers (`status === "fulfilled" && verified_amount_vnd !== null`)
 *   from pending commitments (`matched_commitment_vnd`).
 * - Rejects malformed slugs before querying DB and returns a safe fallback PNG
 *   with `Cache-Control: no-store` for unknown, non-public, non-`give`,
 *   zero-match, or errored requests.
 */
export default async function CampaignSponsorMatchOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug) || slug.length > 80) {
    return renderBrandOgCard(SPONSOR_MATCH_FALLBACK_MODEL, { cacheable: false })
  }

  try {
    const anon = dbAs()
    const campaign = await getCampaignBySlug(anon, slug)
    if (!campaign || !isPublicStatus(campaign.status) || campaign.type !== "give") {
      return renderBrandOgCard(SPONSOR_MATCH_FALLBACK_MODEL, { cacheable: false })
    }

    const sponsorMatches = await fetchPublicCampaignSponsorMatchesStrict(anon, campaign.id)
    if (sponsorMatches.length === 0) {
      return renderBrandOgCard(SPONSOR_MATCH_FALLBACK_MODEL, { cacheable: false })
    }

    let totalCapVnd = 0n
    let verifiedSettledVnd = 0n
    let pendingCommitmentVnd = 0n
    const ratios = new Set<string>()

    for (const match of sponsorMatches) {
      const cap = parseNonNegativeBigInt(match.match_cap_vnd)
      const commitment = parseNonNegativeBigInt(match.matched_commitment_vnd)
      const isSettled = match.status === "fulfilled" && match.verified_amount_vnd !== null

      totalCapVnd += cap
      if (isSettled) {
        verifiedSettledVnd += parseNonNegativeBigInt(match.verified_amount_vnd)
      } else {
        pendingCommitmentVnd += commitment
      }
      ratios.add(formatSponsorMatchRatio(match.ratio_num, match.ratio_den))
    }

    const sharedRatio = ratios.size === 1 ? Array.from(ratios)[0] : null
    const cleanTitle = sanitizeOgText(maskDecree13Text(campaign.title), 76) || "Chiến dịch gây quỹ minh bạch"
    const fullFooter = `give.vn/chien-dich/${campaign.slug}/doi-ung`
    const footer = fullFooter.length <= 48 ? fullFooter : "give.vn · Chứng nhận đối ứng"

    return renderBrandOgCard(
      {
        eyebrow: sharedRatio ? `Chứng nhận tài trợ đối ứng ${sharedRatio}` : "Chứng nhận tài trợ đối ứng doanh nghiệp",
        headline: cleanTitle,
        subtitle: `Tách bạch tiền thực chuyển đã đối soát sao kê và cam kết đối ứng trên ${formatOgCount(sponsorMatches.length)} đợt tài trợ công khai.`,
        stats: [
          `Thực chuyển ${formatVndBigInt(verifiedSettledVnd)}`,
          `Cam kết ${formatVndBigInt(pendingCommitmentVnd)}`,
          `Hạn mức ${formatVndBigInt(totalCapVnd)}`,
        ],
        footer,
        footerNote: "Give.vn · Tác động đối ứng minh bạch",
      },
      { cacheable: true }
    )
  } catch {
    return renderBrandOgCard(SPONSOR_MATCH_FALLBACK_MODEL, { cacheable: false })
  }
}
