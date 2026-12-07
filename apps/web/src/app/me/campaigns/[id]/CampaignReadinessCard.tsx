import { Badge } from "@/components/ui/Badge"
import { AlertCircleIcon, CheckIcon } from "@/components/ui/icons"
import type { CampaignReadiness, ReadinessCheckItem } from "@/lib/campaign-readiness"

/**
 * Pre-submission readiness checklist card for editable campaigns
 * (`draft` / `changes_requested`, DOS/Give#360).
 *
 * Flat `.card` with semantic tokens and dividers only (no nested bordered
 * boxes, DESIGN.md 1 & 5) and >= 44px anchor jump targets for incomplete items.
 */
export function CampaignReadinessCard({ readiness, isOwner }: { readiness: CampaignReadiness; isOwner: boolean }) {
  const missingRequired = readiness.requiredTotalCount - readiness.requiredPassedCount

  return (
    <section id="readiness" aria-labelledby="readiness-title" className="scroll-mt-24 card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="readiness-title" className="text-h3">
          Kiểm tra trước khi gửi duyệt
        </h2>
        {readiness.isReadyToSubmit ? (
          <Badge tone="brand">{isOwner ? "Sẵn sàng gửi duyệt" : "Nội dung đã đầy đủ"}</Badge>
        ) : (
          <Badge tone="warning">Còn {missingRequired} mục bắt buộc</Badge>
        )}
      </div>

      <p className="mt-2 max-w-[68ch] text-sm text-muted">
        Đã đạt{" "}
        <span className="font-semibold text-fg tabular-nums">
          {readiness.requiredPassedCount}/{readiness.requiredTotalCount}
        </span>{" "}
        mục bắt buộc.{" "}
        {readiness.isReadyToSubmit
          ? isOwner
            ? "Mọi điều kiện bắt buộc đã đầy đủ; bạn có thể gửi duyệt ở mục Trạng thái."
            : "Mọi nội dung cần thiết đã đầy đủ; bạn có thể báo người tổ chức chính kiểm tra tài khoản nhận tiền và gửi duyệt."
          : "Hoàn thiện các mục còn thiếu bên dưới và bấm Lưu nội dung trước khi gửi duyệt."}
      </p>

      {!isOwner && (
        <p className="mt-1 max-w-[68ch] text-sm text-muted">
          Tài khoản nhận tiền và thao tác gửi duyệt do người tổ chức chính thực hiện.
        </p>
      )}

      <ul className="mt-4 divide-y divide-border">
        {readiness.items.map((item) => (
          <ReadinessRow key={item.id} item={item} />
        ))}
      </ul>

      {readiness.isReadyToSubmit && isOwner && (
        <div className="mt-4 border-t border-border pt-3">
          <a href="#status" className="inline-flex min-h-11 items-center text-sm link">
            Đi tới mục Gửi duyệt →
          </a>
        </div>
      )}
    </section>
  )
}

function ReadinessRow({ item }: { item: ReadinessCheckItem }) {
  const statusLabel = item.passed ? "Đạt" : item.required ? "Chưa đạt (bắt buộc)" : "Khuyến nghị"

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
        <span
          aria-hidden
          className={
            item.passed
              ? "mt-0.5 flex size-5 shrink-0 items-center justify-center text-primary"
              : item.required
                ? "mt-0.5 flex size-5 shrink-0 items-center justify-center text-warning"
                : "mt-0.5 flex size-5 shrink-0 items-center justify-center text-muted"
          }
        >
          {item.passed ? <CheckIcon width={20} height={20} /> : <AlertCircleIcon width={20} height={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-medium break-words text-fg">
            <span className="sr-only">{statusLabel}: </span>
            {item.label}
            {!item.required && <span className="font-normal text-muted"> (khuyến nghị)</span>}
          </p>
          <p className="text-sm break-words text-muted">{item.detail}</p>
        </div>
      </div>

      {item.passed ? (
        <span aria-hidden className="shrink-0 text-sm font-medium text-primary">
          Đạt
        </span>
      ) : (
        <a href={item.href} className="inline-flex min-h-11 shrink-0 items-center px-1 text-sm link">
          {item.actionLabel}
          <span className="sr-only">: {item.label}</span>
        </a>
      )}
    </li>
  )
}
