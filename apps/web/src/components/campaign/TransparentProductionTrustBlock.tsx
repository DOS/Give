import clsx from "clsx"

import { Badge } from "@/components/ui/Badge"
import { LedgerIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { formatDate, formatVnd } from "@/lib/format"

export const TRANSPARENT_PRODUCTION_MOAT =
  "Tiền chỉ chuyển khi đạt mục tiêu · Sao kê sản xuất & hóa đơn xưởng công khai trên Give"

export interface TransparentProductionTrustBlockProps {
  /** Base funding goal in VND. */
  goalAmount: number
  /** Campaign end date ISO string (optional). */
  endsAt?: string | null
  /** Days backers have to complete payment once goal is met. */
  paymentWindowDays?: number
  /** Optional creator risk/fulfillment transparency note (e.g., demo or organizer note). */
  customRiskNote?: string | null
  /** Optional delivery window label (e.g., "01/2027"). */
  deliveryWindowLabel?: string | null
  /** Heading level for accessibility hierarchy. */
  headingLevel?: 2 | 3
  className?: string
}

/**
 * Risks & Transparent Production Trust Block (`Cam kết & Minh bạch sản xuất`,
 * DOS/Give#1809) highlighting Give's Vietnam crowdfunding trust moat against
 * abandoned-reward concerns ("Chống bùng hàng").
 */
export function TransparentProductionTrustBlock({
  goalAmount,
  endsAt = null,
  paymentWindowDays = 7,
  customRiskNote = null,
  deliveryWindowLabel = null,
  headingLevel = 2,
  className,
}: TransparentProductionTrustBlockProps) {
  const Heading = headingLevel === 3 ? "h3" : "h2"
  const endDateLabel = endsAt ? formatDate(endsAt) : null

  return (
    <section
      aria-labelledby="transparent-production-heading"
      data-transparent-production-trust
      className={clsx("min-w-0 card p-4 sm:p-6", className)}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />}>
          Chống bùng hàng
        </Badge>
        <Badge tone="neutral" wrap>
          0% phí giữ tiền trung gian
        </Badge>
      </div>

      <Heading id="transparent-production-heading" className="mt-3 text-h3 text-fg">
        Cam kết &amp; Minh bạch sản xuất
      </Heading>
      <p className="mt-1.5 text-sm font-semibold text-primary">{TRANSPARENT_PRODUCTION_MOAT}</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-md bg-surface p-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
            <span>Đạt mục tiêu mới thu tiền</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted tabular-nums">
            Nếu dự án không đạt {formatVnd(goalAmount)}
            {endDateLabel ? ` trước ${endDateLabel}` : ""}, không ai phải chuyển tiền. Đạt mốc thì bạn thanh toán trong{" "}
            {paymentWindowDays} ngày.
          </p>
        </div>

        <div className="min-w-0 rounded-md bg-surface p-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <LedgerIcon width={16} height={16} className="shrink-0 text-primary" />
            <span>Hóa đơn xưởng công khai</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            Mỗi khoản chi sản xuất, thực hiện và bàn giao đều hiển thị trên sao kê dự án kèm chứng từ đối soát để cộng
            đồng kiểm tra trực tiếp.
          </p>
        </div>

        <div className="min-w-0 rounded-md bg-surface p-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <SparkIcon width={16} height={16} className="shrink-0 text-accent" />
            <span>Rủi ro &amp; lịch giao quà</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            {customRiskNote?.trim()
              ? customRiskNote.trim()
              : deliveryWindowLabel
                ? `Quà dự kiến giao vào ${deliveryWindowLabel}. Nếu phát sinh chậm tiến độ sản xuất hoặc vận chuyển, người tổ chức cập nhật công khai trên trang dự án.`
                : "Mọi thay đổi về tiến độ xưởng sản xuất hoặc lịch giao hàng được người tổ chức thông báo công khai tại mục Cập nhật."}
          </p>
        </div>
      </div>
    </section>
  )
}
