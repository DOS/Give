import Link from "next/link"

import { StatusBadge } from "@/components/badges"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_REFUNDS_AGING_BADGE_LABELS,
  ADMIN_REFUNDS_AGING_BUCKETS,
  ADMIN_REFUNDS_AGING_FILTERS,
  ADMIN_REFUNDS_AGING_LABELS,
  ADMIN_REFUNDS_SORT_LABELS,
  ADMIN_REFUNDS_SORTS,
  ADMIN_REFUNDS_STATUS_FILTERS,
  ADMIN_REFUNDS_STATUS_LABELS,
  adminRefundsHref,
  countActiveAdminRefundsFilters,
  hasActiveAdminRefundsFilters,
  type AdminRefundCampaignItem,
  type AdminRefundsAgingBucket,
  type AdminRefundsFilters,
  type AdminRefundsSummary,
} from "@/lib/admin-refunds-workbench"
import { STATUS_LABELS } from "@/lib/campaigns"
import { formatDate, formatVnd } from "@/lib/format"

import { AdminSection, Fact, Facts, ItemCard, ItemList } from "../_components/ui"

const COUNT = new Intl.NumberFormat("vi-VN")

const AGING_BADGE_TONES: Readonly<Record<AdminRefundsAgingBucket, BadgeTone>> = {
  overdue_7d: "danger",
  warning_3d: "warning",
  fresh: "info",
}

/**
 * SLA quick-filter pills, multi-criteria filter/search/sort bar, active filter
 * chips, and unexplained-outgoing campaign queue for `/admin/refunds`
 * (DOS/Give#465).
 */
