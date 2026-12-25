import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, CloseIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_MATCHES_MAX_QUERY_LENGTH,
  ADMIN_MATCHES_SORT_LABELS,
  ADMIN_MATCHES_SORTS,
  ADMIN_MATCHES_STATUS_FILTER_LABELS,
  ADMIN_MATCHES_STATUS_FILTERS,
  adminMatchesHref,
  countActiveAdminMatchesFilters,
  hasActiveAdminMatchesFilters,
  MIN_SPONSOR_MATCH_CAP_VND,
  SPONSOR_LOGO_URL_MAX,
  SPONSOR_NAME_MAX,
  SPONSOR_NAME_MIN,
  SPONSOR_TAGLINE_MAX,
  SPONSOR_WEBSITE_URL_MAX,
  type AdminMatchesFilters,
  type AdminMatchesStatusFilter,
  type AdminMatchesSummary,
  type AdminMatchesWorkbenchData,
  type AdminSponsorMatchWorkbenchItem,
} from "@/lib/admin-matches-workbench"
import { STATUS_LABELS } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"

import { AdminSection, ItemList } from "../_components/ui"
import { upsertSponsorMatch } from "./actions"
import { SponsorMatchCard } from "./SponsorMatchCard"

const COUNT = new Intl.NumberFormat("vi-VN")

function statusFilterCount(summary: AdminMatchesSummary, status: AdminMatchesStatusFilter): number {
  switch (status) {
    case "all":
      return summary.totalCount
    case "active":
      return summary.activeCount
    case "closed_pending_transfer":
      return summary.pendingTransferCount
    case "paused":
      return summary.pausedCount
    case "draft":
      return summary.draftCount
    case "fulfilled":
      return summary.fulfilledCount + summary.unreconciledFulfilledCount
    case "cancelled":
      return summary.cancelledCount
  }
}

function statusFilterLabel(summary: AdminMatchesSummary, status: AdminMatchesStatusFilter): string {
  const base = ADMIN_MATCHES_STATUS_FILTER_LABELS[status]
  if (status === "fulfilled" && summary.unreconciledFulfilledCount > 0) {
    return `${base} (${COUNT.format(summary.fulfilledCount)} + ${COUNT.format(summary.unreconciledFulfilledCount)} chờ đối soát)`
  }
  return `${base} (${COUNT.format(statusFilterCount(summary, status))})`
}

function todayVietnamDate(): string {
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000)
  return vnNow.toISOString().slice(0, 10)
}

/**
 * Admin Corporate Sponsor Matching & Bank Statement Reconciliation Workbench
 * body (`/admin/matches`, DOS/Give#491).
 */
