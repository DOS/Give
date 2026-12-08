import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { CloseIcon, DownloadIcon } from "@/components/ui/icons"
import { PageHeader } from "@/components/ui/PageHeader"
import { MachineId } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { isStaff } from "@/lib/campaigns"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { FINANCE_ROLES, getAccount } from "@/lib/receiving-accounts"
import {
  BATCH_ROW_DIRECTION_FILTERS,
  BATCH_ROW_DIRECTION_LABELS,
  batchExportFilename,
  batchExportHref,
  batchInspectorHref,
  canAccessStatementBatch,
  countActiveBatchRowFilters,
  hasActiveBatchRowFilters,
  listBatchRowsPage,
  loadBatchKpiSummary,
  parseBatchInspectorFilters,
  type BatchInspectorFilters,
  type BatchKpiSummary,
} from "@/lib/statement-batches-workbench"
import {
  accountLabel,
  ambiguousReasonLabel,
  getBatch,
  resolutionLabel,
  rowStatusLabel,
  signedAmount,
  type RowStatus,
} from "@/lib/statement-import"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MeDetail } from "../../_components/MePage"
import { ROW_TONES } from "../../_components/tones"

export const metadata: Metadata = { title: "Sao kê đã tải", robots: { index: false, follow: false } }

const COUNT = new Intl.NumberFormat("vi-VN")

const ROW_STATUS_ORDER: readonly RowStatus[] = ["imported", "ambiguous", "duplicate", "not_a_transaction", "ready"]

