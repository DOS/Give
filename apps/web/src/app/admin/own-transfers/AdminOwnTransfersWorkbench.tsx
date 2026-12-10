import Link from "next/link"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_OWN_TRANSFERS_SORT_LABELS,
  ADMIN_OWN_TRANSFERS_SORTS,
  ADMIN_OWN_TRANSFERS_STATE_FILTER_LABELS,
  ADMIN_OWN_TRANSFERS_STATE_FILTERS,
  ADMIN_SWAPS_MAX_QUERY_LENGTH,
  adminOwnTransfersHref,
  countActiveAdminOwnTransfersFilters,
  hasActiveAdminOwnTransfersFilters,
  type AdminOwnTransfersFilters,
  type AdminOwnTransfersStateFilter,
  type AdminOwnTransfersSummary,
  type AdminOwnTransfersWorkbenchData,
  type AdminOwnTransferSwapItem,
} from "@/lib/admin-swaps-workbench"
import { formatDateTime, formatVnd } from "@/lib/format"
import { OWN_TRANSFER_SWAP_LIMIT, type OwnTransfer } from "@/lib/own-transfers"

import { AdminSection, DataTable, ItemList } from "../_components/ui"
import { bookedText, OwnTransferSwapCard } from "./OwnTransferSwapCard"

const COUNT = new Intl.NumberFormat("vi-VN")

function stateFilterCount(summary: AdminOwnTransfersSummary, state: AdminOwnTransfersStateFilter): number {
  switch (state) {
    case "all":
      return summary.openOutgoingLegsCount
    case "matchable":
      return summary.matchableLegsCount
    case "waiting":
      return summary.waitingLegsCount
    case "elsewhere":
      return summary.sentElsewhereLegsCount
  }
}

/**
 * Admin Own-Transfer Reconciliation Workbench 2.0 body (`/admin/own-transfers`,
 * DOS/Give#479).
 */
