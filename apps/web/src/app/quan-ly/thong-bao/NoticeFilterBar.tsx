import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { ChevronDownIcon, SearchIcon } from "@/components/ui/icons"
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

import { NoticeSearchInput } from "./NoticeSearchInput"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Notification Command Center filter controls (UX Wave 5D, DOS/Give#1076):
 * - Primary status `TabNav` (`Tất cả`, `Chưa đọc`) always visible.
 * - Secondary controls (`Chủ đề`, `Khoảng thời gian`, zero-JS GET `Tìm kiếm`) collapsed
 *   inside a native `<details>` filter toggle with an active-filter count badge,
 *   auto-opening whenever any secondary filter or query is active in the URL.
 * - `NoticeSearchInput` adds the `/` shortcut (opens the `<details>`), IME-safe `Escape`,
 *   and a hydration-safe clear control while keeping zero-JS GET semantics.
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
  const secondaryFilterCount =
    (filters.topic !== "all" ? 1 : 0) + (filters.window !== "all" ? 1 : 0) + (filters.q.length > 0 ? 1 : 0)
  const hasSecondaryFilters = secondaryFilterCount > 0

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

      <details
        key={hasSecondaryFilters ? "notice-filters-open" : "notice-filters-closed"}
        open={hasSecondaryFilters}
        data-notice-filters-disclosure
        className="group/notice-filters min-w-0 card px-4 py-1 sm:px-6"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span>Bộ lọc &amp; tìm kiếm</span>
            {secondaryFilterCount > 0 ? (
              <Badge tone="brand" wrap data-active-filter-count={secondaryFilterCount}>
                {`Đang lọc (${COUNT.format(secondaryFilterCount)})`}
              </Badge>
            ) : (
              <span className="hidden font-normal text-muted sm:inline">Chủ đề, thời gian, từ khóa</span>
            )}
          </span>
          <ChevronDownIcon
            width={16}
            height={16}
            aria-hidden
            className="shrink-0 text-muted transition-transform duration-150 group-open/notice-filters:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="space-y-3 border-t border-border pt-3 pb-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-muted">Chủ đề thông báo</p>
            <FilterNav label="Chủ đề thông báo" items={topicItems} />
          </div>

          <div className="space-y-1 border-t border-border pt-3">
            <p className="text-sm font-medium text-muted">Khoảng thời gian</p>
            <FilterNav label="Khoảng thời gian thông báo" items={windowItems} />
          </div>

          <search role="search" aria-label="Tìm kiếm thông báo" className="block border-t border-border pt-3">
            <form
              key={`${filters.status}:${filters.topic}:${filters.window}:${filters.q}`}
              method="GET"
              action="/quan-ly/thong-bao"
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              {filters.status === "unread" && <input type="hidden" name="status" value="unread" />}
              {filters.topic !== "all" && <input type="hidden" name="topic" value={filters.topic} />}
              {filters.window !== "all" && <input type="hidden" name="window" value={filters.window} />}

              <NoticeSearchInput
                initialQuery={filters.q}
                clearQueryHref={noticesWorkbenchHref({
                  status: filters.status,
                  topic: filters.topic,
                  window: filters.window,
                  q: "",
                  page: 1,
                })}
                maxLength={NOTICE_MAX_QUERY_LENGTH}
              />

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
          </search>
        </div>
      </details>
    </div>
  )
}
