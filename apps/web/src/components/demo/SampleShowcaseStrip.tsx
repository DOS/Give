"use client"

import Link from "next/link"
import { useState } from "react"

import { SampleCampaignCard } from "@/components/demo/SampleCampaignCard"
import { Callout } from "@/components/ui/Callout"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import {
  DEMO_SAMPLE_SAFE_NOTICE,
  filterSampleCampaigns,
  SAMPLE_CAMPAIGNS,
  type DemoCampaignType,
} from "@/lib/demo-campaign"

type SampleFilterTab = "all" | DemoCampaignType

const GIVE_COUNT = SAMPLE_CAMPAIGNS.filter((c) => c.overview.type === "give").length
const BACK_COUNT = SAMPLE_CAMPAIGNS.filter((c) => c.overview.type === "back").length

const FILTER_TABS: readonly { value: SampleFilterTab; label: string }[] = [
  { value: "all", label: `Tất cả (${SAMPLE_CAMPAIGNS.length})` },
  { value: "give", label: `Từ thiện (${GIVE_COUNT})` },
  { value: "back", label: `Dự án sáng tạo (${BACK_COUNT})` },
] as const

/**
 * Interactive 6-project sample showcase strip rendered on `/` when the
 * database has 0 live campaigns (DOS/Give#536).
 *
 * Uses `ClientTabs` (Radix Tabs, DESIGN.md 6) for accessible keyboard-navigable
 * filtering (`Tất cả (6)`, `Từ thiện (4)`, `Dự án sáng tạo (2)`), a prominent
 * non-payment Callout, and a 1/2/3-column grid of `SampleCampaignCard` items
 * linking to `/trai-nghiem?du-an=<slug>`.
 */
export function SampleShowcaseStrip() {
  const [activeTab, setActiveTab] = useState<SampleFilterTab>("all")

  return (
    <section aria-labelledby="du-an-mau-heading" data-sample-showcase-strip className="container-page pt-16 lg:pt-24">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 id="du-an-mau-heading" className="text-h2">
            Dự án mẫu minh họa trên Give
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Khám phá 4 chiến dịch từ thiện và 2 dự án sáng tạo mẫu để trải nghiệm sao kê tự động, tài trợ đối ứng CSR
            1:1, giải ngân theo mốc và gói quà tri ân.
          </p>
        </div>
        <Link
          href="/trai-nghiem"
          className="inline-flex min-h-11 shrink-0 items-center text-sm link whitespace-nowrap sm:text-base"
        >
          Mở trang trải nghiệm →
        </Link>
      </div>

      <Callout tone="warning" title={DEMO_SAMPLE_SAFE_NOTICE} data-sample-showcase-notice className="mt-6">
        <p className="max-w-[68ch] text-sm text-fg">
          Give.vn đang trong giai đoạn khởi chạy và chưa có chiến dịch thật nào mở gây quỹ. Toàn bộ dự án bên dưới là dữ
          liệu mẫu minh họa để bạn kiểm thử trọn vẹn luồng minh bạch — không nhận chuyển khoản thật.
        </p>
      </Callout>

      <div className="mt-6">
        <ClientTabs value={activeTab} onValueChange={(next) => setActiveTab(next as SampleFilterTab)}>
          <ClientTabsList aria-label="Lọc dự án mẫu theo hình thức gây quỹ">
            {FILTER_TABS.map((tab) => (
              <ClientTabsTrigger key={tab.value} value={tab.value} data-sample-filter-tab={tab.value}>
                {tab.label}
              </ClientTabsTrigger>
            ))}
          </ClientTabsList>

          {FILTER_TABS.map((tab) => {
            const items = filterSampleCampaigns({ type: tab.value })
            return (
              <ClientTabsContent key={tab.value} value={tab.value}>
                <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
                  {items.map((dataset) => (
                    <div key={dataset.overview.slug} className="min-w-0">
                      <SampleCampaignCard dataset={dataset} />
                    </div>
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