export function AdminOwnTransfersWorkbench({
  workbench,
  filteredItems,
  filteredMarked,
  filters,
}: {
  workbench: AdminOwnTransfersWorkbenchData
  filteredItems: readonly AdminOwnTransferSwapItem[]
  filteredMarked: readonly OwnTransfer[]
  filters: AdminOwnTransfersFilters
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminOwnTransfersFilters(filters)
  const activeFilterCount = countActiveAdminOwnTransfersFilters(filters)
  const resetHref = adminOwnTransfersHref()

  const filteredOutCount = filteredItems.reduce((sum, item) => sum + item.openLegsCount, 0)
  const formKey = [filters.state, filters.q, filters.sort].join("\0")

  return (
    <div className="space-y-12">
      <section aria-label="Tổng quan chuyển sang tài khoản mới" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tiền ra mở cần đối chiếu</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.openOutgoingLegsCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.swapsWithOpenCount)} lần đổi TK · {formatVnd(summary.openExposureVnd)}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Có ứng viên đối chiếu</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.matchableLegsCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.waitingLegsCount)} khoản đang chờ sao kê TK mới
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Cảnh báo chuyển ngoài TK mới</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.sentElsewhereLegsCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {summary.selfOwnedSwapsCount > 0
                ? `${COUNT.format(summary.selfOwnedSwapsCount)} lần đổi TK tự sở hữu (bốn mắt)`
                : "Cần xác minh sao kê để tránh nhầm chi tiêu thật"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đã đánh dấu gần đây</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.markedPairsCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">Tổng giá trị: {formatVnd(summary.markedTotalVnd)}</p>
          </div>
        </dl>
      </section>

      <section aria-label="Bộ lọc và tìm kiếm giao dịch chuyển sang tài khoản mới" className="min-w-0 space-y-6">
        <div
          role="group"
          aria-label="Lọc nhanh theo trạng thái đối chiếu"
          className="flex flex-wrap items-center gap-2"
        >
          {ADMIN_OWN_TRANSFERS_STATE_FILTERS.map((stateKey) => {
            const active = stateKey === "all" ? !hasFilters : filters.state === stateKey
            const href =
              stateKey === "all"
                ? resetHref
                : adminOwnTransfersHref({
                    state: filters.state === stateKey ? "all" : stateKey,
                    q: filters.q,
                    sort: filters.sort,
                  })
            return (
              <TagLink key={stateKey} href={href} current={active}>
                {ADMIN_OWN_TRANSFERS_STATE_FILTER_LABELS[stateKey]} ({COUNT.format(stateFilterCount(summary, stateKey))}
                )
              </TagLink>
            )
          })}
        </div>

        <form
          key={formKey}
          method="get"
          action="/admin/own-transfers"
          className="space-y-6 rounded-md bg-surface p-4 sm:p-6"
        >
          {filters.state !== "all" && <input type="hidden" name="state" value={filters.state} />}

          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <Field htmlFor="own-transfers-search" label="Tìm kiếm">
              <input
                id="own-transfers-search"
                type="search"
                name="q"
                className="field"
                defaultValue={filters.q}
                maxLength={ADMIN_SWAPS_MAX_QUERY_LENGTH}
                placeholder="Chiến dịch, số TK cũ/mới, người nhận, nội dung chuyển khoản, số tiền…"
              />
            </Field>

            <Field htmlFor="own-transfers-sort" label="Sắp xếp">
              <select id="own-transfers-sort" name="sort" className="field" defaultValue={filters.sort}>
                {ADMIN_OWN_TRANSFERS_SORTS.map((sortOption) => (
                  <option key={sortOption} value={sortOption}>
                    {ADMIN_OWN_TRANSFERS_SORT_LABELS[sortOption]}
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

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.state !== "all" && (
              <TagLink
                href={adminOwnTransfersHref({ state: "all", q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc trạng thái ${ADMIN_OWN_TRANSFERS_STATE_FILTER_LABELS[filters.state]}`}
              >
                <span>Trạng thái: {ADMIN_OWN_TRANSFERS_STATE_FILTER_LABELS[filters.state]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q !== "" && (
              <TagLink
                href={adminOwnTransfersHref({ state: filters.state, q: "", sort: filters.sort })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Tìm: “{filters.q}”</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.sort !== "oldest" && (
              <TagLink
                href={adminOwnTransfersHref({ state: filters.state, q: filters.q, sort: "oldest" })}
                aria-label={`Bỏ sắp xếp ${ADMIN_OWN_TRANSFERS_SORT_LABELS[filters.sort]}`}
              >
                <span>Sắp xếp: {ADMIN_OWN_TRANSFERS_SORT_LABELS[filters.sort]}</span>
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
        id="open"
        title="Tiền ra ở tài khoản cũ chưa giải trình"
        count={
          hasFilters
            ? `${COUNT.format(filteredOutCount)} / ${COUNT.format(summary.openOutgoingLegsCount)}`
            : summary.openOutgoingLegsCount
        }
        lead={`Theo ${OWN_TRANSFER_SWAP_LIMIT} lần đổi tài khoản đã duyệt gần nhất.`}
      >
        {filteredItems.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="Không có khoản tiền ra nào khớp bộ lọc hiện tại."
              action={
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              }
            >
              Thử đổi trạng thái đối chiếu hoặc từ khóa tìm kiếm để xem thêm giao dịch.
            </EmptyState>
          ) : (
            <EmptyState title="Không có khoản nào cần đối chiếu.">
              Tiền ra khỏi tài khoản cũ sau một lần đổi tài khoản đã duyệt sẽ hiện ở đây.
            </EmptyState>
          )
        ) : (
          <ItemList>
            {filteredItems.map((item) => (
              <OwnTransferSwapCard key={item.swap.swap_id} item={item} />
            ))}
          </ItemList>
        )}
      </AdminSection>

      <AdminSection
        id="marked"
        title="Đã đánh dấu gần đây"
        count={
          filters.q !== ""
            ? `${COUNT.format(filteredMarked.length)} / ${COUNT.format(summary.markedPairsCount)}`
            : summary.markedPairsCount
        }
        lead="Mỗi lần đánh dấu được ghi vào nhật ký kiểm toán."
      >
        {filteredMarked.length === 0 ? (
          <EmptyState
            title={
              filters.q !== ""
                ? "Không có cặp đã đánh dấu nào khớp từ khóa tìm kiếm."
                : "Chưa có cặp nào được đánh dấu."
            }
          />
        ) : (
          <DataTable
            label="Các cặp chuyển sang tài khoản mới"
            head={["Chiến dịch", "Số tiền", "Tiền ra / tiền vào", "Căn cứ", "Đánh dấu lúc"]}
          >
            {filteredMarked.map((pair) => (
              <tr key={pair.id}>
                <td className="max-w-48 px-4 py-3 break-words">{pair.campaign?.title ?? pair.campaign_id}</td>
                <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                  {pair.out_tx ? formatVnd(pair.out_tx.amount) : "—"}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-muted">
                  Ra: {pair.out_tx ? bookedText(pair.out_tx) : "—"}
                  <br />
                  Vào: {pair.in_tx ? bookedText(pair.in_tx) : "—"}
                </td>
                <td className="max-w-md px-4 py-3 break-words whitespace-pre-line">{pair.reason}</td>
                <td className="px-4 py-3 whitespace-nowrap text-muted">{formatDateTime(pair.marked_at)}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </AdminSection>
    </div>
  )
}
