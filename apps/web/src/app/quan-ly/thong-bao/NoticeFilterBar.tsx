import Link from "next/link"

import { buttonClass } from "@/components/ui/Button"
import { SearchIcon } from "@/components/ui/icons"
import { FilterNav, TabNav } from "@/components/ui/Tabs"
import {
  NOTICE_STATUS_FILTERS,
  NOTICE_STATUS_LABELS,
  NOTICE_TOPIC_FILTERS,
  NOTICE_TOPIC_LABELS,
} from "@/lib/notice-filters"
import {
  hasActiveNoticeWorkbenchFilters,
  NOTICE_MAX_QUERY_LENGTH,
  NOTICE_WINDOW_FILTERS,
  NOTICE_WINDOW_LABELS,
  noticesWorkbenchHref,
  type NoticeTopicUnreadCounts,
  type NoticeWorkbenchFilters,
} from "@/lib/notices-workbench"

/**
 * Notification Command Center filter controls:
 * - Status tabs (`Tất cả`, `Chưa đọc`)
 * - Topic pills with per-topic unread counts
 * - Time-window pills (`Mọi thời gian`, `7 ngày qua`, `30 ngày qua`, `90 ngày qua`)
 * - Zero-JS GET keyword search form + clear-filters link (`/quan-ly/thong-bao`)
 */
export function NoticeFilterBar({
  filters,
  scopeUnread,
  topicUnread,
}: {
  filters: NoticeWorkbenchFilters
  scopeUnread: number
  topicUnread: NoticeTopicUnreadCounts
}) {
  const activeFilters = hasActiveNoticeWorkbenchFilters(filters)

  const statusItems = NOTICE_STATUS_FILTERS.map((status) => ({
    href: noticesWorkbenchHref({ status, topic: filters.topic, window: filters.window, q: filters.q, page: 1 }),
    label: NOTICE_STATUS_LABELS[status],
    current: filters.status === status,
    count: status === "unread" && scopeUnread > 0 ? scopeUnread : undefined,
  }))

  const topicItems = NOTICE_TOPIC_FILTERS.map((topic) => ({
    href: noticesWorkbenchHref({ status: filters.status, topic, window: filters.window, q: filters.q, page: 1 }),
    label: NOTICE_TOPIC_LABELS[topic],
    current: filters.topic === topic,
    count: topic !== "all" && topicUnread[topic] > 0 ? topicUnread[topic] : undefined,
  }))

  const windowItems = NOTICE_WINDOW_FILTERS.map((window) => ({
    href: noticesWorkbenchHref({ status: filters.status, topic: filters.topic, window, q: filters.q, page: 1 }),
    label: NOTICE_WINDOW_LABELS[window],
    current: filters.window === window,
  }))

  return (
    <div className="min-w-0 space-y-3">
      <TabNav label="Trạng thái thông báo" items={statusItems} />

      <div className="min-w-0 space-y-3 card p-4 sm:p-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Chủ đề thông báo</p>
          <FilterNav label="Chủ đề thông báo" items={topicItems} />
        </div>

        <div className="space-y-1 border-t border-border pt-3">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Khoảng thời gian</p>
          <FilterNav label="Khoảng thời gian thông báo" items={windowItems} />
        </div>

        <form
          key={`${filters.status}:${filters.topic}:${filters.window}:${filters.q}`}
          method="GET"
          action="/quan-ly/thong-bao"
          role="search"
          aria-label="Tìm kiếm thông báo"
          className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-end"
        >
          {filters.status === "unread" && <input type="hidden" name="status" value="unread" />}
          {filters.topic !== "all" && <input type="hidden" name="topic" value={filters.topic} />}
          {filters.window !== "all" && <input type="hidden" name="window" value={filters.window} />}

          <div className="min-w-0 flex-1">
            <label htmlFor="notices-search-q" className="label">
              Tìm trong tiêu đề và nội dung
            </label>
            <input
              id="notices-search-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              maxLength={NOTICE_MAX_QUERY_LENGTH}
              placeholder="Tên chiến dịch, mã ủng hộ (GV…), khảo sát…"
              className="field"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <button type="submit" className={buttonClass({ variant: "secondary" })}>
              <SearchIcon aria-hidden />
              <span>Tìm kiếm</span>
            </button>
            {activeFilters && (
              <Link href="/quan-ly/thong-bao" className={buttonClass({ variant: "ghost" })}>
                Xóa bộ lọc
              </Link>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
