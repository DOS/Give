import Link from "next/link"

import { CampaignUpdatePermalinkButton } from "@/components/campaign/CampaignUpdatePermalinkButton"
import { Markdown } from "@/components/Markdown"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink, buttonClass } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ClockIcon, LockIcon } from "@/components/ui/icons"
import { FilterNav, type TabItem } from "@/components/ui/Tabs"
import { campaignUpdateAnchor, type CampaignType } from "@/lib/campaigns"
import {
  campaignUpdateHubPermalinkPath,
  campaignUpdatesHref,
  type HubUpdateCounts,
  type UpdatesHubFilters,
  type UpdatesPageSlice,
  VISIBILITY_FILTER_LABELS,
} from "@/lib/campaign-updates-hub"
import { formatDate } from "@/lib/format"

const COUNT = new Intl.NumberFormat("vi-VN")

export interface CampaignUpdatesTimelineProps {
  slug: string
  campaignType: CampaignType
  origin?: string
  filters: UpdatesHubFilters
  counts: HubUpdateCounts
  updatesPage: UpdatesPageSlice
  signedIn: boolean
  loginPath: string
  supportPath: string | null
  campaignPath: string
}

/**
 * Chronological Campaign Updates Timeline for `/chien-dich/[slug]/cap-nhat` (DOS/Give#457).
 *
 * Security & UX invariants:
 * - Strictly respects `list_campaign_updates_for_viewer` redaction: locked
 *   supporter-only updates render a clean locked teaser with sign-in / support
 *   CTAs and NEVER expose private body text.
 * - Allowlisted `?visibility=all|public|supporters` filter bar where "Tất cả"
 *   resets cleanly to `/chien-dich/[slug]/cap-nhat`.
 * - Deterministic pagination with explicit `isOutOfRange` state and hidden
 *   `<nav>` when empty or out-of-range.
 */
