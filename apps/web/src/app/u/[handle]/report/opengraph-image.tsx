import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { isPublicStatus } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import {
  formatOgCount,
  hasCompletePublicTotals,
  isValidOgOrganizerHandle,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
  sanitizeOgText,
  type BrandOgCardModel,
} from "@/lib/og-cards"
import { getPublicOrganizerProfile, listOrganizerPublicCampaigns, ORGANIZER_KIND_LABELS } from "@/lib/organizer-profile"
import {
  computeOrganizerScorecard,
  ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
  type OrganizerScorecard,
} from "@/lib/organizer-scorecard"
import { listMoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"
export const alt = "Hồ sơ minh bạch danh mục tổ chức trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

const ORGANIZER_REPORT_FALLBACK_MODEL: BrandOgCardModel = {
  eyebrow: "Hồ sơ minh bạch danh mục · Nghị định 93/2021",
  headline: "Hồ sơ minh bạch danh mục tổ chức trên Give",
  subtitle:
    "Tổng hợp toàn bộ chiến dịch công khai, số liệu sổ cái VND, tỷ lệ giải trình và liên kết sao kê đối chiếu độc lập.",
  stats: ["Chuẩn Nghị định 93/2021", "Sao kê ngân hàng công khai", "Không giữ tiền"],
  footer: "give.vn/to-chuc",
  footerNote: "Give.vn · Minh bạch từng đồng",
}

/**
 * Dynamic 1200x630 Open Graph card for `/u/[handle]/report` (DOS/Give#1144).
 *
 * Security & caching invariants:
 * - Strictly anonymous `dbAs()` only (zero `cookies()`, zero `dbService()`).
 * - Rejects invalid, reserved, or non-canonical handles before querying DB and
 *   returns a safe fallback PNG with `Cache-Control: no-store`.
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs via
 *   `renderBrandOgCard` (never fetches `avatar_url` or external assets).
 * - Never lets CDNs cache transient missing-totals fallbacks (`cacheable: false`).
 */
export default async function OrganizerReportOpenGraphImage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle: rawHandle } = await params
  if (!isValidOgOrganizerHandle(rawHandle)) {
    return renderBrandOgCard(ORGANIZER_REPORT_FALLBACK_MODEL, { cacheable: false })
  }

  try {
    const anon = dbAs()
    const profile = await getPublicOrganizerProfile(anon, rawHandle)
    if (!profile || profile.handle !== rawHandle) {
      return renderBrandOgCard(ORGANIZER_REPORT_FALLBACK_MODEL, { cacheable: false })
    }

    const campaignsResult = await listOrganizerPublicCampaigns(anon, profile.handle)
      .then((campaigns) => ({ ok: true as const, campaigns }))
      .catch(() => ({ ok: false as const, campaigns: [] }))

    let scorecard: OrganizerScorecard | null = null
    if (campaignsResult.ok) {
      const campaigns = campaignsResult.campaigns
      const publicIds = [...new Set(campaigns.filter((c) => isPublicStatus(c.status)).map((c) => c.id))]

      if (publicIds.length === 0) {
        scorecard = computeOrganizerScorecard([], new Map(), new Set(), {
          campaignLimitReached: campaigns.length >= ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
        })
      } else {
        const totalsResult = await listMoneyTotals(anon, publicIds)
          .then((totals) => ({ ok: true as const, totals }))
          .catch(() => ({ ok: false as const, totals: new Map() }))

        if (totalsResult.ok && hasCompletePublicTotals(campaigns, totalsResult.totals)) {
          scorecard = computeOrganizerScorecard(campaigns, totalsResult.totals, new Set(), {
            campaignLimitReached: campaigns.length >= ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
          })
        }
      }
    }

    const cleanName = sanitizeOgText(maskDecree13Text(profile.display_name), 72) || "Hồ sơ minh bạch tổ chức"
    const verifiedSuffix = profile.verification_status === "verified" ? " · Đã xác minh" : ""
    const kindLabel = ORGANIZER_KIND_LABELS[profile.kind]

    let stats: readonly [string, string, string]
    if (scorecard === null || (scorecard.publicCampaignCount <= 0 && scorecard.isTruncated)) {
      stats = ORGANIZER_REPORT_FALLBACK_MODEL.stats
    } else if (scorecard.publicCampaignCount <= 0) {
      stats = ["Chưa có chiến dịch công khai", "0 chiến dịch công khai", "Chưa phát sinh chi"]
    } else {
      const allNonVnd =
        scorecard.excludedNonVndCampaignCount > 0 &&
        scorecard.excludedNonVndCampaignCount >= scorecard.publicCampaignCount
      const someNonVnd = scorecard.excludedNonVndCampaignCount > 0 && !allNonVnd

      const inflowStat = allNonVnd
        ? "Chưa có chiến dịch VND"
        : someNonVnd
          ? `Tổng VND ${formatVnd(scorecard.totalVerifiedRaisedVnd)}`
          : `Đã nhận ${formatVnd(scorecard.totalVerifiedRaisedVnd)}`

      const campaignStat = scorecard.isTruncated
        ? `${formatOgCount(scorecard.publicCampaignCount)}+ chiến dịch công khai`
        : `${formatOgCount(scorecard.publicCampaignCount)} chiến dịch công khai`

      const explainedStat = allNonVnd
        ? "Chưa có số liệu chi VND"
        : scorecard.disbursementsExplainedPercent !== null
          ? `Giải trình ${scorecard.disbursementsExplainedPercent}%`
          : "Chưa phát sinh chi"

      stats = [inflowStat, campaignStat, explainedStat]
    }

    const isTruncatedWithPublic = scorecard !== null && scorecard.isTruncated && scorecard.publicCampaignCount > 0
    const hasPartialNonVnd =
      scorecard !== null &&
      scorecard.publicCampaignCount > 0 &&
      scorecard.excludedNonVndCampaignCount > 0 &&
      scorecard.excludedNonVndCampaignCount < scorecard.publicCampaignCount

    const subtitleScope = isTruncatedWithPublic
      ? `Tổng hợp ${formatOgCount(ORGANIZER_SCORECARD_CAMPAIGN_LIMIT)} chiến dịch gần nhất, tỷ lệ giải trình và sao kê công khai.`
      : "Tổng hợp thu chi VND, tỷ lệ giải trình và liên kết sao kê đối chiếu công khai."

    const footerNote = isTruncatedWithPublic
      ? hasPartialNonVnd
        ? `Give.vn · ${formatOgCount(ORGANIZER_SCORECARD_CAMPAIGN_LIMIT)} chiến dịch gần nhất · Chỉ tính VND`
        : `Give.vn · Tổng hợp ${formatOgCount(ORGANIZER_SCORECARD_CAMPAIGN_LIMIT)} chiến dịch gần nhất`
      : hasPartialNonVnd
        ? "Give.vn · Hồ sơ minh bạch danh mục · Chỉ tính VND"
        : "Give.vn · Hồ sơ minh bạch danh mục"

    const fullFooter = `give.vn/u/${profile.handle}/report`
    const footer = fullFooter.length <= 48 ? fullFooter : "give.vn · Hồ sơ minh bạch tổ chức"

    return renderBrandOgCard(
      {
        eyebrow: "Hồ sơ minh bạch danh mục · Nghị định 93/2021",
        headline: cleanName,
        subtitle: `${kindLabel}${verifiedSuffix} (@${profile.handle}) · ${subtitleScope}`,
        stats,
        footer,
        footerNote,
      },
      { cacheable: scorecard !== null }
    )
  } catch {
    return renderBrandOgCard(ORGANIZER_REPORT_FALLBACK_MODEL, { cacheable: false })
  }
}
