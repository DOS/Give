import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { ContactText } from "@/components/ContactText"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { DownloadIcon } from "@/components/ui/icons"
import { PageHeader } from "@/components/ui/PageHeader"
import { SkeletonList } from "@/components/ui/Skeleton"
import { requireSession, type Session } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { NOTICE_TOPIC_LABELS } from "@/lib/notice-filters"
import {
  hasActiveNoticeWorkbenchFilters,
  loadNoticeWorkbenchPage,
  NOTICE_SEARCH_SCAN_CAP,
  NOTICE_WINDOW_LABELS,
  noticesExportFilename,
  noticesExportHref,
  noticesWorkbenchHref,
  parseNoticeWorkbenchFilters,
  type NoticeWorkbenchFilters,
  type NoticeWorkbenchPageData,
} from "@/lib/notices-workbench"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"

import { markAllNoticesRead, markNoticeRead } from "./actions"
import { NoticeDigestStrip } from "./NoticeDigestStrip"
import { NoticeFilterBar } from "./NoticeFilterBar"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Thông báo",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Supporter Notification Command Center & Action Digest 2.0
 * (`/quan-ly/thong-bao`, DOS/Give#469).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Sanitizes allowlisted query params before passing `returnPath` to `requireSession`
 *   and redirects rejected/expired JWTs (`isSessionRejected`) to `/auth/login?return_path=...`.
 * - Preserves `stoppedNoticeCampaigns` fail-closed error propagation across all views.
 * - Preserves exact `markAllNoticesRead` DB timestamp watermark (`before`) and `topic`
 *   scope so keyword/window filters never corrupt bulk mark-read behavior.
 */
export default async function MyNoticesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseNoticeWorkbenchFilters(searchParams ? await searchParams : {})
  const returnPath = noticesWorkbenchHref(filters)
  const session = await requireSession(returnPath)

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
        <NoticeCommandCenter session={session} filters={filters} returnPath={returnPath} />
      </Suspense>
    </MePage>
  )
}

