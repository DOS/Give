"use client"

import { type MouseEvent, useId, useState, useSyncExternalStore } from "react"

import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { ShieldIcon, SparkIcon, UsersIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress } from "@/components/ui/Progress"
import { Separator } from "@/components/ui/Separator"
import {
  buildCsrPilotHref,
  buildCsrProposalHref,
  dispatchCsrPilotPrefill,
  parseCsrFunnelSearchParams,
} from "@/lib/csr-funnel"
import { formatVndBigInt } from "@/lib/decree-93-report"
import { formatVnd } from "@/lib/format"
import {
  CIT_TAX_DEDUCTION_ADVISORY_NOTE,
  computeCorporateMatchSimulation,
  DEFAULT_AVG_DONOR_GIFT_VND,
  DEFAULT_SPONSOR_CAP_VND,
  DONOR_AVG_GIFT_PRESETS,
  estimateCitTaxBenefit,
  formatViCount,
  SPONSOR_CAP_PRESETS,
  SPONSOR_SIMULATOR_ZERO_CUSTODY_DISCLAIMER,
  type DonorAvgGiftPreset,
  type SponsorCapPreset,
} from "@/lib/partner-calculators"
import { cn } from "@/lib/utils"

export interface SponsorMatchCalculatorProps {
  id?: string
  className?: string
  defaultCapVnd?: SponsorCapPreset
  defaultAvgGiftVnd?: DonorAvgGiftPreset
}

/**
 * Interactive Corporate CSR 1:1 Matching Impact Simulator for `/doanh-nghiep`
 * (DOS/Give#512).
 *
 * Strict DESIGN.md compliance:
 * - Single Card outer container with flat Separator hairlines and borderless
 *   `bg-surface` / `bg-primary-soft` blocks (zero nested bordered cards).
 * - Semantic tokens only, 4px/6px radii, 150ms color transitions, `tabular-nums`
 *   on every VND figure and donor count, and 44px (`min-h-11`) touch targets.
 */
const noSubscribe = () => () => {}
const getBrowserSearch = () => window.location.search
const getServerSearch = () => ""

