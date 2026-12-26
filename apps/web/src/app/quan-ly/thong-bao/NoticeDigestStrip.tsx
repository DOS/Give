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
 * Compact Supporter Notification Digest Strip & Urgent Action Bar
 * (`/quan-ly/thong-bao`, DOS/Give#469, decluttered in DOS/Give#1076 UX Wave 5D).
 *
 * Mobile-first behavior:
 * - Hides empty zero-count noise completely when `totalUnread === 0` and no urgent items exist.
 * - Prioritizes urgent action-required highlights first (strictly excluding stopped-campaign
 *   payment notices), without nested bordered boxes (DESIGN.md Rule 2 & Section 5).
 * - Surfaces a compact single-row unread summary with non-zero per-topic quick filters only.
 */
export function NoticeDigestStrip({
  digest,
  filters,
}: {
  digest: NoticeDigestSummary
  filters: Pick<NoticeWorkbenchFilters, "status" | "topic" | "window" | "q">
}) {
  const hasUrgentSection = digest.urgentHighlights.length > 0 || digest.urgentCountOverflow
  if (digest.totalUnread === 0 && !hasUrgentSection) {
    return null
  }

  const urgentDisplay = digest.urgentCountOverflow
    ? `${COUNT.format(digest.urgentUnreadCount)}+`
    : COUNT.format(digest.urgentUnreadCount)

  const nonZeroTopicBuckets = NOTICE_TOPIC_BUCKETS.filter((bucket) => digest.topicUnread[bucket] > 0)
  const isAllUnreadExact =
    filters.status === "unread" && filters.topic === "all" && filters.window === "all" && filters.q.length === 0

  return (
    <section aria-labelledby="notices-digest-heading" data-notice-digest-strip className="min-w-0 space-y-3 card p-4">
      <h2 id="notices-digest-heading" className="sr-only">
        Tổng quan thông báo &amp; việc cần xử lý
      </h2>

      {hasUrgentSection && (
        <div className="space-y-3">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge tone="warning" wrap>
                Cần xử lý ngay
              </Badge>
              <p className="text-sm font-semibold text-fg tabular-nums">{`Ưu tiên cần bạn xử lý (${urgentDisplay})`}</p>
            </div>
            {(digest.urgentUnreadCount > digest.urgentHighlights.length || digest.urgentCountOverflow) && (
              <Link href={noticesWorkbenchHref({ status: "unread" })} className="hit-area text-sm link">
                Xem thêm
              </Link>
            )}
          </div>

          {digest.urgentHighlights.length > 0 ? (
            <ul aria-label="Thông báo cần xử lý ngay" className="divide-y divide-border">
              {digest.urgentHighlights.map((item) => (
                <li
                  key={item.notice.id}
                  className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {item.urgentLabel && (
                        <Badge tone="warning" wrap>
                          {item.urgentLabel}
                        </Badge>
                      )}
                      <span className="min-w-0 text-sm font-semibold break-words text-fg">{item.view.title}</span>
                    </div>
                    <p className="mt-1 line-clamp-1 text-sm break-words text-muted">{item.view.body}</p>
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
          ) : (
            <p className="text-sm text-muted">Còn thông báo ưu tiên cũ hơn ngoài phạm vi 100 mục mới nhất.</p>
          )}
        </div>
      )}

      {digest.totalUnread > 0 && (
        <nav
          aria-label="Phân bổ chưa đọc theo chủ đề"
          className={`flex flex-wrap items-center gap-x-2 gap-y-4 ${hasUrgentSection ? "border-t border-border pt-3" : ""}`}
        >
          <TagLink
            href={
              isAllUnreadExact
                ? noticesWorkbenchHref({})
                : noticesWorkbenchHref({ status: "unread", topic: "all", page: 1 })
            }
            current={isAllUnreadExact}
          >
            <span className="tabular-nums">{`${COUNT.format(digest.totalUnread)} thông báo chưa đọc`}</span>
          </TagLink>

          {nonZeroTopicBuckets.map((bucket) => {
            const count = digest.topicUnread[bucket]
            const isActive = filters.status === "unread" && filters.topic === bucket
            const isExactActive = isActive && filters.window === "all" && filters.q.length === 0
            return (
              <TagLink
                key={bucket}
                href={
                  isExactActive
                    ? noticesWorkbenchHref({})
                    : noticesWorkbenchHref({ status: "unread", topic: bucket, page: 1 })
                }
                current={isExactActive}
              >
                <span>{NOTICE_TOPIC_LABELS[bucket]}</span>
                <span className="tabular-nums">{`(${COUNT.format(count)})`}</span>
              </TagLink>
            )
          })}
        </nav>
      )}
    </section>
  )
}