/** The signed-in user's notification command center, read with their own token under RLS. */
async function NoticeCommandCenter({
  session,
  filters,
  returnPath,
}: {
  session: Session
  filters: NoticeWorkbenchFilters
  returnPath: string
}) {
  const db = dbAs(session.accessToken)
  let data: NoticeWorkbenchPageData
  try {
    data = await loadNoticeWorkbenchPage(db, session.user.id, filters)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const { items, total, page, totalPages, isSearchTruncated, digest, markReadBefore } = data
  const { totalUnread, scopeUnread, topicUnread } = digest

  const activeFilters = hasActiveNoticeWorkbenchFilters(filters)
  const topicLabel = NOTICE_TOPIC_LABELS[filters.topic]
  const windowLabel = NOTICE_WINDOW_LABELS[filters.window]
  const exportHref = noticesExportHref(filters)
  const exportFilename = noticesExportFilename(filters)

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

  const maskedQuery = filters.q ? maskPrintableCampaignQuery(filters.q).trim() : ""
  const emptyTitle = maskedQuery
    ? `Không tìm thấy thông báo khớp “${maskedQuery}”.`
    : filters.q
      ? "Không tìm thấy thông báo khớp từ khóa tìm kiếm."
      : filters.window !== "all"
        ? filters.topic !== "all"
          ? `Không có thông báo trong mục ${topicLabel} (${windowLabel.toLowerCase()}).`
          : `Không có thông báo trong ${windowLabel.toLowerCase()}.`
        : filters.topic !== "all"
          ? filters.status === "unread"
            ? `Không có thông báo chưa đọc trong mục ${topicLabel}.`
            : `Chưa có thông báo nào trong mục ${topicLabel}.`
          : filters.status === "unread"
            ? "Không có thông báo chưa đọc."
            : "Chưa có thông báo nào."

  return (
    <>
      <PageHeader
        title="Thông báo"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              <DownloadIcon aria-hidden />
              <span>{activeFilters ? "Tải CSV đang lọc" : "Tải CSV thông báo"}</span>
            </a>
            {scopeUnread > 0 && markReadBefore !== null && (
              <ActionForm action={markAllNoticesRead}>
                {/* Exact DB timestamp captured at render: any notice arriving later stays unread. */}
                <input type="hidden" name="before" value={markReadBefore} />
                {filters.topic !== "all" && <input type="hidden" name="topic" value={filters.topic} />}
                <SubmitButton className={buttonClass({ variant: "secondary", size: "sm" })}>
                  {filters.topic === "all" ? "Đánh dấu tất cả đã đọc" : "Đánh dấu mục này đã đọc"}
                </SubmitButton>
              </ActionForm>
            )}
          </div>
        }
      >
        {headerSummary}
        {totalPages > 1 && ` Đang xem trang ${page}/${totalPages} (${total} thông báo).`}
      </PageHeader>

      <section aria-label="Hộp thư thông báo" className="min-w-0 space-y-4 sm:space-y-6">
        <NoticeDigestStrip digest={digest} filters={filters} />

        <NoticeFilterBar filters={filters} scopeUnread={scopeUnread} topicUnread={topicUnread} />

        {isSearchTruncated && (
          <Callout tone="warning" title="Phạm vi tìm kiếm đang được giới hạn">
            <p className="tabular-nums">
              Tìm kiếm theo từ khóa đang rà soát {COUNT.format(NOTICE_SEARCH_SCAN_CAP)} thông báo mới nhất trong bộ lọc
              hiện tại. Hãy thu hẹp theo chủ đề hoặc khoảng thời gian nếu cần tìm các thông báo cũ hơn.
            </p>
          </Callout>
        )}

        {items.length === 0 ? (
          activeFilters ? (
            <EmptyState
              level={2}
              title={emptyTitle}
              action={
                <ButtonLink href="/quan-ly/thong-bao" variant="secondary">
                  Xem tất cả thông báo
                </ButtonLink>
              }
            >
              {filters.q || filters.window !== "all"
                ? "Thử từ khóa khác, mở rộng khoảng thời gian hoặc xóa bộ lọc để xem toàn bộ thông báo."
                : filters.topic !== "all"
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
              {items.map(({ notice, view, topicLabel: itemTopicLabel, isUrgent, urgentLabel }) => (
                <li
                  key={notice.id}
                  className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:gap-6 sm:p-6 ${
                    notice.read_at ? "" : "bg-primary-soft"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {!notice.read_at && <Badge tone="brand">Mới</Badge>}
                      {isUrgent && urgentLabel && (
                        <Badge tone="warning" wrap>
                          {urgentLabel}
                        </Badge>
                      )}
                      <h2 className="min-w-0 text-h3 break-words">{view.title}</h2>
                    </div>
                    <p className="mt-1 max-w-[68ch] break-words whitespace-pre-line text-fg">
                      <ContactText text={view.body} />
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {formatDateTime(notice.created_at)} · {itemTopicLabel}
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
              ))}
            </ul>

            {totalPages > 1 && (
              <nav aria-label="Phân trang thông báo" className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted tabular-nums">{`Trang ${page} / ${totalPages} (${total} thông báo)`}</p>
                <div className="flex flex-wrap gap-2">
                  {page > 1 && (
                    <ButtonLink
                      href={noticesWorkbenchHref({
                        status: filters.status,
                        topic: filters.topic,
                        window: filters.window,
                        q: filters.q,
                        page: page - 1,
                      })}
                      variant="secondary"
                    >
                      Trang trước
                    </ButtonLink>
                  )}
                  {page < totalPages && (
                    <ButtonLink
                      href={noticesWorkbenchHref({
                        status: filters.status,
                        topic: filters.topic,
                        window: filters.window,
                        q: filters.q,
                        page: page + 1,
                      })}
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