export function AdminRefundsWorkbench({
  items,
  summary,
  filters,
}: {
  items: readonly AdminRefundCampaignItem[]
  summary: AdminRefundsSummary
  filters: AdminRefundsFilters
}) {
  const hasFilters = hasActiveAdminRefundsFilters(filters)
  const activeFilterCount = countActiveAdminRefundsFilters(filters)
  const resetHref = adminRefundsHref()
  const formKey = [filters.aging, filters.status, filters.q, filters.sort].join("\0")

  return (
    <div className="min-w-0 space-y-10">
      <section aria-label="Bộ lọc chiến dịch chờ giải trình hoàn tiền" className="min-w-0 space-y-6 print:hidden">
        <div role="group" aria-label="Lọc nhanh theo mức chờ SLA" className="flex flex-wrap items-center gap-2">
          <TagLink href={resetHref} current={!hasFilters}>
            Tất cả ({COUNT.format(summary.affectedCampaignsCount)})
          </TagLink>
          {ADMIN_REFUNDS_AGING_BUCKETS.map((bucket) => {
            const active = filters.aging === bucket
            const href = adminRefundsHref({
              ...filters,
              aging: active ? "all" : bucket,
            })
            return (
              <TagLink key={bucket} href={href} current={active}>
                {ADMIN_REFUNDS_AGING_BADGE_LABELS[bucket]} ({COUNT.format(summary.agingCounts[bucket])})
              </TagLink>
            )
          })}
        </div>

        <form key={formKey} method="get" action="/admin/refunds" className="space-y-6 rounded-md bg-surface p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
            <Field htmlFor="refunds-q" label="Tìm chiến dịch">
              <input
                id="refunds-q"
                name="q"
                type="search"
                className="field"
                defaultValue={filters.q}
                placeholder="Tên chiến dịch hoặc mã UUID..."
              />
            </Field>

            <Field htmlFor="refunds-aging" label="Mức độ chờ (SLA)">
              <select id="refunds-aging" name="aging" className="field" defaultValue={filters.aging}>
                {ADMIN_REFUNDS_AGING_FILTERS.map((opt) => (
                  <option key={opt} value={opt}>
                    {ADMIN_REFUNDS_AGING_LABELS[opt]}
                  </option>
                ))}
              </select>
            </Field>

            <Field htmlFor="refunds-status" label="Trạng thái chiến dịch">
              <select id="refunds-status" name="status" className="field" defaultValue={filters.status}>
                {ADMIN_REFUNDS_STATUS_FILTERS.map((opt) => (
                  <option key={opt} value={opt}>
                    {ADMIN_REFUNDS_STATUS_LABELS[opt]}
                  </option>
                ))}
              </select>
            </Field>

            <Field htmlFor="refunds-sort" label="Sắp xếp">
              <select id="refunds-sort" name="sort" className="field" defaultValue={filters.sort}>
                {ADMIN_REFUNDS_SORTS.map((opt) => (
                  <option key={opt} value={opt}>
                    {ADMIN_REFUNDS_SORT_LABELS[opt]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
                Áp dụng bộ lọc
              </button>
              {(hasFilters || filters.sort !== "oldest") && (
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              )}
            </div>
            <p className="text-sm text-muted tabular-nums">
              {hasFilters
                ? `Đang hiện ${COUNT.format(items.length)} / ${COUNT.format(summary.affectedCampaignsCount)} chiến dịch khớp bộ lọc`
                : `${COUNT.format(items.length)} chiến dịch có khoản tiền ra chờ giải trình`}
            </p>
          </div>
        </form>

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.aging !== "all" && (
              <TagLink
                href={adminRefundsHref({ ...filters, aging: "all" })}
                aria-label={`Bỏ lọc mức chờ ${ADMIN_REFUNDS_AGING_LABELS[filters.aging]}`}
              >
                <span>Mức chờ: {ADMIN_REFUNDS_AGING_LABELS[filters.aging]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.status !== "all" && (
              <TagLink
                href={adminRefundsHref({ ...filters, status: "all" })}
                aria-label={`Bỏ lọc trạng thái ${ADMIN_REFUNDS_STATUS_LABELS[filters.status]}`}
              >
                <span>Trạng thái: {ADMIN_REFUNDS_STATUS_LABELS[filters.status]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q !== "" && (
              <TagLink href={adminRefundsHref({ ...filters, q: "" })} aria-label={`Bỏ lọc từ khóa ${filters.q}`}>
                <span>Từ khóa: &ldquo;{filters.q}&rdquo;</span>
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
        id="campaigns"
        title="Chiến dịch có khoản tiền ra chưa giải trình"
        count={
          hasFilters ? `${COUNT.format(items.length)} / ${COUNT.format(summary.affectedCampaignsCount)}` : items.length
        }
      >
        {items.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="Không có chiến dịch nào khớp bộ lọc."
              action={
                <ButtonLink href={resetHref} variant="secondary" size="sm" className="print:hidden">
                  Xóa bộ lọc
                </ButtonLink>
              }
            >
              Thử thay đổi mức chờ, trạng thái, từ khóa tìm kiếm hoặc nhấn Xóa bộ lọc để xem toàn bộ chiến dịch đang chờ
              giải trình.
            </EmptyState>
          ) : (
            <EmptyState title="Không có khoản tiền ra nào chờ giải trình.">
              Chiến dịch có khoản tiền ra chưa giải trình sẽ hiện ở đây, chờ lâu nhất ở trên cùng.
            </EmptyState>
          )
        ) : (
          <ItemList>
            {items.map((c) => (
              <ItemCard key={c.campaign_id}>
                <div className="space-y-1">
                  <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-h3 break-words">
                    <span>{c.title ?? c.campaign_id}</span>
                    {c.status && c.status in STATUS_LABELS && <StatusBadge status={c.status} />}
                    <Badge tone={AGING_BADGE_TONES[c.aging]} wrap>
                      {ADMIN_REFUNDS_AGING_BADGE_LABELS[c.aging]}
                    </Badge>
                  </h3>
                  <p className="font-mono text-xs break-all text-muted">Mã chiến dịch: {c.campaign_id}</p>
                </div>

                <Facts columns={4}>
                  <Fact label="Chưa giải trình">
                    <span className="tabular-nums">{COUNT.format(c.count)} khoản</span>
                  </Fact>
                  <Fact label="Tổng tiền ra">
                    <span className="font-semibold tabular-nums">{formatVnd(c.amount)}</span>
                  </Fact>
                  <Fact label="Khoản cũ nhất">{formatDate(c.oldest_booked_at)}</Fact>
                  <Fact label="Thời gian chờ">
                    <span className="tabular-nums">{COUNT.format(c.waitDays)} ngày</span>
                  </Fact>
                </Facts>

                <div className="border-t border-border pt-6 print:hidden">
                  <ButtonLink href={`/admin/refunds/${c.campaign_id}`} variant="secondary">
                    Xem các khoản tiền ra
                  </ButtonLink>
                </div>
              </ItemCard>
            ))}
          </ItemList>
        )}
      </AdminSection>
    </div>
  )
}
