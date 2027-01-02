"use client"

import Link from "next/link"
import { useId } from "react"

import { Badge } from "@/components/ui/Badge"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import type { CampaignStatus, CampaignType } from "@/lib/campaigns"

const COUNT_FORMAT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 })
const PERCENT_FORMAT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 })

export const FUNNEL_EMPTY_LABEL = "Chưa có dữ liệu"
export const FUNNEL_PAYMENT_NOT_OPEN_LABEL = "Chưa đến bước thanh toán"

export interface ConversionFunnelInput {
  readonly campaignType: CampaignType
  /**
   * Confirmed audience / follower count from `give.campaign_follower_count`
   * (zero-PII aggregate RPC), or `null` when unavailable.
   */
  readonly audienceCount: number | null
  /**
   * Total non-cancelled pledges (`back`) or donation intents (`give`) from
   * `give.contributions` under owner RLS, or `null` when unavailable.
   */
  readonly intentCount: number | null
  /**
   * Currently paid pledges (`back`, excluding refunded pledges) or
   * bank-matched donations (`give`), or `null` when unavailable.
   */
  readonly verifiedCount: number | null
}

export interface ConversionRateMetric {
  /** Rounded percentage in `[0, 100]` (clamped to `100` when `exceeded` is true). */
  readonly percent: number
  /** Visual fill percentage clamped strictly to `[0, 100]`. */
  readonly barPercent: number
  /** Vietnamese display label (e.g. `"25%"`, `"33,3%"`, `"< 0,1%"`, `"> 100%"`). */
  readonly label: string
  /** True when numerator exceeded denominator (e.g. direct visitors pledged without following first). */
  readonly exceeded: boolean
}

export interface ConversionFunnelStep {
  readonly key: "audience" | "intent" | "verified"
  readonly stepNumber: 1 | 2 | 3
  readonly label: string
  readonly unit: string
  /** Sanitized non-negative integer count, or `null` when unavailable. */
  readonly count: number | null
  /** Formatted count for Vietnamese UI, or `"Chưa có dữ liệu"` when unavailable. */
  readonly formattedCount: string
  /** Relative bar width `[0, 100]` scaled against the largest known step in the funnel. */
  readonly barPercent: number
  readonly tone: ProgressTone
}

export interface ConversionFunnelModel {
  readonly campaignType: CampaignType
  readonly steps: readonly [ConversionFunnelStep, ConversionFunnelStep, ConversionFunnelStep]
  readonly audienceToIntentLabel: string
  readonly intentToVerifiedLabel: string
  readonly audienceToIntent: ConversionRateMetric | null
  readonly intentToVerified: ConversionRateMetric | null
  /** True when at least one step has a positive known count (`> 0`). */
  readonly hasAnyData: boolean
}

function sanitizeCount(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  return Math.trunc(value)
}

/**
 * Computes a safe, rounded conversion rate between two funnel stages.
 *
 * Returns `null` whenever either count is unavailable (`null`, `NaN`,
 * `Infinity`, negative) or when the denominator is `0` so the UI never shows
 * `NaN%`, `Infinity%`, divide-by-zero artifacts, or fabricated numbers.
 */
export function computeConversionRate(
  numerator: number | null | undefined,
  denominator: number | null | undefined
): ConversionRateMetric | null {
  const safeNum = sanitizeCount(numerator)
  const safeDen = sanitizeCount(denominator)
  if (safeNum === null || safeDen === null || safeDen <= 0) return null

  const rawPercent = (safeNum / safeDen) * 100
  if (!Number.isFinite(rawPercent) || rawPercent < 0) return null

  if (rawPercent === 0) {
    return { percent: 0, barPercent: 0, label: "0%", exceeded: false }
  }
  if (rawPercent < 0.1) {
    return { percent: 0.1, barPercent: 1, label: "< 0,1%", exceeded: false }
  }
  if (rawPercent > 100) {
    return { percent: 100, barPercent: 100, label: "> 100%", exceeded: true }
  }

  let rounded = Math.round(rawPercent * 10) / 10
  // Never round up to 100% when some intents have not yet converted.
  if (safeNum < safeDen && rounded >= 100) {
    rounded = 99.9
  }
  const barPercent = Math.max(0, Math.min(100, rounded))
  return {
    percent: barPercent,
    barPercent,
    label: `${PERCENT_FORMAT.format(rounded)}%`,
    exceeded: false,
  }
}

/** Formats a conversion rate metric for display, returning `"Chưa có dữ liệu"` when unavailable. */
export function formatFunnelRateLabel(metric: ConversionRateMetric | null): string {
  return metric ? metric.label : FUNNEL_EMPTY_LABEL
}

function relativeBarPercent(count: number | null, maxCount: number): number {
  if (count === null || count <= 0 || maxCount <= 0) return 0
  const raw = (count / maxCount) * 100
  return Math.max(2, Math.min(100, Math.round(raw)))
}