export function CampaignUpdatesTimeline({
  slug,
  campaignType,
  origin,
  filters,
  counts,
  updatesPage,
  signedIn,
  loginPath,
  supportPath,
  campaignPath,
}: CampaignUpdatesTimelineProps) {
  const isBack = campaignType === "back"
  const resetHref = campaignUpdatesHref(slug)

  const filterItems: TabItem[] = [
    {
      href: resetHref,
      label: VISIBILITY_FILTER_LABELS.all,
      current: filters.visibility === "all",
      count: counts.totalAll,
    },
    {
      href: campaignUpdatesHref(slug, { visibility: "public" }),
      label: VISIBILITY_FILTER_LABELS.public,
      current: filters.visibility === "public",
      count: counts.totalPublic,
    },
    {
      href: campaignUpdatesHref(slug, { visibility: "supporters" }),
      label: VISIBILITY_FILTER_LABELS.supporters,
      current: filters.visibility === "supporters",
      count: counts.totalSupporters,
    },
  ]

  return (
    <section
      id="nhat-ky-cap-nhat"
      aria-labelledby="updates-timeline-heading"
      className="space-y-3 sm:space-y-4"
      data-updates-timeline
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 id="updates-timeline-heading" className="text-h3 sm:text-h2">
            Nhật ký cập nhật tiến độ
          </h2>
          <Badge tone="neutral" className="tabular-nums">
            {COUNT.format(counts.totalAll)} bài viết
          </Badge>
        </div>

        {updatesPage.rows.length > 0 && (
          <p className="text-sm text-muted tabular-nums" data-updates-range>
            Hiển thị {COUNT.format(updatesPage.rangeStart)}–{COUNT.format(updatesPage.rangeEnd)} /{" "}
            {COUNT.format(updatesPage.total)} cập nhật
          </p>
        )}
      </div>

      <FilterNav label="Lọc cập nhật theo phạm vi hiển thị" items={filterItems} />

      {counts.totalAll === 0 ? (
        <div className="card" data-updates-empty>
          <EmptyState
            icon={<ClockIcon width={40} height={40} />}
            title="Chưa có cập nhật tiến độ nào"
            action={
              <ButtonLink href={campaignPath} variant="secondary">
                Quay lại trang chiến dịch
              </ButtonLink>
            }
          >
            Người tổ chức chưa đăng bản cập nhật công khai nào cho chiến dịch này.
          </EmptyState>
        </div>
      ) : updatesPage.isOutOfRange ? (
        <div className="card" data-updates-out-of-range>
          <EmptyState
            icon={<ClockIcon width={40} height={40} />}
            title={`Trang ${COUNT.format(updatesPage.page)} không có cập nhật nào`}
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <ButtonLink
                  href={campaignUpdatesHref(slug, {
                    visibility: filters.visibility,
                    page: updatesPage.totalPages,
                  })}
                  variant="secondary"
                >
                  Về trang {COUNT.format(updatesPage.totalPages)}
                </ButtonLink>
                <ButtonLink href={resetHref} variant="secondary">
                  Xem tất cả cập nhật
                </ButtonLink>
              </div>
            }
          >
            Danh sách hiện có {COUNT.format(updatesPage.totalPages)} trang ({COUNT.format(updatesPage.total)} cập nhật).
          </EmptyState>
        </div>
      ) : updatesPage.rows.length === 0 ? (
        <div className="card" data-updates-filtered-empty>
          <EmptyState
            icon={<ClockIcon width={40} height={40} />}
            title="Không có cập nhật nào trong mục này"
            action={
              <ButtonLink href={resetHref} variant="secondary">
                Xem tất cả cập nhật
              </ButtonLink>
            }
          >
            Thử chuyển về mục “Tất cả” để xem toàn bộ nhật ký cập nhật của chiến dịch.
          </EmptyState>
        </div>
      ) : (
        <>
          <ol className="relative space-y-4 sm:border-l-2 sm:border-border sm:pl-6">
            {updatesPage.rows.map((update) => {
              const anchor = campaignUpdateAnchor(update.id)
              const permalinkPath = campaignUpdateHubPermalinkPath(slug, update.id)
              const isSupportersOnly = update.visibility === "backers"

              return (
                <li
                  key={update.id}
                  id={anchor}
                  data-update-item={update.id}
                  data-update-visibility={update.visibility}
                  data-update-locked={update.locked ? "true" : "false"}
                  className="relative scroll-mt-24 card p-4 transition-colors duration-150 target:border-primary target:ring-2 target:ring-primary/20 motion-reduce:transition-none sm:p-6"
                >
                  <span
                    aria-hidden
                    className="hidden sm:absolute sm:top-7 sm:-left-[31px] sm:inline-flex sm:size-3 sm:rounded sm:border-2 sm:border-bg sm:bg-primary"
                  />

                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2 sm:gap-x-4 sm:gap-y-3">
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <a
                          href={`#${anchor}`}
                          className="inline-flex min-h-11 items-center text-sm text-muted tabular-nums hover:text-fg hover:underline"
                          aria-label={`Liên kết cố định tới cập nhật ${update.title}`}
                        >
                          {formatDate(update.published_at)}
                        </a>
                        {isSupportersOnly ? (
                          <Badge tone="brand" wrap icon={<LockIcon width={14} height={14} />}>
                            {update.locked ? "Chỉ dành cho người ủng hộ" : "Dành cho người ủng hộ"}
                          </Badge>
                        ) : (
                          <Badge tone="neutral" wrap>
                            Công khai
                          </Badge>
                        )}
                      </div>
                      <h3 className="mt-1 text-h3 break-words text-fg">{update.title}</h3>
                    </div>

                    <CampaignUpdatePermalinkButton path={permalinkPath} origin={origin} title={update.title} />
                  </div>

                  {update.locked ? (
                    <div className="mt-4 rounded-md bg-surface p-4" data-update-locked-teaser={update.id}>
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 shrink-0 text-primary">
                          <LockIcon width={20} height={20} />
                        </span>
                        <div className="min-w-0 flex-1 space-y-3">
                          <p className="font-semibold text-fg">Nội dung dành riêng cho người ủng hộ</p>
                          <p className="text-sm text-fg">
                            {!signedIn
                              ? isBack
                                ? "Đăng nhập bằng tài khoản đã đồng hành cùng dự án này để đọc trọn vẹn cập nhật."
                                : "Đăng nhập bằng tài khoản đã ủng hộ chiến dịch này để đọc trọn vẹn cập nhật."
                              : supportPath
                                ? isBack
                                  ? "Cập nhật này chỉ hiển thị cho người có cam kết hợp lệ với dự án. Bạn có thể đồng hành cùng dự án để mở khóa."
                                  : "Cập nhật này chỉ hiển thị cho người đã có khoản ủng hộ được xác nhận cho chiến dịch. Hãy ủng hộ chiến dịch để mở khóa."
                                : isBack
                                  ? "Cập nhật này chỉ hiển thị cho người đã đồng hành cùng dự án, người tổ chức và nhóm vận hành."
                                  : "Cập nhật này chỉ hiển thị cho người đã ủng hộ chiến dịch, người tổ chức và nhóm vận hành."}
                          </p>
                          {(!signedIn || supportPath) && (
                            <div className="flex flex-wrap gap-3">
                              {!signedIn && (
                                <a
                                  href={loginPath}
                                  className={buttonClass({ variant: "secondary", className: "min-h-11" })}
                                >
                                  Đăng nhập để xem
                                </a>
                              )}
                              {supportPath && (
                                <Link
                                  href={supportPath}
                                  className={buttonClass({ variant: "secondary", className: "min-h-11" })}
                                >
                                  {signedIn
                                    ? isBack
                                      ? "Đồng hành để mở khóa"
                                      : "Ủng hộ để mở khóa"
                                    : isBack
                                      ? "Đồng hành dự án"
                                      : "Ủng hộ chiến dịch"}
                                </Link>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : update.body !== null ? (
                    <div className="mt-3" data-update-body={update.id}>
                      <Markdown>{update.body}</Markdown>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ol>

          {updatesPage.showPaginationNav && (
            <nav
              aria-label="Phân trang cập nhật"
              className="flex flex-wrap items-center justify-between gap-3 pt-2"
              data-updates-pagination
            >
              <div>
                {updatesPage.hasPrev && (
                  <Link
                    href={campaignUpdatesHref(slug, {
                      visibility: filters.visibility,
                      page: updatesPage.page - 1,
                    })}
                    className={buttonClass({ variant: "secondary", size: "sm" })}
                  >
                    ← Trang trước
                  </Link>
                )}
              </div>

              <p className="text-sm text-muted tabular-nums">
                Trang {COUNT.format(updatesPage.page)} / {COUNT.format(updatesPage.totalPages)}
              </p>

              <div>
                {updatesPage.hasNext && (
                  <Link
                    href={campaignUpdatesHref(slug, {
                      visibility: filters.visibility,
                      page: updatesPage.page + 1,
                    })}
                    className={buttonClass({ variant: "secondary", size: "sm" })}
                  >
                    Trang sau →
                  </Link>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  )
}
