import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { TagLink } from "@/components/ui/Tag"
import { NOTICE_TOPIC_LABELS } from "@/lib/notice-filters"
import {
  NOTICE_TOPIC_BUCKETS,
  noticesWorkbenchHref,
  type NoticeDigestSummary,
  type NoticeWorkbenchFilters,
} from "@/lib/notices-workbench"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Supporter Notification Digest KPI Strip & Action-Required Highlights
 * (`/quan-ly/thong-bao`, DOS/Give#469).
 *
 * Shows:
 * - Total unread count across all topics.
 * - Urgent action-required unread count & top actionable highlights
 *   (strictly excluding stopped-campaign payment notices).
 * - Per-topic unread quick-filter pills.
 */
export function NoticeDigestStrip({
  digest,
  filters,
}: {
  digest: NoticeDigestSummary
  filters: Pick<NoticeWorkbenchFilters, "status" | "topic" | "window" | "q">
}) {
  const urgentDisplay = digest.urgentCountOverflow
    ? `${COUNT.format(digest.urgentUnreadCount)}+`
    : COUNT.format(digest.urgentUnreadCount)

  return (
    <section aria-labelledby="notices-digest-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="notices-digest-heading" className="text-h3 text-fg">
          Tổng quan thông báo &amp; việc cần xử lý
        </h2>
        <p className="text-sm text-muted tabular-nums">
          {digest.totalUnread > 0
            ? `${COUNT.format(digest.totalUnread)} thông báo chưa đọc`
            : "Tất cả thông báo đã được đọc"}
        </p>
      </div>

      <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
        <div>
          <dt className="text-sm text-muted">Tổng chưa đọc</dt>
          <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">{COUNT.format(digest.totalUnread)}</dd>
          <dd className="mt-1 text-sm text-muted">
            {digest.totalUnread > 0 ? (
              <Link
                href={noticesWorkbenchHref({ status: "unread", topic: "all", window: filters.window, q: filters.q })}
                className="link font-medium"
              >
                Lọc tất cả chưa đọc
              </Link>
            ) : (
              "Hộp thư đang gọn gàng."
            )}
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Cần xử lý ngay</dt>
          <dd className="mt-1 flex items-center gap-2 text-h2 font-bold text-fg tabular-nums">
            <span>{urgentDisplay}</span>
            {digest.urgentUnreadCount > 0 && <Badge tone="warning">Ưu tiên</Badge>}
          </dd>
          <dd className="mt-1 text-sm text-muted">
            {digest.urgentUnreadCount > 0
              ? "Bao gồm hạn thanh toán đang mở, khảo sát nhận quà, giải trình hoặc phản hồi."
              : digest.urgentCountOverflow
                ? "Còn thông báo ưu tiên cũ hơn ngoài phạm vi 100 mục mới nhất."
                : "Không có việc khẩn cấp chưa đọc."}
          </dd>
        </div>

        <div className="sm:col-span-2 lg:col-span-1">
          <dt className="text-sm text-muted">Chưa đọc theo chủ đề</dt>
          <dd className="mt-2">
            <nav aria-label="Phân bổ chưa đọc theo chủ đề" className="flex flex-wrap gap-2">
              {NOTICE_TOPIC_BUCKETS.map((bucket) => {
                const count = digest.topicUnread[bucket]
                return (
                  <TagLink
                    key={bucket}
                    href={noticesWorkbenchHref({ status: "unread", topic: bucket, page: 1 })}
                    current={filters.status === "unread" && filters.topic === bucket}
                  >
                    <span>{NOTICE_TOPIC_LABELS[bucket]}</span>
                    <span className="tabular-nums">({COUNT.format(count)})</span>
                  </TagLink>
                )
              })}
            </nav>
          </dd>
        </div>
      </dl>

      {digest.urgentHighlights.length > 0 && (
        <div
          aria-label="Thông báo cần xử lý ngay"
          className="space-y-3 rounded border border-border bg-surface p-3 sm:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">
              {`Ưu tiên cần bạn xử lý (${urgentDisplay})`}
            </p>
            {digest.urgentUnreadCount > digest.urgentHighlights.length && (
              <Link href={noticesWorkbenchHref({ status: "unread" })} className="text-xs link font-medium">
                Xem thêm trong hộp thư chưa đọc
              </Link>
            )}
          </div>
          <ul className="divide-y divide-border">
            {digest.urgentHighlights.map((item) => (
              <li
                key={item.notice.id}
                className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.urgentLabel && <Badge tone="warning">{item.urgentLabel}</Badge>}
                    <span className="text-sm font-semibold break-words text-fg">{item.view.title}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm break-words text-muted">{item.view.body}</p>
                </div>
                {item.view.href && item.view.linkLabel && (
                  <div className="sm:shrink-0">
                    <ButtonLink href={item.view.href} variant="secondary" size="sm">
                      {item.view.linkLabel}
                    </ButtonLink>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