/** Builds the pure 3-step funnel model and safe conversion percentages for `back` or `give` campaigns. */
export function buildConversionFunnelModel(input: ConversionFunnelInput): ConversionFunnelModel {
  const isGive = input.campaignType === "give"
  const audienceCount = sanitizeCount(input.audienceCount)
  const intentCount = sanitizeCount(input.intentCount)
  const verifiedCount = sanitizeCount(input.verifiedCount)

  const maxKnown = Math.max(audienceCount ?? 0, intentCount ?? 0, verifiedCount ?? 0)
  const hasAnyData = maxKnown > 0

  const steps: readonly [ConversionFunnelStep, ConversionFunnelStep, ConversionFunnelStep] = [
    {
      key: "audience",
      stepNumber: 1,
      label: "Người theo dõi",
      unit: "tài khoản",
      count: audienceCount,
      formattedCount: audienceCount === null ? FUNNEL_EMPTY_LABEL : COUNT_FORMAT.format(audienceCount),
      barPercent: relativeBarPercent(audienceCount, maxKnown),
      tone: "neutral",
    },
    {
      key: "intent",
      stepNumber: 2,
      label: isGive ? "Ý định ủng hộ" : "Lượt cam kết",
      unit: isGive ? "lượt tạo mã" : "cam kết",
      count: intentCount,
      formattedCount: intentCount === null ? FUNNEL_EMPTY_LABEL : COUNT_FORMAT.format(intentCount),
      barPercent: relativeBarPercent(intentCount, maxKnown),
      tone: "accent",
    },
    {
      key: "verified",
      stepNumber: 3,
      label: isGive ? "Đã xác minh chuyển khoản" : "Đã thanh toán (chưa hoàn)",
      unit: isGive ? "đã khớp" : "đã trả",
      count: verifiedCount,
      formattedCount: verifiedCount === null ? FUNNEL_EMPTY_LABEL : COUNT_FORMAT.format(verifiedCount),
      barPercent: relativeBarPercent(verifiedCount, maxKnown),
      tone: "primary",
    },
  ]

  return {
    campaignType: input.campaignType,
    steps,
    audienceToIntentLabel: isGive ? "Theo dõi → Ý định ủng hộ" : "Theo dõi → Cam kết",
    intentToVerifiedLabel: isGive ? "Ý định → Đã xác minh" : "Cam kết → Đã thanh toán",
    audienceToIntent: computeConversionRate(intentCount, audienceCount),
    intentToVerified: computeConversionRate(verifiedCount, intentCount),
    hasAnyData,
  }
}

export interface CampaignConversionFunnelCardProps extends ConversionFunnelInput {
  readonly campaignId: string
  readonly campaignStatus?: CampaignStatus
  readonly showAnalyticsLink?: boolean
  readonly showSupportersLink?: boolean
}

/**
 * Organizer-only 3-step conversion funnel card on `/quan-ly/chien-dich/[id]`
 * (Give v140E, DOS/Give#1828).
 *
 * Design & privacy invariants:
 * - Decree 13 zero-PII: renders strictly aggregate integer counts and safe
 *   percentages only (zero email addresses, donor names, or user IDs).
 * - Zero nested `.card .card`: single semantic `bg-surface` border container.
 * - Semantic tokens only, `tabular-nums`, `min-h-11` interactive targets,
 *   responsive single-column stack at `375px`, and print-exact progress fills.
 * - Honest empty states: displays `"Chưa có dữ liệu"` when a count is missing
 *   or when a conversion rate denominator is `0`.
 */
