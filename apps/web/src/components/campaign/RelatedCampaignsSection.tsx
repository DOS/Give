import Link from "next/link"

import { CampaignCard } from "@/components/CampaignCard"
import { isPublicStatus, type CampaignStatus, type CampaignType } from "@/lib/campaigns"
import { isEndedCampaignStatus, type RelatedCampaignItem } from "@/lib/related-campaigns"

export interface RelatedCampaignsSectionProps {
  items: readonly RelatedCampaignItem[]
  currentStatus: CampaignStatus
  currentType: CampaignType
  categoryName?: string | null
}

/**
 * Full-width 3-column related live campaigns band shown below the campaign
 * `<article>` on public, non-preview, non-halted pages (DOS/Give#394).
 *
 * Follows DESIGN.md flat tokens (`border-border`, `text-h2`, `text-muted`,
 * `link`, `CampaignCard`) and hides cleanly when no live candidates exist or
 * when the current campaign is halted / non-public.
 */
export function RelatedCampaignsSection({
  items,
  currentStatus,
  currentType,
  categoryName,
}: RelatedCampaignsSectionProps) {
  // Defense-in-depth: never render on halted/non-public statuses and never render non-live cards.
  if (!isPublicStatus(currentStatus) && currentStatus !== "approved") return null
  const liveItems = items.filter((item) => item.campaign.status === "live")
  if (liveItems.length === 0) return null

  const ended = isEndedCampaignStatus(currentStatus)
  const heading = ended ? "Các chiến dịch đang gây quỹ khác" : "Chiến dịch liên quan đang gây quỹ"
  const subtitle = ended
    ? currentType === "give"
      ? "Chiến dịch này không còn nhận ủng hộ. Bạn có thể tiếp tục đồng hành cùng các chiến dịch đang mở trên Give."
      : "Dự án này không còn nhận cam kết. Bạn có thể tiếp tục đồng hành cùng các chiến dịch đang mở trên Give."
    : currentStatus === "approved"
      ? currentType === "give"
        ? "Trong lúc chờ mở nhận ủng hộ, bạn có thể xem các chiến dịch khác đang gây quỹ trên Give."
        : "Trong lúc chờ mở nhận cam kết, bạn có thể xem các chiến dịch khác đang gây quỹ trên Give."
      : categoryName
        ? `Ưu tiên các chiến dịch cùng danh mục ${categoryName} đang mở trên Give.`
        : "Các chiến dịch công khai khác đang gây quỹ trên Give."

  return (
    <section
      id="chien-dich-lien-quan"
      aria-labelledby="chien-dich-lien-quan-heading"
      className="border-t border-border print:hidden"
    >
      <div className="container-page py-16 lg:py-24">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
          <div className="min-w-0">
            <h2 id="chien-dich-lien-quan-heading" className="text-h2">
              {heading}
            </h2>
            <p className="mt-2 max-w-[68ch] text-sm text-muted">{subtitle}</p>
          </div>
          <Link
            href="/chien-dich"
            className="inline-flex min-h-11 shrink-0 items-center self-start link sm:self-end sm:whitespace-nowrap"
          >
            Khám phá thêm chiến dịch →
          </Link>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
          {liveItems.map((item) => (
            <div key={item.campaign.id} className="min-w-0">
              <CampaignCard campaign={item.campaign} raised={item.raised} people={item.people} />
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