export function AdminMatchesWorkbench({
  workbench,
  filteredItems,
  filters,
}: {
  workbench: AdminMatchesWorkbenchData
  filteredItems: readonly AdminSponsorMatchWorkbenchItem[]
  filters: AdminMatchesFilters
}) {
  const { summary, campaignOptions } = workbench
  const hasFilters = hasActiveAdminMatchesFilters(filters)
  const activeFilterCount = countActiveAdminMatchesFilters(filters)
  const resetHref = adminMatchesHref()
  const formKey = [filters.status, filters.q, filters.sort].join("\0")
  const defaultStartDate = todayVietnamDate()

  return (
    <div className="space-y-12">
      <section aria-label="Tổng quan tài trợ đối ứng 1:1" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đợt đang đối ứng &amp; hạn mức mở</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.activeCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              Tổng hạn mức mở: {formatVnd(summary.openCommittedCapVnd)}
              {summary.exhaustedActiveCount > 0 ? ` · ${COUNT.format(summary.exhaustedActiveCount)} đã chạm trần` : ""}
              {summary.draftCount > 0 ? ` · ${COUNT.format(summary.draftCount)} nháp` : ""}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Cam kết 1:1 tích lũy (đang mở)</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{formatVnd(summary.openAccruedCommitmentVnd)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.pausedCount)} tạm dừng · {COUNT.format(summary.openCount)} tổng đợt đang mở
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Chờ đối soát chuyển khoản</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.pendingTransferCount)}</dd>
            <p className="mt-2 text-sm text-muted">
              {summary.pendingTransferCount > 0
                ? "Cần đối chiếu sao kê ngân hàng để hoàn tất"
                : "Không có đợt chờ chuyển khoản"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đã đối soát sao kê</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.fulfilledCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              Thực nhận xác minh: {formatVnd(summary.totalVerifiedVnd)}
              {summary.unreconciledFulfilledCount > 0
                ? ` · ${COUNT.format(summary.unreconciledFulfilledCount)} chờ đối soát`
                : ""}
            </p>
          </div>
        </dl>
      </section>

      <div className="print:hidden">
        <AdminSection id="create-match" title="Tạo đợt tài trợ đối ứng 1:1 mới">
          <div className="flex max-w-[68ch] items-start gap-2 text-sm text-muted">
            <p className="min-w-0 flex-1">
              Mở biểu mẫu để cấu hình đợt tài trợ mới cho chiến dịch từ thiện chưa có đợt đang mở.
            </p>
            <InfoTip
              id="admin-matches-create-info"
              label="Quy tắc tạo đợt tài trợ đối ứng và kiểm tra bốn mắt"
              className="mt-0.5 shrink-0"
            >
              Mỗi chiến dịch từ thiện chỉ có tối đa một đợt tài trợ đối ứng đang mở tại một thời điểm. Không tự cấu hình
              cho chiến dịch do chính bạn tổ chức.
            </InfoTip>
          </div>

          <details
            className="group/create-match rounded-md border border-border bg-surface/50 p-4 sm:p-6"
            data-match-action="create"
          >
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
              <ChevronDownIcon
                width={20}
                height={20}
                className="shrink-0 -rotate-90 transition-transform duration-150 group-open/create-match:rotate-0 motion-reduce:transition-none"
              />
              <span>Mở biểu mẫu tạo đợt tài trợ đối ứng 1:1</span>
            </summary>

            <ActionForm
              action={upsertSponsorMatch}
              resetOnSuccess
              className="mt-4 space-y-6 border-t border-border pt-4"
            >
              <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                <Field htmlFor="create-campaign-id" label="Chiến dịch từ thiện (Give)">
                  <select id="create-campaign-id" name="campaign_id" className="field" required defaultValue="">
                    <option value="">-- Chọn chiến dịch từ thiện --</option>
                    {campaignOptions.map((c) => {
                      const notes: string[] = [STATUS_LABELS[c.status]]
                      if (c.hasOpenMatch) notes.push("đang có đợt mở")
                      if (c.isSelfOwned) notes.push("chiến dịch của bạn — cần nhân sự khác tạo")
                      return (
                        <option key={c.id} value={c.id} disabled={c.hasOpenMatch || c.isSelfOwned}>
                          {c.title} ({notes.join(" · ")})
                        </option>
                      )
                    })}
                  </select>
                </Field>

                <Field htmlFor="create-sponsor-name" label="Tên nhà tài trợ">
                  <input
                    id="create-sponsor-name"
                    name="sponsor_name"
                    className="field"
                    required
                    minLength={SPONSOR_NAME_MIN}
                    maxLength={SPONSOR_NAME_MAX}
                    placeholder="Ví dụ: Công ty Cổ phần Ánh Dương"
                  />
                </Field>

                <Field htmlFor="create-sponsor-tagline" label="Khẩu hiệu / thông điệp (không bắt buộc)">
                  <input
                    id="create-sponsor-tagline"
                    name="sponsor_tagline"
                    className="field"
                    maxLength={SPONSOR_TAGLINE_MAX}
                    placeholder="Ví dụ: Nhân đôi mỗi đóng góp cho trẻ em vùng cao"
                  />
                </Field>

                <Field htmlFor="create-match-cap" label="Hạn mức cam kết 1:1 (VND, tối thiểu 100.000 ₫)">
                  <input
                    id="create-match-cap"
                    name="match_cap_vnd"
                    className="field tabular-nums"
                    required
                    placeholder={formatVnd(MIN_SPONSOR_MATCH_CAP_VND).replace(/\s*₫$/, "")}
                  />
                </Field>

                <Field htmlFor="create-sponsor-website" label="Website nhà tài trợ (https://, không bắt buộc)">
                  <input
                    id="create-sponsor-website"
                    name="sponsor_website_url"
                    type="url"
                    className="field"
                    maxLength={SPONSOR_WEBSITE_URL_MAX}
                    placeholder="https://example.vn"
                  />
                </Field>

                <Field htmlFor="create-sponsor-logo" label="URL logo nhà tài trợ (https://, không bắt buộc)">
                  <input
                    id="create-sponsor-logo"
                    name="sponsor_logo_url"
                    type="url"
                    className="field"
                    maxLength={SPONSOR_LOGO_URL_MAX}
                    placeholder="https://example.vn/logo.png"
                  />
                </Field>

                <Field htmlFor="create-starts-at" label="Ngày bắt đầu (giờ Việt Nam)">
                  <input
                    id="create-starts-at"
                    name="starts_at"
                    type="date"
                    className="field"
                    required
                    defaultValue={defaultStartDate}
                  />
                </Field>

                <Field htmlFor="create-ends-at" label="Ngày kết thúc (giờ Việt Nam, không bắt buộc)">
                  <input id="create-ends-at" name="ends_at" type="date" className="field" />
                </Field>

                <Field htmlFor="create-status" label="Trạng thái ban đầu">
                  <select id="create-status" name="status" className="field" defaultValue="active">
                    <option value="active">Đang đối ứng (kích hoạt ngay)</option>
                    <option value="draft">Bản nháp (chưa hiển thị công khai)</option>
                  </select>
                </Field>
              </div>

              <SubmitButton>Tạo đợt tài trợ đối ứng 1:1</SubmitButton>
            </ActionForm>
          </details>
        </AdminSection>
      </div>

      <section aria-label="Bộ lọc và tìm kiếm đợt tài trợ đối ứng" className="min-w-0 space-y-6 print:hidden">
        <div
          role="group"
          aria-label="Lọc nhanh theo trạng thái tài trợ đối ứng"
          className="flex flex-wrap items-center gap-2"
        >
          {ADMIN_MATCHES_STATUS_FILTERS.map((statusKey) => {
            const active = statusKey === "all" ? !hasFilters : filters.status === statusKey
            const href =
              statusKey === "all"
                ? resetHref
                : adminMatchesHref({
                    status: filters.status === statusKey ? "all" : statusKey,
                    q: filters.q,
                    sort: filters.sort,
                  })
            return (
              <TagLink key={statusKey} href={href} current={active}>
                {statusFilterLabel(summary, statusKey)}
              </TagLink>
            )
          })}
        </div>

        <details
          className="group/filters rounded-md border border-border bg-surface p-4 sm:p-6"
          data-matches-filters
          open={filters.q !== "" || filters.sort !== "priority" ? true : undefined}
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/filters:rotate-0 motion-reduce:transition-none"
            />
            <span>Tìm kiếm &amp; sắp xếp</span>
          </summary>

          <form
            key={formKey}
            method="get"
            action="/admin/matches"
            className="mt-4 space-y-6 border-t border-border pt-4"
          >
            {filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}

            <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
              <Field htmlFor="matches-search" label="Tìm kiếm">
                <input
                  id="matches-search"
                  type="search"
                  name="q"
                  className="field"
                  defaultValue={filters.q}
                  maxLength={ADMIN_MATCHES_MAX_QUERY_LENGTH}
                  placeholder="Nhà tài trợ, tên chiến dịch, slug chiến dịch, ghi chú đối soát…"
                />
              </Field>

              <Field htmlFor="matches-sort" label="Sắp xếp">
                <select id="matches-sort" name="sort" className="field" defaultValue={filters.sort}>
                  {ADMIN_MATCHES_SORTS.map((sortOption) => (
                    <option key={sortOption} value={sortOption}>
                      {ADMIN_MATCHES_SORT_LABELS[sortOption]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
                Áp dụng bộ lọc
              </button>
              {hasFilters && (
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              )}
            </div>
          </form>
        </details>

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.status !== "all" && (
              <TagLink
                href={adminMatchesHref({ status: "all", q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc trạng thái ${ADMIN_MATCHES_STATUS_FILTER_LABELS[filters.status]}`}
              >
                <span>Trạng thái: {ADMIN_MATCHES_STATUS_FILTER_LABELS[filters.status]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q !== "" && (
              <TagLink
                href={adminMatchesHref({ status: filters.status, q: "", sort: filters.sort })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Tìm: “{filters.q}”</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.sort !== "priority" && (
              <TagLink
                href={adminMatchesHref({ status: filters.status, q: filters.q, sort: "priority" })}
                aria-label={`Bỏ sắp xếp ${ADMIN_MATCHES_SORT_LABELS[filters.sort]}`}
              >
                <span>Sắp xếp: {ADMIN_MATCHES_SORT_LABELS[filters.sort]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            <Link href={resetHref} className="inline-flex min-h-11 items-center link">
              Xóa bộ lọc
            </Link>
          </div>
        )}
      </section>

      <AdminSection
        id="matches-list"
        title="Danh sách đợt tài trợ đối ứng"
        count={
          hasFilters
            ? `${COUNT.format(filteredItems.length)} / ${COUNT.format(summary.totalCount)}`
            : summary.totalCount
        }
      >
        {filteredItems.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="Không có đợt tài trợ đối ứng nào khớp bộ lọc hiện tại."
              action={
                <ButtonLink href={resetHref} variant="secondary" size="sm" className="print:hidden">
                  Xóa bộ lọc
                </ButtonLink>
              }
            >
              Thử đổi trạng thái hoặc từ khóa tìm kiếm để xem các đợt tài trợ khác.
            </EmptyState>
          ) : (
            <EmptyState title="Chưa có đợt tài trợ đối ứng nào.">
              Tạo đợt tài trợ đối ứng 1:1 ở biểu mẫu phía trên để bắt đầu theo dõi cam kết và đối soát sao kê ngân hàng.
            </EmptyState>
          )
        ) : (
          <ItemList>
            {filteredItems.map((item) => (
              <SponsorMatchCard key={item.match.id} item={item} />
            ))}
          </ItemList>
        )}
      </AdminSection>
    </div>
  )
}
