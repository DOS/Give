"use client"

import Link from "next/link"
import { useState } from "react"

import { SampleCampaignCard } from "@/components/demo/SampleCampaignCard"
import { SAMPLE_CARD_COVER_SIZES } from "@/components/demo/SampleProjectCover"
import { Badge } from "@/components/ui/Badge"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { SparkIcon } from "@/components/ui/icons"
import { filterSampleCampaignCards, SAMPLE_CAMPAIGN_CARDS, type DemoCampaignType } from "@/lib/demo-campaign-cards"

type SampleFilterTab = "all" | DemoCampaignType

const GIVE_COUNT = SAMPLE_CAMPAIGN_CARDS.filter((c) => c.overview.type === "give").length
const BACK_COUNT = SAMPLE_CAMPAIGN_CARDS.filter((c) => c.overview.type === "back").length
const FLAGSHIP_BACK_CARD = SAMPLE_CAMPAIGN_CARDS.find((c) => c.overview.slug === "ky-su-dai-viet")

const FILTER_TABS: readonly { value: SampleFilterTab; label: string }[] = [
  { value: "all", label: `Tất cả (${SAMPLE_CAMPAIGN_CARDS.length})` },
  { value: "give", label: `Từ thiện (${GIVE_COUNT})` },
  { value: "back", label: `Dự án sáng tạo (${BACK_COUNT})` },
] as const

/**
 * Interactive 6-project sample showcase strip rendered on `/` when the
 * database has 0 live campaigns (DOS/Give#536 & #671).
 *
 * Uses `ClientTabs` (Radix Tabs, DESIGN.md 6) for accessible keyboard-navigable
 * filtering (`Tất cả (6)`, `Từ thiện (4)`, `Dự án sáng tạo (2)`) and a
 * 1/2/3-column grid of `SampleCampaignCard` items linking to
 * `/trai-nghiem/<slug>`. Each card title carries `(Dự án mẫu)`.
 */
export function SampleShowcaseStrip() {
  const [activeTab, setActiveTab] = useState<SampleFilterTab>("all")

  return (
    <section aria-labelledby="du-an-mau-heading" data-sample-showcase-strip className="container-page pt-16 lg:pt-24">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 id="du-an-mau-heading" className="text-h2">
            Khám phá các chiến dịch trên Give
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Theo dõi sao kê ngân hàng tự động, tài trợ đối ứng CSR 1:1, chứng từ giải ngân theo mốc và gói quà tri ân
            ngay trên từng dự án.
          </p>
        </div>
        <Link
          href="/trai-nghiem"
          className="inline-flex min-h-11 shrink-0 items-center text-sm link whitespace-nowrap sm:text-base"
        >
          Mở trang trải nghiệm →
        </Link>
      </div>

      {FLAGSHIP_BACK_CARD && (
        <div
          data-sample-crowdfunding-spotlight
          className="mt-6 flex flex-col gap-3 rounded-md bg-accent-soft p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent" icon={<SparkIcon width={12} height={12} />}>
                Gọi vốn cộng đồng nổi bật
              </Badge>
            </div>
            <p className="mt-1.5 text-sm font-semibold text-fg sm:text-base">
              {FLAGSHIP_BACK_CARD.overview.shortTitle}
            </p>
            <p className="mt-0.5 text-sm text-muted">
              Ưu đãi Early Bird, gói Combo, mục tiêu mở rộng, lộ trình sản xuất &amp; sao kê xưởng công khai.
            </p>
          </div>
          <Link
            href="/trai-nghiem/ky-su-dai-viet"
            className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold whitespace-nowrap text-accent hover:underline"
          >
            Xem dự án gọi vốn →
          </Link>
        </div>
      )}

      <div className="mt-6">
        <ClientTabs value={activeTab} onValueChange={(next) => setActiveTab(next as SampleFilterTab)}>
          <ClientTabsList aria-label="Lọc dự án theo hình thức gây quỹ">
            {FILTER_TABS.map((tab) => (
              <ClientTabsTrigger key={tab.value} value={tab.value} data-sample-filter-tab={tab.value}>
                {tab.label}
              </ClientTabsTrigger>
            ))}
          </ClientTabsList>

          {FILTER_TABS.map((tab) => {
            const items = filterSampleCampaignCards({ type: tab.value })
            return (
              <ClientTabsContent key={tab.value} value={tab.value}>
                <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
                  {items.map((dataset) => (
                    <SampleCampaignCard
                      key={dataset.overview.slug}
                      dataset={dataset}
                      priority={false}
                      sizes={SAMPLE_CARD_COVER_SIZES}
                    />
                  ))}
                </div>
              </ClientTabsContent>
            )
          })}
        </ClientTabs>
      </div>
    </section>
  )
}