export function SponsorMatchCalculator({
  id = "mo-phong-doi-ung",
  className,
  defaultCapVnd = DEFAULT_SPONSOR_CAP_VND,
  defaultAvgGiftVnd = DEFAULT_AVG_DONOR_GIFT_VND,
}: SponsorMatchCalculatorProps = {}) {
  const browserSearch = useSyncExternalStore(noSubscribe, getBrowserSearch, getServerSearch)
  const [userSelectedCap, setUserSelectedCap] = useState<number | null>(null)
  const [selectedAvgGift, setSelectedAvgGift] = useState<number>(defaultAvgGiftVnd)

  const urlCap = parseCsrFunnelSearchParams(browserSearch).cap
  const initialCapFromUrl =
    urlCap !== undefined && urlCap <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(urlCap) : undefined
  const selectedCap = userSelectedCap ?? initialCapFromUrl ?? defaultCapVnd

  const uid = useId()
  const capGroupLabelId = `${uid}-cap-label`
  const giftGroupLabelId = `${uid}-gift-label`

  const simulation = computeCorporateMatchSimulation(selectedCap, selectedAvgGift)
  const citEstimate = estimateCitTaxBenefit(simulation.sponsorMatchVnd)
  const scenarioInput = {
    cap: selectedCap,
    goal: simulation.communityRaisedVnd,
    ratio: "1:1" as const,
  }
  const pilotHref = buildCsrPilotHref(scenarioInput)
  const proposalHref = buildCsrProposalHref(scenarioInput)

  function handlePilotCtaClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

    event.preventDefault()
    window.history.replaceState(null, "", pilotHref)
    dispatchCsrPilotPrefill(scenarioInput)

    const inquirySection = document.getElementById("dang-ky")
    if (inquirySection && typeof inquirySection.scrollIntoView === "function") {
      const reducedMotion =
        typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
      inquirySection.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" })
    }
  }

  return (
    <Card id={id} data-sponsor-csr-simulator className={cn("scroll-mt-24", className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand" icon={<SparkIcon width={14} height={14} />}>
            Mô phỏng tài trợ đối ứng 1:1
          </Badge>
        </div>
        <CardTitle as="h2">Ước tính tác động xã hội từ ngân sách CSR</CardTitle>
        <CardDescription className="max-w-[68ch]">
          Chọn hạn mức doanh nghiệp dự kiến cam kết và mức ủng hộ bình quân của mỗi cá nhân để xem tổng nguồn lực 2×
          được kích hoạt trực tiếp cho chiến dịch.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="min-w-0">
            <p id={capGroupLabelId} className="text-sm font-medium text-fg">
              Hạn mức ngân sách doanh nghiệp cam kết (1:1)
            </p>
            <div role="group" aria-labelledby={capGroupLabelId} className="mt-2 flex flex-wrap gap-2">
              {SPONSOR_CAP_PRESETS.map((preset) => {
                const active = selectedCap === preset
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    data-cap-preset={preset}
                    onClick={() => setUserSelectedCap(preset)}
                    className={cn(
                      "min-h-11 cursor-pointer rounded border px-3 py-2 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                      active
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border bg-surface text-fg hover:border-muted"
                    )}
                  >
                    {formatVnd(preset)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="min-w-0">
            <p id={giftGroupLabelId} className="text-sm font-medium text-fg">
              Mức ủng hộ trung bình mỗi lượt từ cộng đồng
            </p>
            <div role="group" aria-labelledby={giftGroupLabelId} className="mt-2 flex flex-wrap gap-2">
              {DONOR_AVG_GIFT_PRESETS.map((preset) => {
                const active = selectedAvgGift === preset
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    data-gift-preset={preset}
                    onClick={() => setSelectedAvgGift(preset)}
                    className={cn(
                      "min-h-11 cursor-pointer rounded border px-3 py-2 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                      active
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border bg-surface text-fg hover:border-muted"
                    )}
                  >
                    {formatVnd(preset)}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <Separator />

        <div className="space-y-6">
          <div className="sr-only" aria-live="polite" aria-atomic="true" data-sim-live-summary>
            Ngân sách doanh nghiệp cam kết {formatVnd(simulation.sponsorMatchVnd)}, cộng đồng quyên góp{" "}
            {formatVnd(simulation.communityRaisedVnd)} với khoảng {formatViCount(simulation.estimatedDonors)} lượt ủng
            hộ, tổng tác động dự kiến {formatVnd(simulation.totalImpactVnd)}.
          </div>

          <dl className="grid gap-4 md:grid-cols-3">
            <div className="min-w-0 rounded-md bg-surface p-4">
              <dt className="text-sm font-medium text-muted">Ngân sách doanh nghiệp cam kết (1:1)</dt>
              <dd data-sim-corporate className="mt-2 text-h3 font-bold text-fg tabular-nums">
                {formatVnd(simulation.sponsorMatchVnd)}
              </dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                Mỗi {formatVnd(simulation.singleDonorPreview.donationVnd)} cộng đồng ủng hộ kích hoạt +
                {formatVnd(simulation.singleDonorPreview.sponsorMatchVnd)} đối ứng.
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4">
              <dt className="text-sm font-medium text-muted">Cộng đồng quyên góp trực tiếp</dt>
              <dd data-sim-community className="mt-2 text-h3 font-bold text-fg tabular-nums">
                {formatVnd(simulation.communityRaisedVnd)}
              </dd>
              <p data-sim-donors className="mt-1 flex items-center gap-2 text-sm text-muted tabular-nums">
                <UsersIcon width={16} height={16} className="shrink-0 text-primary" />
                <span>
                  ~<strong className="font-semibold text-fg">{formatViCount(simulation.estimatedDonors)}</strong> lượt
                  ủng hộ ở mức TB {formatVnd(simulation.avgDonorGiftVnd)}
                </span>
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-primary-soft p-4">
              <dt className="text-sm font-medium text-primary">Tổng tác động xã hội dự kiến (2×)</dt>
              <dd data-sim-total className="mt-2 text-figure text-primary tabular-nums">
                {formatVnd(simulation.totalImpactVnd)}
              </dd>
              <p className="mt-1 text-sm text-fg">
                Nhân đôi nguồn lực thực tế đến thẳng tài khoản ngân hàng của chiến dịch.
              </p>
            </div>
          </dl>

          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-fg tabular-nums">
                {simulation.communitySharePercent}% Cộng đồng ({formatVnd(simulation.communityRaisedVnd)})
              </span>
              <span className="font-medium text-primary tabular-nums">
                {simulation.sponsorSharePercent}% Doanh nghiệp đối ứng 1:1 ({formatVnd(simulation.sponsorMatchVnd)})
              </span>
            </div>
            <Progress
              value={simulation.communitySharePercent}
              max={100}
              size="lg"
              track="border"
              tone="primary"
              aria-label={`Cơ cấu nguồn lực ${simulation.communitySharePercent}% cộng đồng quyên góp và ${simulation.sponsorSharePercent}% doanh nghiệp đối ứng 1:1`}
              getValueLabel={() =>
                `${simulation.communitySharePercent}% cộng đồng và ${simulation.sponsorSharePercent}% doanh nghiệp đối ứng`
              }
            />
          </div>

          <div data-sim-cit-estimate className="space-y-3 rounded-md bg-surface p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-semibold text-fg">
                Ước tính chi phí được trừ thuế TNDN ({citEstimate.citRatePercent}% · TT 96/2015/TT-BTC)
              </p>
              <InfoTip label="Lưu ý tham khảo về ước tính khấu trừ thuế TNDN theo Thông tư 96/2015/TT-BTC">
                {CIT_TAX_DEDUCTION_ADVISORY_NOTE}
              </InfoTip>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-sm text-muted">Thuế TNDN ước tính giảm ({citEstimate.citRatePercent}%)</dt>
                <dd data-sim-cit-savings className="mt-0.5 text-h3 font-bold text-primary tabular-nums">
                  {formatVndBigInt(citEstimate.estimatedTaxSavingsVnd)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm text-muted">Chi phí CSR ròng sau thuế (ước tính)</dt>
                <dd data-sim-cit-net-cost className="mt-0.5 text-h3 font-bold text-fg tabular-nums">
                  {formatVndBigInt(citEstimate.netAfterTaxCostVnd)}
                </dd>
              </div>
            </dl>
            <p className="max-w-[68ch] text-xs text-muted">
              Minh họa tham khảo cho khoản tài trợ đủ điều kiện kèm hồ sơ Nghị định 93 — không phải tư vấn thuế ràng
              buộc.
            </p>
          </div>
        </div>

        <Separator />

        <div
          role="note"
          data-sim-zero-custody-disclaimer
          className="flex items-start gap-3 rounded-md bg-surface p-4 text-sm text-muted"
        >
          <ShieldIcon width={16} height={16} className="mt-1 shrink-0 text-primary" />
          <p className="max-w-[68ch] text-fg">{SPONSOR_SIMULATOR_ZERO_CUSTODY_DISCLAIMER}</p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <ButtonLink
            href={pilotHref}
            variant="primary"
            onClick={handlePilotCtaClick}
            data-sim-pilot-cta
            className="max-sm:w-full"
          >
            Đăng ký gói thí điểm với ngân sách này →
          </ButtonLink>
          <ButtonLink href={proposalHref} variant="secondary" data-sim-proposal-cta className="max-sm:w-full">
            Tạo đề xuất CSR A4 / PDF →
          </ButtonLink>
        </div>
      </CardContent>
    </Card>
  )
}
