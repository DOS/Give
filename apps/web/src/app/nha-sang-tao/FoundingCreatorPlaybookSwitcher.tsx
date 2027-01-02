"use client"

import { useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { CheckBadgeIcon, CheckIcon, LedgerIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  buildVerticalCalculatorHref,
  buildVerticalDraftHref,
  DEFAULT_FOUNDING_CREATOR_VERTICAL,
  FOUNDING_CREATOR_MARKET_DISCLAIMER,
  FOUNDING_CREATOR_VERTICALS,
  getFoundingCreatorVertical,
  parseFoundingCreatorVertical,
  type FoundingCreatorVerticalSlug,
} from "@/lib/founding-creator-verticals"

function VerticalIcon({ slug }: { readonly slug: FoundingCreatorVerticalSlug }) {
  if (slug === "sach-truyen") return <LedgerIcon width={20} height={20} />
  if (slug === "san-pham-sang-tao") return <CheckBadgeIcon width={20} height={20} />
  return <SparkIcon width={20} height={20} />
}

/**
 * Interactive 3-Vertical Starter Playbook Switcher on `/nha-sang-tao`
 * (Give v142D, DOS/Give#1851).
 *
 * Strict invariants:
 * - Renders directly on `bg-bg` so `ClientTabsList` scroll-edge fades blend
 *   seamlessly (DESIGN.md 6 Tabs).
 * - Uses W3C ARIA `tablist`/`tab`/`tabpanel` with automatic keyboard navigation,
 *   `forceMount` + `data-[state=inactive]:hidden` to keep all 3 verticals'
 *   playbooks in SSR HTML for SEO/crawlers, and zero URL mutation side effects.
 * - Zero nested `.card .card`, strictly 1 `.btn-primary` in the section,
 *   matched 52px (`min-h-13`) CTA touch targets, semantic tokens only,
 *   zero U+2014 em-dashes, zero `rounded-full`.
 */
export function FoundingCreatorPlaybookSwitcher({
  initialVertical = DEFAULT_FOUNDING_CREATOR_VERTICAL,
}: {
  readonly initialVertical?: FoundingCreatorVerticalSlug
}) {
  const [selectedVertical, setSelectedVertical] = useState<FoundingCreatorVerticalSlug>(() =>
    parseFoundingCreatorVertical(initialVertical)
  )
  const activeVertical = getFoundingCreatorVertical(selectedVertical)
  const activeDraftHref = buildVerticalDraftHref(activeVertical.slug)
  const activeCalculatorHref = buildVerticalCalculatorHref(activeVertical.slug)

  return (
    <div data-founding-playbook-switcher="" className="mt-6 min-w-0">
      <ClientTabs
        value={selectedVertical}
        onValueChange={(next) => setSelectedVertical(parseFoundingCreatorVertical(next))}
        className="min-w-0"
      >
        <ClientTabsList aria-label="Chọn nhóm dự án sáng tạo để xem cẩm nang khởi động">
          {FOUNDING_CREATOR_VERTICALS.map((vertical) => (
            <ClientTabsTrigger key={vertical.slug} value={vertical.slug} data-vertical-tab={vertical.slug}>
              {vertical.label}
            </ClientTabsTrigger>
          ))}
        </ClientTabsList>

        {FOUNDING_CREATOR_VERTICALS.map((vertical) => (
          <ClientTabsContent
            key={vertical.slug}
            value={vertical.slug}
            forceMount
            data-vertical-panel={vertical.slug}
            className="mt-6 min-w-0 space-y-6 data-[state=inactive]:hidden"
          >
            {/* Playbook header & neutral Vietnamese market context */}
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-accent-soft text-accent">
                  <VerticalIcon slug={vertical.slug} />
                </span>
                <Badge tone="accent" wrap>
                  {vertical.shortLabel}
                </Badge>
                <InfoTip
                  id={`vertical-market-disclaimer-${vertical.slug}`}
                  label={`Lưu ý nguồn tham khảo thị trường cho nhóm ${vertical.label}`}
                  className="shrink-0"
                >
                  {FOUNDING_CREATOR_MARKET_DISCLAIMER}
                </InfoTip>
              </div>

              <div className="min-w-0 space-y-2">
                <h3 className="text-h3 text-balance text-fg">{vertical.headline}</h3>
                <p className="max-w-[68ch] text-muted">{vertical.description}</p>
                <ul data-vertical-examples={vertical.slug} className="list-disc space-y-1 pl-5 text-sm text-fg">
                  {vertical.examples.map((example) => (
                    <li key={example} className="break-words">
                      {example}
                    </li>
                  ))}
                </ul>
              </div>

              {/* 4 compact Vietnamese market & production benchmarks */}
              <dl data-vertical-benchmarks={vertical.slug} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm text-muted">Quy mô tham khảo tại VN</dt>
                  <dd className="mt-1 text-base font-semibold text-fg tabular-nums">{vertical.marketScaleLabel}</dd>
                </div>
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm text-muted">Ủng hộ bình quân gợi ý</dt>
                  <dd className="mt-1 text-base font-semibold text-fg tabular-nums">{vertical.avgPledgeLabel}</dd>
                </div>
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm text-muted">MOQ sản xuất tham khảo</dt>
                  <dd className="mt-1 text-base font-semibold text-fg tabular-nums">{vertical.moqGuidanceLabel}</dd>
                </div>
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm text-muted">Thời gian sản xuất dự kiến</dt>
                  <dd className="mt-1 text-base font-semibold text-fg tabular-nums">{vertical.leadTimeLabel}</dd>
                </div>
              </dl>

              <p data-vertical-market-context={vertical.slug} className="max-w-[68ch] text-sm text-muted">
                {vertical.marketContextNote}
              </p>
            </div>

            {/* 2-column detail grid: 3-tier rewards + 4-week pre-launch checklist */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div data-vertical-rewards={vertical.slug} className="min-w-0 space-y-4 rounded-md bg-surface p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-base font-semibold text-fg">Gợi ý cấu trúc quà tặng 3 bậc</h4>
                  <InfoTip
                    id={`vertical-tier-tip-${vertical.slug}`}
                    label={`Giải thích nguyên tắc chia 3 bậc quà cho nhóm ${vertical.label}`}
                    variant="help"
                  >
                    Cấu trúc 3 bậc giúp tách rõ nhóm đặt sớm (Early Bird) để tạo đà 48 giờ đầu, bậc tiêu chuẩn gánh phần
                    lớn số suất hòa vốn và bậc combo giúp tối ưu chi phí vận chuyển trên mỗi sản phẩm.
                  </InfoTip>
                </div>

                <ol className="space-y-4">
                  {vertical.rewardTiers.map((tier) => (
                    <li
                      key={tier.id}
                      data-vertical-tier={tier.id}
                      className="min-w-0 border-t border-border pt-3 first:border-t-0 first:pt-0"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <span className="text-sm font-semibold text-fg">{tier.name}</span>
                        <span className="text-sm font-semibold whitespace-nowrap text-primary tabular-nums">
                          {tier.priceRangeLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-fg">{tier.deliverables}</p>
                      <p className="mt-0.5 text-sm text-muted">{tier.summary}</p>
                    </li>
                  ))}
                </ol>
              </div>

              <div
                data-vertical-checklist={vertical.slug}
                className="min-w-0 space-y-4 rounded-md bg-surface p-5 sm:p-6"
              >
                <h4 className="text-base font-semibold text-fg">Checklist 4 tuần chuẩn bị trước ngày mở bán</h4>

                <ol className="space-y-4">
                  {vertical.preLaunchChecklist.map((step) => (
                    <li
                      key={step.week}
                      data-vertical-week={step.week}
                      className="flex min-w-0 items-start gap-3 border-t border-border pt-3 first:border-t-0 first:pt-0"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded bg-primary-soft text-sm font-semibold text-primary tabular-nums"
                      >
                        {step.week}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-fg">
                          Tuần {step.week}: {step.title}
                        </p>
                        <p className="mt-0.5 text-sm text-muted">{step.action}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                <div className="border-t border-border pt-3">
                  <p className="flex items-start gap-2 text-sm text-muted">
                    <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
                    <span className="min-w-0">{vertical.moqLeadTimeNote}</span>
                  </p>
                </div>
              </div>
            </div>
          </ClientTabsContent>
        ))}
      </ClientTabs>

      {/* 1-tap deep-link CTA bar (strictly 1 .btn-primary in section, matched 52px button heights) */}
      <div
        data-vertical-actions={activeVertical.slug}
        className="mt-6 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4"
      >
        <ButtonLink
          href={activeDraftHref}
          size="lg"
          className="h-auto min-h-13 py-2 text-center max-sm:w-full"
          data-vertical-draft-link={activeVertical.slug}
        >
          Mở bản nháp mẫu {activeVertical.shortLabel} (0% phí)
        </ButtonLink>
        <ButtonLink
          href={activeCalculatorHref}
          variant="secondary"
          size="lg"
          className="h-auto min-h-13 py-2 text-center max-sm:w-full"
          data-vertical-calculator-link={activeVertical.slug}
        >
          Nạp sẵn vào Dự toán gọi vốn →
        </ButtonLink>
      </div>
    </div>
  )
}