export function CampaignConversionFunnelCard({
  campaignId,
  campaignType,
  campaignStatus,
  audienceCount,
  intentCount,
  verifiedCount,
  showAnalyticsLink = false,
  showSupportersLink = false,
}: CampaignConversionFunnelCardProps) {
  const rawTipId = useId()
  const tipId = `conversion-funnel-tip-${rawTipId.replace(/[^a-zA-Z0-9_-]/g, "")}`
  const isGive = campaignType === "give"
  const isPrelaunch = campaignStatus === "approved"
  const isBackPaymentPending = !isGive && (campaignStatus === "live" || campaignStatus === "settling")

  const model = buildConversionFunnelModel({
    campaignType,
    audienceCount,
    intentCount,
    verifiedCount: isBackPaymentPending ? null : verifiedCount,
  })

  const rateRows = [
    {
      key: "audience_to_intent",
      label: model.audienceToIntentLabel,
      metric: model.audienceToIntent,
      emptyLabel: FUNNEL_EMPTY_LABEL,
    },
    {
      key: "intent_to_verified",
      label: model.intentToVerifiedLabel,
      metric: model.intentToVerified,
      emptyLabel: isBackPaymentPending ? FUNNEL_PAYMENT_NOT_OPEN_LABEL : FUNNEL_EMPTY_LABEL,
    },
  ] as const

  const hasFooterLinks = showSupportersLink || showAnalyticsLink

  return (
    <article
      id="conversion-funnel"
      aria-labelledby="conversion-funnel-heading"
      data-conversion-funnel=""
      data-campaign-type={campaignType}
      className="min-w-0 break-inside-avoid space-y-4 rounded-md border border-border bg-surface p-4 [print-color-adjust:exact] sm:p-6"
    >
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 id="conversion-funnel-heading" className="min-w-0 text-h3 break-words text-fg">
            Phễu chuyển đổi
          </h2>
          {isPrelaunch && (
            <Badge tone="info" wrap data-funnel-prelaunch-badge="">
              Sắp ra mắt
            </Badge>
          )}
          <InfoTip id={tipId} variant="help" label="Giải thích nguồn số liệu và nguyên tắc ẩn thông tin cá nhân">
            Chỉ hiển thị số lượng tổng hợp dành riêng cho chủ chiến dịch (không có email, tên hay mã người dùng). Bước 1
            đếm tài khoản đang theo dõi chiến dịch; người đăng ký email ẩn danh chưa được mở thống kê tổng hợp.{" "}
            {isGive
              ? "Bước 2 đếm lượt tạo mã ủng hộ; bước 3 đếm khoản đã xác minh chuyển khoản trên sao kê."
              : "Bước 2 đếm cam kết chưa hủy; bước 3 chỉ đếm cam kết hiện đang ở trạng thái đã thanh toán (không tính các cam kết đã hoàn tiền sau đó)."}{" "}
            Nếu có người ủng hộ trực tiếp mà không theo dõi trước, tỉ lệ bước đầu có thể hiển thị &gt; 100%.
          </InfoTip>
        </div>
        <Badge tone="neutral" wrap>
          Chỉ số tổng hợp
        </Badge>
      </header>

      <div className="space-y-4">
        <ol className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Ba bước của phễu chuyển đổi">
          {model.steps.map((step) => {
            const isPaymentNotOpen = isBackPaymentPending && step.key === "verified"
            const isMissing = step.count === null
            const stepDisplayText = isPaymentNotOpen ? FUNNEL_PAYMENT_NOT_OPEN_LABEL : step.formattedCount
            const progressValue = isMissing || isPaymentNotOpen ? null : step.barPercent
            return (
              <li
                key={step.key}
                data-funnel-step={step.key}
                className="flex min-w-0 flex-col gap-2 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4 sm:first:border-l-0 sm:first:pl-0"
              >
                <div className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="min-w-0 text-sm font-medium break-words text-muted">
                    {step.stepNumber}. {step.label}
                  </span>
                </div>
                <p
                  data-funnel-count={step.key}
                  className={
                    isMissing ? "text-sm font-medium text-muted" : "text-h3 font-bold break-words text-fg tabular-nums"
                  }
                >
                  {stepDisplayText}
                  {!isMissing && <span className="ml-1.5 text-sm font-normal text-muted">{step.unit}</span>}
                </p>
                <Progress
                  value={progressValue}
                  max={100}
                  size="md"
                  track="border"
                  tone={step.tone}
                  aria-label={`${step.label}: ${stepDisplayText}${isMissing ? "" : ` ${step.unit}`}`}
                />
              </li>
            )
          })}
        </ol>

        <dl className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
          {rateRows.map((row) => (
            <div key={row.key} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <dt className="min-w-0 text-sm text-muted">{row.label}</dt>
              <dd
                data-funnel-rate={row.key}
                className={
                  row.metric === null
                    ? "shrink-0 text-sm font-medium text-muted"
                    : "shrink-0 text-base font-semibold text-primary tabular-nums"
                }
              >
                {row.metric === null ? row.emptyLabel : formatFunnelRateLabel(row.metric)}
              </dd>
            </div>
          ))}
        </dl>

        {!model.hasAnyData && (
          <p data-funnel-empty="" className="max-w-[68ch] text-sm text-muted">
            {isGive
              ? "Chưa có dữ liệu chuyển đổi. Số liệu sẽ tự động cập nhật khi có người theo dõi và ủng hộ."
              : "Chưa có dữ liệu chuyển đổi. Số liệu sẽ tự động cập nhật khi có người theo dõi và cam kết."}
          </p>
        )}
      </div>

      {hasFooterLinks && (
        <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-3 print:hidden">
          {showSupportersLink && (
            <Link
              href={`/quan-ly/chien-dich/${campaignId}/nguoi-ung-ho`}
              className="inline-flex min-h-11 items-center text-sm link"
            >
              {isGive ? "Xem danh sách người ủng hộ →" : "Xem danh sách cam kết & ủng hộ →"}
            </Link>
          )}
          {showAnalyticsLink && (
            <Link
              href={`/quan-ly/chien-dich/${campaignId}?tab=analytics`}
              className="inline-flex min-h-11 items-center text-sm link"
            >
              Xem thống kê lượt xem →
            </Link>
          )}
        </footer>
      )}
    </article>
  )
}
