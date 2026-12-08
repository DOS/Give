import type { Metadata } from "next"
import { Suspense } from "react"

import { ContactText } from "@/components/ContactText"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { PageHeader } from "@/components/ui/PageHeader"
import { SkeletonList } from "@/components/ui/Skeleton"
import { FilterNav, TabNav } from "@/components/ui/Tabs"
import { requireSession, type Session } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import {
  countFilteredUnreadNotices,
  hasActiveNoticeFilters,
  latestUnreadNoticeAt,
  listFilteredNotices,
  NOTICE_STATUS_FILTERS,
  NOTICE_STATUS_LABELS,
  NOTICE_TOPIC_FILTERS,
  NOTICE_TOPIC_LABELS,
  noticesHref,
  noticeTopicOfKind,
  parseNoticeFilters,
  type NoticeFilters,
} from "@/lib/notice-filters"
import { countUnreadNotices, describeNotice, stoppedNoticeCampaigns } from "@/lib/notices"
import { dbAs } from "@/lib/supabase"

import { MePage } from "../_components/MePage"

import { markAllNoticesRead, markNoticeRead } from "./actions"

export const metadata: Metadata = { title: "Thông báo", robots: { index: false } }

export default async function MyNoticesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseNoticeFilters(searchParams ? await searchParams : {})
  const session = await requireSession(noticesHref(filters))

  return (
    <MePage section="notices">
      <Suspense
        fallback={
          <>
            <PageHeader title="Thông báo" />
            <SkeletonList label="Đang tải thông báo…" />
          </>
        }
      >
        <NoticeList session={session} filters={filters} />
      </Suspense>
    </MePage>
  )
}

