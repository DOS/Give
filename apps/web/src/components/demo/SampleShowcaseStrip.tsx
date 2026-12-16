"use client"

import Link from "next/link"
import { useState } from "react"

import { SampleCampaignCard } from "@/components/demo/SampleCampaignCard"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { filterSampleCampaignCards, SAMPLE_CAMPAIGN_CARDS, type DemoCampaignType } from "@/lib/demo-campaign-cards"

type SampleFilterTab = "all" | DemoCampaignType

const GIVE_COUNT = SAMPLE_CAMPAIGN_CARDS.filter((c) => c.overview.type === "give").length
const BACK_COUNT = SAMPLE_CAMPAIGN_CARDS.filter((c) => c.overview.type === "back").length

const FILTER_TABS: readonly { value: SampleFilterTab; label: string }[] = [
  { value: "all", label: `Tất cả (${SAMPLE_CAMPAIGN_CARDS.length})` },
  { value: "give", label: `Từ thiện (${GIVE_COUNT})` },
  { value: "back", label: `Dự án sáng tạo (${BACK_COUNT})` },
] as const

const CARD_COVER_SIZES = "(min-width: 1024px) 384px, (min-width: 640px) calc(50vw - 36px), calc(100vw - 32px)"

/**
 * Interactive 6-project sample showcase strip rendered on `/` when the
 * database has 0 live campaigns (DOS/Give#536 & #671).
 *
 * Uses `ClientTabs` (Radix Tabs, DESIGN.md 6) for accessible keyboard-navigable
 * filtering (`Tất cả (6)`, `Từ thiện (4)`, `Dự án sáng tạo (2)`) and a
 * 1/2/3-column grid of `SampleCampaignCard` items linking to
 * `/trai-nghiem?du-an=<slug>`. Each card title carries `(Dự án mẫu)`.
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
                      sizes={CARD_COVER_SIZES}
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