export default async function BatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ batchId: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const { batchId } = await params
  const filters = parseBatchInspectorFilters(searchParams ? await searchParams : {})
  const returnPath = isUuid(batchId) ? batchInspectorHref(batchId, filters) : "/me/statements"
  const session = await requireSession(returnPath)
  if (!isUuid(batchId)) notFound()

  const db = dbAs(session.accessToken)
  let batch
  let account
  let staff: boolean
  try {
    batch = await getBatch(db, batchId)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!batch) notFound()

  try {
    ;[account, staff] = await Promise.all([getAccount(db, batch.receiving_account_id), isStaff(db, FINANCE_ROLES)])
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  // Explicit defense-in-depth authorization: only account owner or finance/admin staff.
  // Unauthorized callers receive 404 (never 403 leaking batch existence).
  if (!canAccessStatementBatch(account, session.user.id, staff)) {
    notFound()
  }

  let kpis: BatchKpiSummary
  let pageResult
  try {
    ;[kpis, pageResult] = await Promise.all([
      loadBatchKpiSummary(db, batch.id),
      listBatchRowsPage(db, batch.id, filters),
    ])
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const hasFilters = hasActiveBatchRowFilters(filters)
  const activeFilterCount = countActiveBatchRowFilters(filters)
  const resetHref = batchInspectorHref(batch.id)
  const fullExportHref = batchExportHref(batch.id)
  const fullExportFilename = batchExportFilename(batch)
  const filteredExportHref = batchExportHref(batch.id, { status: filters.status, direction: filters.direction })
  const filteredExportFilename = batchExportFilename(batch, { status: filters.status, direction: filters.direction })

  const totalRowsLabel = `${COUNT.format(kpis.totalRows)}${kpis.isTruncated ? "+" : ""}`
  const hasPrev = !pageResult.isOutOfRange && pageResult.rows.length > 0 && pageResult.page > 1
  const hasNext = !pageResult.isOutOfRange && pageResult.rows.length > 0 && pageResult.page < pageResult.totalPages
  const rangeStart = pageResult.rows.length > 0 ? (pageResult.page - 1) * pageResult.pageSize + 1 : 0
  const rangeEnd = rangeStart > 0 ? rangeStart + pageResult.rows.length - 1 : 0

  return (
    <MeDetail>
      <PageHeader
        back={{ href: "/me/statements", label: "Tải sao kê" }}
        title={`Sao kê lần #${batch.batch_no}`}
        actions={
          <a
            href={fullExportHref}
            download={fullExportFilename}
            className={buttonClass({ variant: "secondary", size: "sm" })}
          >
            <DownloadIcon aria-hidden />
            <span>Tải CSV kiểm toán</span>
          </a>
        }
      />

      <BatchKpiStrip batchId={batch.id} kpis={kpis} filters={filters} />

      <dl className="grid gap-x-6 gap-y-4 card p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-4 [&>*]:min-w-0">
        <div className="min-w-0">
          <dt className="text-sm text-muted">Tài khoản</dt>
          <dd className="mt-1 font-medium break-words text-fg">{account ? accountLabel(account) : "—"}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Định dạng</dt>
          <dd className="mt-1 text-fg">
            <MachineId>{batch.parser}</MachineId>
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Khoảng thời gian</dt>
          <dd className="mt-1 text-fg">
            {batch.period_from || batch.period_to
              ? `${formatDate(batch.period_from)} – ${formatDate(batch.period_to)}`
              : "File không ghi"}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Tải lúc</dt>
          <dd className="mt-1 text-fg">{formatDateTime(batch.staged_at)}</dd>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <dt className="text-sm text-muted">Kết quả</dt>
          <dd className="mt-1 font-medium break-words text-fg tabular-nums">
            {ROW_STATUS_ORDER.filter((status) => kpis.statusCounts[status] > 0)
              .map((status) => `${COUNT.format(kpis.statusCounts[status])} ${rowStatusLabel(status).toLowerCase()}`)
              .join(" · ") || "—"}
          </dd>
        </div>
      </dl>

      {kpis.ambiguousCount > 0 && (
        <Callout tone="warning">
          Các dòng &quot;chờ nhân viên tài chính&quot; chưa được ghi thành giao dịch. Nhân viên tài chính của Give sẽ
          đối chiếu từng dòng và ghi lại lý do.
          {staff && (
            <>
              {" "}
              <Link href="/admin/statements" className="link">
                Mở hàng chờ xử lý →
              </Link>
            </>
          )}
        </Callout>
      )}

      <section aria-labelledby="rows-heading" className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="rows-heading" className="flex flex-wrap items-center gap-3 text-h2">
            Các dòng của sao kê
            <Badge tone={hasFilters ? "brand" : "neutral"}>
              {hasFilters ? `${COUNT.format(pageResult.total)} / ${totalRowsLabel}` : totalRowsLabel}
            </Badge>
          </h2>
          {pageResult.rows.length > 0 && (
            <p className="text-sm text-muted tabular-nums">
              Dòng {COUNT.format(rangeStart)}–{COUNT.format(rangeEnd)} / {COUNT.format(pageResult.total)}
            </p>
          )}
        </div>

        {(kpis.totalRows > 0 || hasFilters) && (
          <div className="space-y-3">
            <div role="group" aria-label="Lọc nhanh theo trạng thái dòng" className="flex flex-wrap items-center gap-2">
              <TagLink href={resetHref} current={!hasFilters}>
                Tất cả ({totalRowsLabel})
              </TagLink>
              {ROW_STATUS_ORDER.map((status) => {
                const count = kpis.statusCounts[status]
                if (count === 0 && filters.status !== status) return null
                const active = filters.status === status
                const href = batchInspectorHref(batch.id, {
                  status: active ? "all" : status,
                  direction: filters.direction,
                })
                return (
                  <TagLink key={status} href={href} current={active}>
                    {rowStatusLabel(status)} ({COUNT.format(count)})
                  </TagLink>
                )
              })}
            </div>

            <div role="group" aria-label="Lọc theo chiều giao dịch" className="flex flex-wrap items-center gap-2">
              {BATCH_ROW_DIRECTION_FILTERS.map((direction) => {
                const active = filters.direction === direction
                const href = batchInspectorHref(batch.id, {
                  status: filters.status,
                  direction,
                })
                const countSuffix =
                  direction === "in"
                    ? ` (${COUNT.format(kpis.inCount)})`
                    : direction === "out"
                      ? ` (${COUNT.format(kpis.outCount)})`
                      : ""
                return (
                  <TagLink key={direction} href={href} current={active}>
                    {BATCH_ROW_DIRECTION_LABELS[direction]}
                    {countSuffix}
                  </TagLink>
                )
              })}
            </div>

            {activeFilterCount > 0 && (
              <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
                {filters.status !== "all" && (
                  <TagLink
                    href={batchInspectorHref(batch.id, { status: "all", direction: filters.direction })}
                    aria-label={`Bỏ lọc trạng thái ${rowStatusLabel(filters.status)}`}
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">Trạng thái: {rowStatusLabel(filters.status)}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {filters.direction !== "all" && (
                  <TagLink
                    href={batchInspectorHref(batch.id, { status: filters.status, direction: "all" })}
                    aria-label={`Bỏ lọc chiều ${BATCH_ROW_DIRECTION_LABELS[filters.direction]}`}
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">Chiều: {BATCH_ROW_DIRECTION_LABELS[filters.direction]}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                <Link href={resetHref} className="inline-flex min-h-11 items-center link">
                  Xóa bộ lọc
                </Link>
                <a
                  href={filteredExportHref}
                  download={filteredExportFilename}
                  className="inline-flex min-h-11 items-center gap-2 link"
                >
                  <DownloadIcon width={16} height={16} aria-hidden />
                  <span>Tải CSV theo bộ lọc</span>
                </a>
              </div>
            )}
          </div>
        )}

        {kpis.totalRows === 0 && !hasFilters ? (
          <EmptyState title="File này không có dòng giao dịch nào." />
        ) : pageResult.isOutOfRange ? (
          <EmptyState
            title={`Trang ${COUNT.format(pageResult.page)} không có dòng sao kê nào.`}
            action={
              <ButtonLink
                href={batchInspectorHref(batch.id, {
                  status: filters.status,
                  direction: filters.direction,
                  page: pageResult.totalPages,
                })}
                variant="secondary"
              >
                Về trang {COUNT.format(pageResult.totalPages)}
              </ButtonLink>
            }
          >
            Danh sách hiện có {COUNT.format(pageResult.totalPages)} trang ({COUNT.format(pageResult.total)} dòng).
          </EmptyState>
        ) : pageResult.rows.length === 0 ? (
          <EmptyState
            title="Không có dòng sao kê nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary">
                Xóa bộ lọc
              </ButtonLink>
            }
          />
        ) : (
          <div
            role="region"
            aria-label="Bảng các dòng sao kê (cuộn ngang)"
            tabIndex={0}
            className="overflow-x-auto card"
          >
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead className="border-b border-border bg-surface text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Dòng
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Ngày
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Số tiền
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Nội dung
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Số dư sau
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Trạng thái
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-fg">
                {pageResult.rows.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="px-4 py-3 text-muted tabular-nums">{row.row_no}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {row.booked_date_only ? formatDate(row.booked_at) : formatDateTime(row.booked_at)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums ${row.direction === "in" ? "text-primary" : "text-fg"}`}
                    >
                      {signedAmount(row.direction, row.amount)}
                    </td>
                    <td className="max-w-xs px-4 py-3 break-words">
                      {row.description ?? "—"}
                      {row.counterparty_name && <div className="text-sm text-muted">{row.counterparty_name}</div>}
                      {row.provider_tx_id && (
                        <div className="text-muted">
                          <MachineId>{row.provider_tx_id}</MachineId>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                      {row.balance_after === null ? "—" : formatVnd(row.balance_after)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={ROW_TONES[row.status]}>{rowStatusLabel(row.status)}</Badge>
                      {row.ambiguous_reason && (
                        <div className="mt-1 text-sm text-fg">{ambiguousReasonLabel(row.ambiguous_reason)}</div>
                      )}
                      {row.resolution && (
                        <div className="mt-1 text-sm text-fg">
                          {resolutionLabel(row.resolution)}, {formatDateTime(row.resolved_at)}: {row.resolution_note}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(hasPrev || hasNext) && (
          <nav aria-label="Phân trang dòng sao kê" className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-muted tabular-nums">
              Trang {COUNT.format(pageResult.page)} / {COUNT.format(pageResult.totalPages)} (
              {COUNT.format(pageResult.total)} dòng)
            </p>
            <div className="flex flex-wrap gap-2">
              {hasPrev && (
                <ButtonLink
                  href={batchInspectorHref(batch.id, {
                    status: filters.status,
                    direction: filters.direction,
                    page: pageResult.page - 1,
                  })}
                  variant="secondary"
                >
                  Trang trước
                </ButtonLink>
              )}
              {hasNext && (
                <ButtonLink
                  href={batchInspectorHref(batch.id, {
                    status: filters.status,
                    direction: filters.direction,
                    page: pageResult.page + 1,
                  })}
                  variant="secondary"
                >
                  Trang sau
                </ButtonLink>
              )}
            </div>
          </nav>
        )}
      </section>
    </MeDetail>
  )
}

/**
 * Batch VND In/Out & Outcome KPI Strip (DOS/Give#431).
 * Single flat `card` without nested boxes (DESIGN.md 1.2 & 2.2), tabular VND
 * totals, and 1-click filter shortcuts.
 */
function BatchKpiStrip({
  batchId,
  kpis,
  filters,
}: {
  batchId: string
  kpis: BatchKpiSummary
  filters: BatchInspectorFilters
}) {
  const inActive = filters.direction === "in"
  const outActive = filters.direction === "out"
  const importedActive = filters.status === "imported"
  const ambiguousActive = filters.status === "ambiguous"

  return (
    <section aria-labelledby="batch-kpi-heading" data-batch-kpi-strip className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="batch-kpi-heading" className="text-h3 text-fg">
          Tổng quan tiền vào, tiền ra và kết quả nhập
        </h2>
        <p className="text-sm text-muted tabular-nums">
          Tổng {COUNT.format(kpis.totalRows)}
          {kpis.isTruncated ? "+" : ""} dòng trong file sao kê
        </p>
      </div>

      {kpis.isTruncated && (
        <Callout tone="warning">
          File sao kê này có hơn {COUNT.format(kpis.totalRows)} dòng. Tổng tiền vào/ra và số đếm theo trạng thái, chiều
          giao dịch ở bảng tóm tắt này chỉ tính trên {COUNT.format(kpis.totalRows)} dòng đầu tiên (theo thứ tự dòng);
          bảng chi tiết bên dưới vẫn phân trang toàn bộ các dòng trong file.
        </Callout>
      )}

      <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
        <div data-kpi="batch-in">
          <dt className="text-sm text-muted">Tiền vào</dt>
          <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">+{formatVnd(kpis.inAmountVnd)}</dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.inCount > 0 || inActive ? (
              <Link
                href={`${batchInspectorHref(batchId, { status: filters.status, direction: inActive ? "all" : "in" })}#rows-heading`}
                className="inline-flex min-h-11 items-center link"
              >
                {inActive ? "Đang lọc tiền vào (bỏ lọc)" : `Xem ${COUNT.format(kpis.inCount)} dòng vào →`}
              </Link>
            ) : (
              "0 dòng tiền vào"
            )}
          </dd>
        </div>

        <div data-kpi="batch-out">
          <dt className="text-sm text-muted">Tiền ra</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">−{formatVnd(kpis.outAmountVnd)}</dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.outCount > 0 || outActive ? (
              <Link
                href={`${batchInspectorHref(batchId, { status: filters.status, direction: outActive ? "all" : "out" })}#rows-heading`}
                className="inline-flex min-h-11 items-center link"
              >
                {outActive ? "Đang lọc tiền ra (bỏ lọc)" : `Xem ${COUNT.format(kpis.outCount)} dòng ra →`}
              </Link>
            ) : (
              "0 dòng tiền ra"
            )}
          </dd>
        </div>

        <div data-kpi="batch-imported">
          <dt className="text-sm text-muted">Đã nhập vào sổ</dt>
          <dd
            className={clsx("mt-1 text-h2 font-bold tabular-nums", kpis.importedCount > 0 ? "text-primary" : "text-fg")}
          >
            {COUNT.format(kpis.importedCount)} dòng
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.importedCount > 0 || importedActive ? (
              <Link
                href={`${batchInspectorHref(batchId, { status: importedActive ? "all" : "imported", direction: filters.direction })}#rows-heading`}
                className="inline-flex min-h-11 items-center link"
              >
                {importedActive
                  ? "Đang lọc dòng đã nhập (bỏ lọc)"
                  : `Vào ${formatVnd(kpis.importedInVnd)} · Ra ${formatVnd(kpis.importedOutVnd)}`}
              </Link>
            ) : (
              "Chưa có dòng nào được ghi"
            )}
          </dd>
        </div>

        <div data-kpi="batch-ambiguous">
          <dt className="text-sm text-muted">Chờ nhân viên tài chính</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              kpis.ambiguousCount > 0 ? "text-warning" : "text-fg"
            )}
          >
            {COUNT.format(kpis.ambiguousCount)} dòng
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.ambiguousCount > 0 || ambiguousActive ? (
              <Link
                href={`${batchInspectorHref(batchId, { status: ambiguousActive ? "all" : "ambiguous", direction: filters.direction })}#rows-heading`}
                className="inline-flex min-h-11 items-center link"
              >
                {ambiguousActive ? "Đang lọc dòng chờ duyệt (bỏ lọc)" : `Lọc ${formatVnd(kpis.ambiguousAmountVnd)} →`}
              </Link>
            ) : kpis.duplicateCount > 0 || kpis.notATransactionCount > 0 ? (
              `${COUNT.format(kpis.duplicateCount)} trùng · ${COUNT.format(kpis.notATransactionCount)} bỏ qua`
            ) : (
              "Không có dòng chờ duyệt"
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}