/** The signed-in user's notices, read with their own token under RLS. */
async function NoticeList({ session, filters }: { session: Session; filters: NoticeFilters }) {
  const db = dbAs(session.accessToken)
  // The unread count covers every notice, like the header badge, not only
  // the current page: "mark all" must stay reachable while any is unread.
  // When status === "unread", listFilteredNotices already computes the exact
  // unread count for the active topic in pageResult.total, avoiding redundant
  // count queries and count/total drift.
  const [pageResult, totalUnreadCount, topicUnreadCount] = await Promise.all([
    listFilteredNotices(db, session.user.id, filters),
    filters.status === "unread" && filters.topic === "all"
      ? Promise.resolve<number | null>(null)
      : countUnreadNotices(db, session.user.id),
    filters.status === "unread" || filters.topic === "all"
      ? Promise.resolve<number | null>(null)
      : countFilteredUnreadNotices(db, session.user.id, filters.topic),
  ])

  const { notices, total, page, totalPages } = pageResult
  // Count returns 0 on an error; never show fewer than the visible page holds.
  const visibleUnread = notices.filter((n) => !n.read_at).length
  const scopeUnread =
    filters.status === "unread"
      ? Math.max(total, visibleUnread)
      : Math.max(topicUnreadCount ?? totalUnreadCount ?? 0, visibleUnread)
  const totalUnread = Math.max(totalUnreadCount ?? scopeUnread, scopeUnread)

  // Preserve stoppedNoticeCampaigns fail-closed invariant across all filtered/paginated views:
  // any database error here must propagate rather than rendering stale payment CTAs.
  // On page 2+, hide the bulk action if the exact scope watermark cannot be read rather
  // than falling back to an older page-2 timestamp that would under-mark page 1.
  const [stoppedCampaigns, markReadBefore] = await Promise.all([
    stoppedNoticeCampaigns(db, notices),
    scopeUnread === 0 || notices.length === 0
      ? Promise.resolve<string | null>(null)
      : page === 1
        ? Promise.resolve(notices[0].created_at)
        : latestUnreadNoticeAt(db, session.user.id, filters.topic),
  ])

  const activeFilters = hasActiveNoticeFilters(filters)
  const topicLabel = NOTICE_TOPIC_LABELS[filters.topic]

  const statusItems = NOTICE_STATUS_FILTERS.map((status) => ({
    href: noticesHref({ status, topic: filters.topic, page: 1 }),
    label: NOTICE_STATUS_LABELS[status],
    current: filters.status === status,
    count: status === "unread" && scopeUnread > 0 ? scopeUnread : undefined,
  }))

  const topicItems = NOTICE_TOPIC_FILTERS.map((topic) => ({
    href: noticesHref({ status: filters.status, topic, page: 1 }),
    label: NOTICE_TOPIC_LABELS[topic],
    current: filters.topic === topic,
  }))

  const headerSummary =
    filters.topic === "all"
      ? totalUnread > 0
        ? `Bạn có ${totalUnread} thông báo chưa đọc.`
        : "Bạn đã đọc hết thông báo."
      : scopeUnread > 0
        ? `Bạn có ${scopeUnread} thông báo chưa đọc trong mục ${topicLabel}.`
        : totalUnread > 0
          ? `Không còn thông báo chưa đọc trong mục ${topicLabel} (tổng ${totalUnread} chưa đọc ở tất cả các mục).`
          : `Bạn đã đọc hết thông báo trong mục ${topicLabel}.`

  return (
    <>
      <PageHeader
        title="Thông báo"
        actions={
          scopeUnread > 0 &&
          markReadBefore !== null && (
            <ActionForm action={markAllNoticesRead}>
              {/* Exact DB timestamp captured at render: any notice arriving later stays unread. */}
              <input type="hidden" name="before" value={markReadBefore} />
              {filters.topic !== "all" && <input type="hidden" name="topic" value={filters.topic} />}
              <SubmitButton className={buttonClass({ variant: "secondary" })}>
                {filters.topic === "all" ? "Đánh dấu tất cả đã đọc" : "Đánh dấu mục này đã đọc"}
              </SubmitButton>
            </ActionForm>
          )
        }
      >
        {headerSummary}
        {totalPages > 1 && ` Đang xem trang ${page}/${totalPages} (${total} thông báo).`}
      </PageHeader>

      <section aria-label="Hộp thư thông báo" className="min-w-0 space-y-6">
        <div className="min-w-0 space-y-3">
          <TabNav label="Trạng thái thông báo" items={statusItems} />
          <FilterNav label="Chủ đề thông báo" items={topicItems} />
        </div>

        {notices.length === 0 ? (
          activeFilters ? (
            <EmptyState
              level={2}
              title={
                filters.topic !== "all"
                  ? filters.status === "unread"
                    ? `Không có thông báo chưa đọc trong mục ${topicLabel}.`
                    : `Chưa có thông báo nào trong mục ${topicLabel}.`
                  : "Không có thông báo chưa đọc."
              }
              action={
                <ButtonLink href="/me/notices" variant="secondary">
                  Xem tất cả thông báo
                </ButtonLink>
              }
            >
              {filters.topic !== "all"
                ? "Chọn chủ đề khác hoặc xem tất cả thông báo để không bỏ lỡ cập nhật quan trọng."
                : "Bạn đã đọc hết các thông báo hiện có. Chuyển sang “Tất cả” để xem lại lịch sử thông báo."}
            </EmptyState>
          ) : (
            <EmptyState level={2} title="Chưa có thông báo nào.">
              Give báo cho bạn ở đây khi tiền ủng hộ về, khi chiến dịch được duyệt và khi có việc cần bạn làm.
            </EmptyState>
          )
        ) : (
          <>
            <ul aria-label="Danh sách thông báo" className="divide-y divide-border overflow-hidden card">
              {notices.map((notice) => {
                const view = describeNotice(notice, {
                  paymentRequestsStopped: notice.campaign_id !== null && stoppedCampaigns.has(notice.campaign_id),
                })
                const noticeTopic = NOTICE_TOPIC_LABELS[noticeTopicOfKind(notice.kind)]
                return (
                  <li
                    key={notice.id}
                    className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:gap-6 sm:p-6 ${
                      notice.read_at ? "" : "bg-primary-soft"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {!notice.read_at && <Badge tone="brand">Mới</Badge>}
                        <h2 className="min-w-0 text-h3 break-words">{view.title}</h2>
                      </div>
                      <p className="mt-1 max-w-[68ch] break-words whitespace-pre-line text-fg">
                        <ContactText text={view.body} />
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        {formatDateTime(notice.created_at)} · {noticeTopic}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
                      {view.href && view.linkLabel && (
                        <ButtonLink href={view.href} variant="secondary">
                          {view.linkLabel}
                        </ButtonLink>
                      )}
                      {!notice.read_at && (
                        <ActionForm action={markNoticeRead.bind(null, notice.id)}>
                          <SubmitButton className={buttonClass({ variant: "ghost" })}>Đã đọc</SubmitButton>
                        </ActionForm>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>

            {totalPages > 1 && (
              <nav aria-label="Phân trang thông báo" className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted tabular-nums">{`Trang ${page} / ${totalPages} (${total} thông báo)`}</p>
                <div className="flex flex-wrap gap-2">
                  {page > 1 && (
                    <ButtonLink
                      href={noticesHref({ status: filters.status, topic: filters.topic, page: page - 1 })}
                      variant="secondary"
                    >
                      Trang trước
                    </ButtonLink>
                  )}
                  {page < totalPages && (
                    <ButtonLink
                      href={noticesHref({ status: filters.status, topic: filters.topic, page: page + 1 })}
                      variant="secondary"
                    >
                      Trang sau
                    </ButtonLink>
                  )}
                </div>
              </nav>
            )}
          </>
        )}
      </section>
    </>
  )
}
